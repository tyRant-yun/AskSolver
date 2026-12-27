//go:build windows && amd64 && !pack

package main

import (
	"context"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"

	"asksolver.local/launcher/internal/queue"
	"asksolver.local/launcher/internal/space"
	"asksolver.local/launcher/internal/trust"
)

var (
	busy     = errors.New("desktop in use")
	replay   = errors.New("older or conflicting release")
	notReady = errors.New("startup did not complete")
	canceled = errors.New("launch canceled")
)
var kernel = syscall.NewLazyDLL("kernel32.dll")

func ensureDir(path string) error {
	if err := os.Mkdir(path, 0700); err != nil && !errors.Is(err, os.ErrExist) {
		return err
	}
	return plain(path, true)
}

// Use an exclusive file handle for the whole launch, including host shutdown.
// The product host independently owns its data lock and named mutex.
func acquire(dir string) (*os.File, error) {
	path := filepath.Join(dir, "launcher.lock")
	name, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	h, err := syscall.CreateFile(name, syscall.GENERIC_READ, 0, nil, syscall.OPEN_ALWAYS, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err == syscall.Errno(32) {
		return nil, busy
	}
	if err != nil {
		return nil, err
	}
	f := os.NewFile(uintptr(h), path)
	if err = plain(path, false); err != nil {
		f.Close()
		return nil, err
	}
	return f, nil
}

// Complete the short commit even when the host has just exited.
func replace(path string, src io.Reader, replaceExisting bool) error {
	file, err := os.CreateTemp(filepath.Dir(path), ".desktop-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = io.Copy(file, src)
	if err = errors.Join(err, file.Sync(), file.Close()); err != nil {
		return err
	}
	from, err := syscall.UTF16PtrFromString(file.Name())
	if err != nil {
		return err
	}
	to, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	var flags uintptr = 8 // MOVEFILE_WRITE_THROUGH
	if replaceExisting {
		flags |= 1
	}
	ok, _, e := kernel.NewProc("MoveFileExW").Call(uintptr(unsafe.Pointer(from)), uintptr(unsafe.Pointer(to)), flags)
	if ok == 0 {
		return e
	}
	return nil
}

type state struct {
	// Starter is proof of the installed entry point, independent of Active.
	Starter  string `json:",omitempty"`
	Highest  string
	Active   string
	Previous string
	Retry    bool
}

type installation struct {
	root string
	key  *rsa.PublicKey
	state
}

func (s *installation) save(next state) error {
	raw, err := json.Marshal(next)
	if err != nil {
		return err
	}
	if err = replace(filepath.Join(s.root, "desktop.json"), strings.NewReader(string(raw)), true); err != nil {
		return fmt.Errorf("commit selection: %w", err)
	}
	s.state = next
	return nil
}
func (s *installation) load() error {
	raw, e := smallFile(filepath.Join(s.root, "desktop.json"), 4*maxTicket)
	if e != nil {
		return e
	}
	var x state
	if json.Unmarshal(raw, &x) != nil {
		return invalid
	}
	high, e := authenticate(s.key, x.Highest)
	if e != nil {
		return e
	}
	for _, w := range []string{x.Active, x.Previous} {
		if w == "" {
			continue
		}
		r, e := authenticate(s.key, w)
		if e != nil || r.Sequence > high.Sequence || r.Sequence == high.Sequence && w != x.Highest {
			return invalid
		}
	}
	if x.Previous != "" && (x.Active == "" || x.Previous == x.Active) {
		return invalid
	}
	s.state = x
	return nil
}
func (s *installation) app(r release) string {
	return filepath.Join(s.root, "versions", r.ZIPHash, "app")
}

func (s *installation) checked(ctx context.Context, wire string) (string, error) {
	r, err := authenticate(s.key, wire)
	if err != nil {
		return "", err
	}
	dir := s.app(r)
	if err = plain(filepath.Dir(dir), true); err != nil {
		return "", err
	}
	tree, err := inventory(ctx, dir, nil, nil)
	if err != nil || tree != r.Tree {
		return "", fmt.Errorf("verify application directory: %w", errors.Join(invalid, err))
	}
	return filepath.Join(dir, "AskSolver.exe"), nil
}

func (s *installation) stage(ctx context.Context, ui *progress, p payload) error {
	return s.stagePackage(ctx, ui, p, false)
}

func (s *installation) stagePackage(ctx context.Context, ui *progress, p payload, selfInstaller bool) error {
	preview := trust.ChannelFor(p.Tag) == trust.PreviewChannel
	if preview && !selfInstaller && !queue.PreviewStarter(s.root, s.key, s.Starter) {
		return invalid
	}
	// A confirmed rollback can leave the only working version below the
	// high-water mark. An exact repair must not lower it or consume Retry.
	repairOnly := p.Wire == s.Active && p.Wire != s.Highest
	if s.Highest != "" {
		high, err := authenticate(s.key, s.Highest)
		if err != nil {
			return err
		}
		if !repairOnly && p.Wire != s.Highest && (p.Sequence <= high.Sequence || !trust.Newer(p.Tag, high.Tag)) {
			return replay
		}
		if p.Wire == s.Highest && s.Active != "" && p.Wire != s.Active && !s.Retry {
			return replay
		}
	}
	ui.Stage(1)
	got, err := digest(interruptible{ctx, p.zip()})
	if err != nil || got != p.ZIPHash {
		return fmt.Errorf("check ZIP: %w", errors.Join(err, invalid))
	}
	target := filepath.Dir(s.app(p.release))
	_, err = os.Lstat(target)
	missing := errors.Is(err, os.ErrNotExist)
	if err != nil && !missing {
		return err
	}
	repair := false
	if !missing {
		if err = plain(target, true); err != nil {
			return err
		}
		_, err = s.checked(ctx, p.Wire)
		repair = err != nil
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if repairOnly && !missing && !repair {
		return replay
	}
	if missing || repair {
		ui.Stage(2)
		_, expanded, err := trust.Contents(p.zip(), p.ZIPSize)
		if err != nil {
			return err
		}
		if err = space.Check(s.root, expanded); err != nil {
			return err
		}
		tmp, err := os.MkdirTemp(filepath.Dir(target), ".stage-")
		if err != nil {
			return err
		}
		defer os.RemoveAll(tmp)
		app := filepath.Join(tmp, "app")
		if err = os.Mkdir(app, 0700); err != nil {
			return err
		}
		if err = extract(ctx, app, p.zip(), p.ZIPSize); err != nil {
			return fmt.Errorf("unpack desktop: %w", err)
		}
		ui.Stage(3)
		got, err := inventory(ctx, app, nil, nil)
		if err != nil || got != p.Tree {
			return fmt.Errorf("verify staged Tree: %w", errors.Join(err, invalid))
		}
		if err = ctx.Err(); err != nil {
			return err
		}
		// An explicit reinstall may repair an invalid tree. Move it aside only
		// after the replacement verifies, preserving any unexpected files.
		var saved string
		if repair {
			quarantine, err := os.MkdirTemp(filepath.Dir(target), ".recovered-")
			if err != nil {
				return err
			}
			saved = filepath.Join(quarantine, "original")
			if err = os.Rename(target, saved); err != nil {
				return err
			}
		}
		if err = os.Rename(tmp, target); err != nil {
			if saved != "" {
				err = errors.Join(err, os.Rename(saved, target))
			}
			return fmt.Errorf("publish version: %w", err)
		}
	}
	next := s.state
	if selfInstaller {
		next.Starter, err = s.installStarter(p)
		if err != nil {
			return err
		}
		if preview && next.Starter == "" {
			return invalid
		}
	}
	if repairOnly {
		if next.Starter != s.Starter {
			return s.save(next)
		}
		return nil
	}
	// Advance the replay fence BEFORE attempting launch. Active is still the
	// confirmed last-good release if power is lost in this interval.
	next.Highest = p.Wire
	next.Retry = next.Active != p.Wire
	return s.save(next)
}

type startHost func(exe string, confirmed func() error) error

// Never start another host after a ready notification, even on commit or
// shutdown failure. The starter must wait for the child before returning.
func (s *installation) activate(ctx context.Context, ui *progress, wire string, run startHost, notify func()) error {
	confirmed := false
	var retired chan struct{}
	defer func() {
		if retired != nil {
			<-retired
		}
	}()
	attempt := func(target string, rollback bool) error {
		ui.Stage(3)
		exe, err := s.checked(ctx, target)
		if err != nil {
			return err
		}
		if ctx.Err() != nil {
			return canceled
		}
		ui.Stage(4)
		return run(exe, func() error {
			confirmed = true
			next := s.state
			if next.Active == target {
				return nil
			}
			next.Retry = false
			next.Previous = next.Active
			if rollback {
				next.Previous = ""
			}
			next.Active = target
			displaced := s.Previous
			if err := s.save(next); err != nil {
				return err
			}
			if !rollback && displaced != "" {
				// One best-effort cleanup while the confirmed app is running.
				// Wait for it before releasing the launcher's exclusive lock.
				retired = make(chan struct{})
				go func(snapshot installation) {
					defer close(retired)
					snapshot.retire(ctx, displaced)
				}(*s)
			}
			return nil
		})
	}
	fallback := s.Active
	if wire == s.Active {
		fallback = s.Previous
	}
	err := attempt(wire, wire == s.Previous)
	if errors.Is(err, context.Canceled) {
		return canceled
	}
	if errors.Is(err, canceled) || errors.Is(err, busy) {
		return err
	}
	if err == nil || confirmed || fallback == "" || fallback == wire {
		return err
	}
	if s.Retry && wire == s.Highest {
		next := s.state
		next.Retry = false
		if e := s.save(next); e != nil {
			return errors.Join(err, e)
		}
	}
	notify()
	if e := attempt(fallback, true); e != nil {
		return errors.Join(err, e)
	}
	return nil
}

// Consume only an intent made for the active version. Always reauthenticate
// both the signed ZIP and the exact rollback target before deciding to run.
// A rejected or canceled update must not trap the user in a restart loop.
func (s *installation) queued(ctx context.Context, ui *progress) (string, error) {
	dir := filepath.Join(s.root, "updates")
	plan, err := queue.Load(dir)
	if err != nil {
		// Detach malformed private plans as well. Remove refuses reparse points.
		_ = queue.Remove(dir)
		return "", err
	}
	if plan.Action == "" {
		return "", nil
	}
	defer queue.Remove(dir)
	active, err := authenticate(s.key, s.Active)
	if err != nil || active.ZIPHash != plan.From {
		return "", invalid
	}
	if plan.Action == "rollback" {
		prior, err := authenticate(s.key, s.Previous)
		if err != nil || prior.ZIPHash != plan.Target || prior.Sequence >= active.Sequence {
			return "", invalid
		}
		return s.Previous, nil
	}
	p, err := offline(s.key, filepath.Join(dir, "ready", ticketName))
	if err != nil {
		return "", err
	}
	defer p.file.Close()
	if p.ZIPHash != plan.Target || p.Sequence <= active.Sequence {
		return "", invalid
	}
	if trust.ChannelFor(p.Tag) == trust.PreviewChannel {
		choices, err := queue.Delivery(dir)
		if err != nil || !choices.Preview {
			return "", invalid
		}
	}
	if err = s.stage(ctx, ui, p); err != nil {
		return "", err
	}
	return p.Wire, nil
}
