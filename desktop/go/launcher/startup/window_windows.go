//go:build windows && amd64

package startup

import (
	"context"
	"runtime"
	"sync"
	"sync/atomic"
	"syscall"
	"unsafe"
)

var user32 = syscall.NewLazyDLL("user32.dll")
var deskWindows sync.Map // HWND -> *Window, owned by the message loop

type Window struct {
	cover                      art
	cancelling                 bool
	hwnd, label, button, check uintptr
	done                       chan struct{}
	cancel                     context.CancelFunc
	shortcut                   atomic.Bool
	stop                       sync.Once
}

const (
	Checking        = 0
	StartingService = 6
	OpeningEditor   = 7
	Saving          = 8
	wmStatus        = 0x8001
	wmFinish        = 0x8002
)

var stages = []string{
	"正在检查应用签名…  Checking signature…",
	"正在验证完整安装包…  Verifying download…",
	"正在解压应用…  Unpacking files…",
	"正在校验程序目录…  Checking application files…",
	"正在启动 AskSolver…  Starting AskSolver…",
	"正在取消，保留原版本…  Canceling…",
	"正在启动本地研究服务…  Starting local research service…",
	"正在打开研究工作台…  Opening the workbench…",
	"正在等待研究操作安全结束，请勿强制关闭。",
}

//go:uintptrescapes
func uiCall(proc string, args ...uintptr) uintptr {
	v, _, _ := user32.NewProc(proc).Call(args...)
	return v
}
func utf(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

func progressProc(hwnd, msg, w, l uintptr) uintptr {
	if value, ok := deskWindows.Load(hwnd); ok {
		p := value.(*Window)
		switch msg {
		case 0x0f: // WM_PAINT
			p.cover.paint(hwnd)
			return 0
		case 0x113: // WM_TIMER
			p.cover.advance(hwnd)
			return 0
		case 0x138, 0x135: // WM_CTLCOLORSTATIC, WM_CTLCOLORBTN
			gdiCall("SetTextColor", w, ink)
			gdiCall("SetBkColor", w, warm)
			return p.cover.background
		case 0x10, 0x111: // WM_CLOSE or WM_COMMAND
			if msg == 0x10 || w&0xffff == 1 || w&0xffff == 2 && l == 0 {
				if p.cancel == nil || p.cancelling {
					return 0
				}
				p.cancelling = true
				p.cancel()
				uiCall("EnableWindow", p.button, 0)
				uiCall("PostMessageW", hwnd, wmStatus, 5, 0)
			}
			return 0
		case wmStatus:
			if w < uintptr(len(stages)) && (!p.cancelling || w == 5) {
				v := utf(stages[w])
				uiCall("SetWindowTextW", p.label, uintptr(unsafe.Pointer(v)))
				runtime.KeepAlive(v)
			}
			return 0
		case wmFinish:
			uiCall("KillTimer", hwnd, 1)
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

func Show(cancel context.CancelFunc, install bool, initial int) *Window {
	p := &Window{cancel: cancel, done: make(chan struct{})}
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
		instance, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
		p.cover.init(instance)
		defer p.cover.close()
		wc := class{name: utf("AskSolver.DesktopV1.Setup"), proc: syscall.NewCallback(progressProc), instance: instance, icon: loadIcon(instance, uiCall("GetSystemMetrics", 11)), smallIcon: loadIcon(instance, uiCall("GetSystemMetrics", 49)), brush: p.cover.background, cursor: uiCall("LoadCursorW", 0, 32512)}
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
		width, height := uintptr(536), uintptr(333)
		if install {
			height += 64
		}
		if cancel == nil {
			height -= 46
		}
		x := (uiCall("GetSystemMetrics", 0) - width) / 2
		y := (uiCall("GetSystemMetrics", 1) - height) / 2
		style := uintptr(0x02c00000) // caption and clip child controls
		if cancel != nil {
			style |= 0x80000
		}
		p.hwnd = create("AskSolver.DesktopV1.Setup", "AskSolver", style, x, y, width, height, 0, 0)
		if p.hwnd == 0 {
			close(visible)
			return
		}
		deskWindows.Store(p.hwnd, p)
		defer deskWindows.Delete(p.hwnd)
		var rc rect
		uiCall("GetClientRect", p.hwnd, uintptr(unsafe.Pointer(&rc)))
		cw := uintptr(rc.right)
		control := func(kind, text string, style, y, w, h, id, font uintptr) uintptr {
			child := create(kind, text, style, (cw-w)/2, y, w, h, p.hwnd, id)
			uiCall("SendMessageW", child, 0x30, font, 0) // WM_SETFONT
			return child
		}
		p.label = control("STATIC", stages[initial], 0x50000001, 183, cw-12, 28, 0, p.cover.body)
		if install {
			control("STATIC", `%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`, 0x50000001, 214, cw-12, 24, 0, p.cover.small)
			p.check = control("BUTTON", "创建桌面快捷方式  /  Create desktop shortcut", 0x50010003, 246, 360, 25, 2, p.cover.body)
		}
		if cancel != nil {
			p.button = control("BUTTON", "取消  /  Cancel", 0x50010000, uintptr(rc.bottom)-56, 146, 33, 1, p.cover.body)
		}
		uiCall("SetTimer", p.hwnd, 1, 40, 0)
		uiCall("ShowWindow", p.hwnd, 4)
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
func (p *Window) Stage(n int) {
	if p != nil && p.hwnd != 0 {
		uiCall("PostMessageW", p.hwnd, wmStatus, uintptr(n), 0)
	}
}
func (p *Window) Shortcut() bool { return p.shortcut.Swap(false) }
func (p *Window) Finish() {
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
