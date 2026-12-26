//go:build windows && amd64 && nativecef && product

package main

import (
	"context"
	"runtime"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

// The GUI subsystem has no console. Keep the startup notice responsive while
// Node checks the payload. Only the window's owning thread may destroy it.
func progress(text string, cancel context.CancelFunc) func() {
	stop, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		dll := syscall.NewLazyDLL("user32.dll")
		create := dll.NewProc("CreateWindowExW")
		metrics := dll.NewProc("GetSystemMetrics")
		width, _, _ := metrics.Call(0)
		height, _, _ := metrics.Call(1)
		class, _ := syscall.UTF16PtrFromString("STATIC")
		title, _ := syscall.UTF16PtrFromString("AskSolver")
		label, _ := syscall.UTF16PtrFromString(text)
		style := uintptr(0x80c00000) // WS_POPUP | WS_CAPTION
		if cancel != nil {
			style |= 0x80000
		} // WS_SYSMENU
		hwnd, _, _ := create.Call(0, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(title)), style, (width-460)/2, (height-122)/2, 460, 122, 0, 0, 0, 0)
		if hwnd == 0 {
			return
		}
		create.Call(0, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(label)), 0x50000201, 0, 0, 450, 85, hwnd, 0, 0, 0) // centered child
		dll.NewProc("ShowWindow").Call(hwnd, 4)                                                                                  // SW_SHOWNOACTIVATE
		peek, dispatch := dll.NewProc("PeekMessageW"), dll.NewProc("DispatchMessageW")
		isWindow := dll.NewProc("IsWindow")
		ticker := time.NewTicker(30 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-stop:
				dll.NewProc("DestroyWindow").Call(hwnd)
				return
			case <-ticker.C:
				var msg [6]uintptr // MSG on Win64
				for range 32 {
					ok, _, _ := peek.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0, 1)
					if ok == 0 {
						break
					}
					dispatch.Call(uintptr(unsafe.Pointer(&msg)))
					if exists, _, _ := isWindow.Call(hwnd); exists == 0 {
						if cancel != nil {
							cancel()
						}
						return
					}
				}
			}
		}
	}()
	return sync.OnceFunc(func() { close(stop); <-done })
}
