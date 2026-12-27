//go:build windows && amd64 && !pack

package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const readyLine = "AskSolver.DesktopV1 ready"

type readyWriter struct {
	signal chan struct{}
	line   []byte
	done   bool
}

func (r *readyWriter) Write(b []byte) (int, error) {
	for _, c := range b {
		if r.done {
			break
		}
		if c == '\n' {
			if strings.TrimSuffix(string(r.line), "\r") == readyLine {
				close(r.signal)
				r.done = true
			}
			r.line = r.line[:0]
		} else if len(r.line) < 128 {
			r.line = append(r.line, c)
		}
	}
	return len(b), nil
}

func launch(ctx context.Context, exe string, confirmed func() error) error {
	ready := &readyWriter{signal: make(chan struct{})}
	cmd := exec.CommandContext(ctx, exe)
	cmd.Dir = filepath.Dir(exe)
	cmd.Stdout = ready
	cmd.WaitDelay = 2 * time.Second
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start desktop: %w", err)
	}
	exit := make(chan error, 1)
	go func() { exit <- cmd.Wait() }()
	timer := time.NewTimer(60 * time.Second)
	defer timer.Stop()
	select {
	case <-ready.signal:
		return errors.Join(confirmed(), <-exit)
	case err := <-exit:
		select {
		case <-ready.signal:
			return errors.Join(confirmed(), err)
		default:
			if err == nil || ctx.Err() != nil {
				return canceled
			}
			var exitError *exec.ExitError
			if errors.As(err, &exitError) && exitError.ExitCode() == 2 {
				// Product host already handled cancellation or duplicate instance.
				return canceled
			}
			return errors.Join(notReady, err)
		}
	case <-timer.C:
		// The host owns its children in a kill-on-close Windows job. Do not
		// transfer control to a fallback until the old process has exited.
		_ = cmd.Process.Kill()
		return errors.Join(notReady, <-exit)
	}
}

func run(ctx context.Context, ui *progress, self, local string, args []string, runHost startHost, notify func()) error {
	key, err := anchor()
	if err != nil {
		return err
	}
	if !filepath.IsAbs(local) || len(filepath.VolumeName(local)) != 2 || plain(local, true) != nil {
		return invalid
	}
	root := filepath.Join(local, "AskSolver", "DesktopV1")
	if err = ensureDir(filepath.Dir(root)); err != nil {
		return err
	}
	if err = ensureDir(root); err != nil {
		return err
	}
	lock, err := acquire(root)
	if err != nil {
		return err
	}
	defer lock.Close()
	if err = ensureDir(filepath.Join(root, "versions")); err != nil {
		return err
	}
	starter := filepath.Join(root, "AskSolver.exe")
	installed := strings.EqualFold(filepath.Clean(self), starter)
	s := installation{root: root, key: key}
	if err = s.load(); err != nil {
		if installed || !errors.Is(err, os.ErrNotExist) {
			return err
		}
		if _, e := os.Lstat(starter); !errors.Is(e, os.ErrNotExist) {
			return invalid
		}
	}
	wire := s.Active
	checkQueue := installed && len(args) == 0
	switch {
	case !installed && len(args) == 0:
		f, e := os.Open(self)
		if e != nil {
			return e
		}
		defer f.Close()
		p, e := embedded(key, f)
		if e != nil {
			return e
		}
		// Opening the original installer again after an update must not
		// downgrade or strand the user at the old version.
		if s.Active != "" {
			high, er := authenticate(key, s.Highest)
			if er != nil {
				return er
			}
			if plain(starter, false) == nil {
				// A different, older installer opens the existing selection.
				// Let activate verify it and choose the last good version on
				// failure. Only an exact active ticket can repair the tree.
				if p.Wire != s.Active && p.Sequence < high.Sequence {
					checkQueue = true
					break
				}
				if p.Wire == s.Active {
					if _, er = s.checked(ctx, s.Active); er == nil {
						proof, err := s.installStarter(p)
						if err != nil {
							return err
						}
						if proof != s.Starter {
							next := s.state
							next.Starter = proof
							if err = s.save(next); err != nil {
								return err
							}
						}
						checkQueue = true
						break
					}
				}
			}
		}
		if e = s.stagePackage(ctx, ui, p, true); e != nil {
			return e
		}
		wire = p.Wire
	case installed && (len(args) == 1 && strings.EqualFold(filepath.Ext(args[0]), ".exe") || len(args) == 2 && args[0] == "--install"):
		p, e := localUpdate(key, args[len(args)-1])
		if e != nil {
			return e
		}
		defer p.file.Close()
		if e = s.stage(ctx, ui, p); e != nil {
			return e
		}
		wire = p.Wire
	case installed && len(args) == 1 && args[0] == "--rollback":
		wire = s.Previous
	case installed && len(args) == 0:
		if wire == "" {
			wire = s.Highest
		}
	default:
		return invalid
	}
	if checkQueue && s.Active != "" {
		next, err := s.queued(ctx, ui)
		if errors.Is(err, context.Canceled) {
			return canceled
		}
		if err != nil {
			notify()
		} else if next != "" {
			wire = next
		}
	}
	if wire == "" {
		return errors.New("no available version")
	}
	return s.activate(ctx, ui, wire, runHost, notify)
}

func message(text string) {
	title, _ := syscall.UTF16PtrFromString("AskSolver")
	body, _ := syscall.UTF16PtrFromString(text)
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(body)), uintptr(unsafe.Pointer(title)), 0x30)
}
func main() {
	self, err := os.Executable()
	if err == nil {
		err = desktopMain(self, os.Getenv("LOCALAPPDATA"), os.Args[1:])
	}
	if errors.Is(err, context.Canceled) {
		return
	}
	if errors.Is(err, canceled) {
		return
	}
	if err != nil {
		text := "无法安装或启动。请检查磁盘空间、官方完整包和安装目录。请勿删除 data。\nCannot install or start. Check free space, the official package and installation folder. Keep data."
		switch {
		case errors.Is(err, busy):
			text = "AskSolver 正在运行。请先关闭再更新。\nClose AskSolver before updating."
		case errors.Is(err, replay):
			text = "已拒绝过期、冲突或回退过的更新。请使用更新的正式版。\nRelease rejected. Use a newer official version."
		case errors.Is(err, notReady):
			text = "窗口未就绪。请重新打开或恢复官方版本，研究数据保留。\nWindow not ready. Reopen or restore an official version. Your data is retained."
		}
		message(text)
		os.Exit(1)
	}
}
