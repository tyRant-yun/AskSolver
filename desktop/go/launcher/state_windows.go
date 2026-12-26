//go:build windows && amd64 && !pack

package main

import (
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
		if e != nil || r.sequence > high.sequence || r.sequence == high.sequence && w != x.Highest {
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
	return filepath.Join(s.root, "versions", r.zipHash, "app")
}

func (s *installation) checked(wire string) (string, error) {
	r, err := authenticate(s.key, wire)
	if err != nil {
		return "", err
	}
	dir := s.app(r)
	if err = plain(filepath.Dir(dir), true); err != nil {
		return "", err
	}
	tree, err := inventory(dir, nil, nil)
	if err != nil || tree != r.tree {
		return "", fmt.Errorf("verify application directory: %w", errors.Join(invalid, err))
	}
	return filepath.Join(dir, "AskSolver.exe"), nil
}

func (s *installation) stage(p payload) error {
	if s.Highest != "" {
		high, err := authenticate(s.key, s.Highest)
		if err != nil {
			return err
		}
		if p.wire != s.Highest && (p.sequence <= high.sequence || !newer(p.tag, high.tag)) {
			return replay
		}
		if p.wire == s.Highest && s.Active != "" && p.wire != s.Active && !s.Retry {
			return replay
		}
	}
	got, err := digest(p.zip())
	if err != nil || got != p.zipHash {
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
		_, err = s.checked(p.wire)
		repair = err != nil
	}
	if missing || repair {
		tmp, err := os.MkdirTemp(filepath.Dir(target), ".stage-")
		if err != nil {
			return err
		}
		defer os.RemoveAll(tmp)
		app := filepath.Join(tmp, "app")
		if err = os.Mkdir(app, 0700); err != nil {
			return err
		}
		if err = extract(app, p.zip(), p.zipSize); err != nil {
			return fmt.Errorf("unpack desktop: %w", err)
		}
		got, err := inventory(app, nil, nil)
		if err != nil || got != p.tree {
			return fmt.Errorf("verify staged tree: %w", errors.Join(err, invalid))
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
	// Advance the replay fence BEFORE attempting launch. Active is still the
	// confirmed last-good release if power is lost in this interval.
	next := s.state
	next.Highest = p.wire
	next.Retry = next.Active != p.wire
	return s.save(next)
}

type startHost func(exe string, confirmed func() error) error

// Never start another host after a ready notification, even on commit or
// shutdown failure. The starter must wait for the child before returning.
func (s *installation) activate(wire string, run startHost, notify func()) error {
	confirmed := false
	attempt := func(target string, rollback bool) error {
		exe, err := s.checked(target)
		if err != nil {
			return err
		}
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
			return s.save(next)
		})
	}
	fallback := s.Active
	if wire == s.Active {
		fallback = s.Previous
	}
	err := attempt(wire, wire == s.Previous)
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
