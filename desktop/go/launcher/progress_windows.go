//go:build windows && amd64 && !pack

package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"sync/atomic"
	"syscall"
	"unsafe"

	"asksolver.local/launcher/internal/entry"
)

var user32 = syscall.NewLazyDLL("user32.dll")
var deskWindows sync.Map // HWND -> *progress, owned by the message loop

type progress struct {
	hwnd, label, button, check uintptr
	done                       chan struct{}
	cancel                     context.CancelFunc
	shortcut                   atomic.Bool
	stop                       sync.Once
}

const (
	wmStatus = 0x8001
	wmFinish = 0x8002
)

var stages = []string{
	"正在检查应用签名…  Checking signature…",
	"正在验证完整安装包…  Verifying download…",
	"正在解压应用…  Unpacking files…",
	"正在校验程序目录…  Checking application files…",
	"正在启动 AskSolver…  Starting AskSolver…",
	"正在取消，保留原版本…  Canceling…",
}

//go:uintptrescapes
func uiCall(proc string, args ...uintptr) uintptr {
	v, _, _ := user32.NewProc(proc).Call(args...)
	return v
}
func utf(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

func progressProc(hwnd, msg, w, l uintptr) uintptr {
	if value, ok := deskWindows.Load(hwnd); ok {
		p := value.(*progress)
		switch msg {
		case 0x10, 0x111: // WM_CLOSE or WM_COMMAND
			if msg == 0x10 || w&0xffff == 1 || w&0xffff == 2 && l == 0 {
				p.cancel()
				uiCall("EnableWindow", p.button, 0)
				uiCall("PostMessageW", hwnd, wmStatus, 5, 0)
			}
			return 0
		case wmStatus:
			if w < uintptr(len(stages)) {
				v := utf(stages[w])
				uiCall("SetWindowTextW", p.label, uintptr(unsafe.Pointer(v)))
				runtime.KeepAlive(v)
			}
			return 0
		case wmFinish:
			p.shortcut.Store(uiCall("SendMessageW", p.check, 0xf0, 0, 0) == 1)
			uiCall("DestroyWindow", hwnd)
			return 0
		case 2: // WM_DESTROY
			uiCall("PostQuitMessage", 0)
			return 0
		}
	}
	return uiCall("DefWindowProcW", hwnd, msg, w, l)
}

func showProgress(cancel context.CancelFunc, install bool) *progress {
	p := &progress{cancel: cancel, done: make(chan struct{})}
	visible := make(chan struct{})
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		defer close(p.done)
		type class struct {
			size, style                   uint32
			proc                          uintptr
			classExtra, windowExtra       int32
			instance, icon, cursor, brush uintptr
			menu, name                    *uint16
			smallIcon                     uintptr
		}
		instance, _, _ := kernel.NewProc("GetModuleHandleW").Call(0)
		wc := class{name: utf("AskSolver.DesktopV1.Setup"), proc: syscall.NewCallback(progressProc), instance: instance, brush: 6, cursor: uiCall("LoadCursorW", 0, 32512)}
		wc.size = uint32(unsafe.Sizeof(wc))
		if uiCall("RegisterClassExW", uintptr(unsafe.Pointer(&wc))) == 0 {
			close(visible)
			return
		}
		defer uiCall("UnregisterClassW", uintptr(unsafe.Pointer(wc.name)), instance)
		create := func(kind, text string, style, x, y, width, height, parent, id uintptr) uintptr {
			a, b := utf(kind), utf(text)
			h := uiCall("CreateWindowExW", 0, uintptr(unsafe.Pointer(a)), uintptr(unsafe.Pointer(b)), style, x, y, width, height, parent, id, instance, 0)
			runtime.KeepAlive(a)
			runtime.KeepAlive(b)
			return h
		}
		width, height := uintptr(520), uintptr(214)
		if !install {
			height = 170
		}
		x := (uiCall("GetSystemMetrics", 0) - width) / 2
		y := (uiCall("GetSystemMetrics", 1) - height) / 2
		p.hwnd = create("AskSolver.DesktopV1.Setup", "AskSolver", 0xc80000, x, y, width, height, 0, 0)
		if p.hwnd == 0 {
			close(visible)
			return
		}
		deskWindows.Store(p.hwnd, p)
		defer deskWindows.Delete(p.hwnd)
		p.label = create("STATIC", stages[0], 0x50000001, 12, 21, 478, 28, p.hwnd, 0)
		if install {
			create("STATIC", `%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`, 0x50000001, 8, 52, 490, 24, p.hwnd, 0)
			p.check = create("BUTTON", "创建桌面快捷方式  /  Create desktop shortcut", 0x50010003, 52, 84, 420, 24, p.hwnd, 2)
		}
		p.button = create("BUTTON", "取消  /  Cancel", 0x50010000, 177, height-91, 146, 31, p.hwnd, 1)
		uiCall("ShowWindow", p.hwnd, 5)
		uiCall("UpdateWindow", p.hwnd)
		close(visible)
		var msg [6]uintptr // MSG on amd64
		for {
			q := uiCall("GetMessageW", uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
			if int32(q) <= 0 {
				return
			}
			if uiCall("IsDialogMessageW", p.hwnd, uintptr(unsafe.Pointer(&msg))) == 0 {
				uiCall("TranslateMessage", uintptr(unsafe.Pointer(&msg)))
				uiCall("DispatchMessageW", uintptr(unsafe.Pointer(&msg)))
			}
		}
	}()
	<-visible
	return p
}
func (p *progress) stage(n int) {
	if p != nil && p.hwnd != 0 {
		uiCall("PostMessageW", p.hwnd, wmStatus, uintptr(n), 0)
	}
}
func (p *progress) finish() {
	if p == nil {
		return
	}
	p.stop.Do(func() {
		if p.hwnd != 0 {
			uiCall("PostMessageW", p.hwnd, wmFinish, 0, 0)
		}
		<-p.done
	})
}

func desktopMain(self, local string, args []string) error {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	root := filepath.Join(local, "AskSolver", "DesktopV1")
	p := showProgress(cancel, filepath.Dir(self) != root)
	defer p.finish()
	return run(ctx, p, self, local, args, func(path string, ready func() error) error {
		p.finish()
		if ctx.Err() != nil {
			return canceled
		}
		return launch(context.Background(), path, func() error {
			if err := ready(); err != nil {
				return err
			}
			if p.shortcut.Swap(false) {
				if e := entry.Desktop(root); e != nil && !errors.Is(e, os.ErrExist) {
					message("桌面快捷方式未创建，可在更新与恢复中重试。\nShortcut unavailable. Retry in Updates and recovery.")
				}
			}
			return nil
		})
	}, func() {
		p.finish()
		message("本次更新未应用，将尝试上次可用的版本。数据保留。\nTrying the last working version. Your data is retained.")
	})
}
