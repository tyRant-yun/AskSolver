//go:build windows && amd64

package main

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"
)

// OPENFILENAMEW on Windows x64. No hook, template or caller-provided buffer.
type openFileName struct {
	Size                           uint32
	Owner, Instance                uintptr
	Filter, CustomFilter           *uint16
	CustomMax, Index               uint32
	File                           *uint16
	Max                            uint32
	FileTitle                      *uint16
	MaxTitle                       uint32
	InitialDir, Title              *uint16
	Flags                          uint32
	Offset, Extension              uint16
	DefaultExt                     *uint16
	Data, Hook, Template, Reserved uintptr
	Extra, FlagsEx                 uint32
}

var dialogUser = syscall.NewLazyDLL("user32.dll")
var dismissOwnedDialog = syscall.NewCallback(func(window, owner uintptr) uintptr {
	parent, _, _ := dialogUser.NewProc("GetWindow").Call(window, 4) // GW_OWNER
	if parent == owner {
		dialogUser.NewProc("PostMessageW").Call(window, 0x10, 0, 0) // WM_CLOSE
	}
	return 1
})

// GetOpenFileName blocks its calling thread. A cancelled request may close
// only the owned dialog on that pinned thread, never another application.
func choosePair(ctx context.Context, pid uint32, english bool) ([]string, error) {
	owner, _, _ := dialogUser.NewProc("GetForegroundWindow").Call()
	var actual uint32
	dialogUser.NewProc("GetWindowThreadProcessId").Call(owner, uintptr(unsafe.Pointer(&actual)))
	if pid == 0 || pid != actual || owner == 0 {
		return nil, os.ErrPermission
	}
	kernel := syscall.NewLazyDLL("kernel32.dll")
	system := driverDirectory(kernel)
	if system == "" {
		return nil, os.ErrInvalid
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	dpi := dialogUser.NewProc("SetThreadDpiAwarenessContext")
	if dpi.Find() == nil {
		old, _, _ := dpi.Call(^uintptr(3)) // Per-monitor V2
		if old != 0 {
			defer dpi.Call(old)
		}
	}
	title := "同时选择策略档 (.rls) 和回执 (.json)"
	label := "策略档与回执"
	if english {
		title = "Select a study (.rls) and its receipt (.json)"
		label = "Study and receipt"
	}
	filter := utf16.Encode([]rune(label + "\x00*.rls;*.json\x00\x00"))
	text, _ := syscall.UTF16PtrFromString(title)
	buffer := make([]uint16, 65536)
	const explorer = 0x00080000
	const multi = 0x00000200
	const existing = 0x1000 | 0x800
	const noRecent = 0x02000000
	const noChangeDir = 0x8
	const noShortcuts = 0x00100000
	const hideReadOnly = 0x04
	f := openFileName{Owner: owner, Filter: &filter[0], Index: 1, Title: text, File: &buffer[0], Max: uint32(len(buffer)), Flags: explorer | multi | existing | noRecent | noChangeDir | noShortcuts | hideReadOnly}
	f.Size = uint32(unsafe.Sizeof(f))
	dll := syscall.NewLazyDLL(filepath.Join(system, "comdlg32.dll"))
	id, _, _ := kernel.NewProc("GetCurrentThreadId").Call()
	done := make(chan struct{})
	finished := make(chan struct{})
	stop := context.AfterFunc(ctx, func() {
		defer close(finished)
		for {
			dialogUser.NewProc("EnumThreadWindows").Call(id, dismissOwnedDialog, owner)
			select {
			case <-done:
				return
			case <-time.After(100 * time.Millisecond):
			}
		}
	})
	defer func() {
		close(done)
		if !stop() {
			<-finished
		}
	}()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	ok, _, _ := dll.NewProc("GetOpenFileNameW").Call(uintptr(unsafe.Pointer(&f)))
	if ok == 0 {
		if code, _, _ := dll.NewProc("CommDlgExtendedError").Call(); code == 0 {
			return nil, nil
		}
		return nil, os.ErrInvalid
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return parsePair(buffer)
}
