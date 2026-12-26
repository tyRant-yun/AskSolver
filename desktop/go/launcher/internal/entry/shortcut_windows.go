//go:build windows && amd64

// Package entry creates a user-requested Windows shortcut without a shell,
// registry changes or overwriting an existing item.
package entry

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"

	"asksolver.local/launcher/internal/queue"
)

var (
	ole       = syscall.NewLazyDLL("ole32.dll")
	failure   = errors.New("could not create desktop shortcut")
	clsid     = syscall.GUID{Data1: 0x00021401, Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
	linkID    = syscall.GUID{Data1: 0x000214f9, Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
	persistID = syscall.GUID{Data1: 0x0000010b, Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
)

// Desktop resolves the current user's local Desktop only after explicit
// consent. The only possible target is the stable starter, without arguments.
func Desktop(root string) error {
	var path [260]uint16
	status, _, _ := syscall.NewLazyDLL("shell32.dll").NewProc("SHGetFolderPathW").Call(0, 0x10, 0, 0, uintptr(unsafe.Pointer(&path[0])))
	if status != 0 {
		return failure
	}
	return create(syscall.UTF16ToString(path[:]), root)
}

func create(dir, root string) error {
	target := filepath.Join(root, "AskSolver.exe")
	if !filepath.IsAbs(dir) || len(filepath.VolumeName(dir)) != 2 || queue.Plain(dir, true) != nil || queue.Plain(target, false) != nil {
		return failure
	}
	out := filepath.Join(dir, "AskSolver.lnk")
	if _, err := os.Lstat(out); err == nil {
		return os.ErrExist
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	tmp, err := os.MkdirTemp(dir, ".AskSolver-")
	if err != nil {
		return err
	}
	path := filepath.Join(tmp, "AskSolver.lnk")
	defer os.Remove(tmp)
	defer os.Remove(path)
	if err = save(path, target); err != nil {
		return err
	}
	a, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	b, err := syscall.UTF16PtrFromString(out)
	if err != nil {
		return err
	}
	return syscall.MoveFile(a, b)
}

type comObject struct{ vt *[21]uintptr }

func (c *comObject) release() { syscall.SyscallN(c.vt[2], uintptr(unsafe.Pointer(c))) }

// IShellLinkW.SetPath and IPersistFile.Save use the SDK vtable order.
func save(path, target string) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	hr, _, _ := ole.NewProc("CoInitializeEx").Call(0, 2)
	if int32(hr) < 0 {
		return failure
	}
	defer ole.NewProc("CoUninitialize").Call()
	var link, file *comObject
	hr, _, _ = ole.NewProc("CoCreateInstance").Call(uintptr(unsafe.Pointer(&clsid)), 0, 1, uintptr(unsafe.Pointer(&linkID)), uintptr(unsafe.Pointer(&link)))
	if int32(hr) < 0 {
		return failure
	}
	defer link.release()
	exe, err := syscall.UTF16PtrFromString(target)
	if err != nil {
		return err
	}
	hr, _, _ = syscall.SyscallN(link.vt[20], uintptr(unsafe.Pointer(link)), uintptr(unsafe.Pointer(exe)))
	if int32(hr) < 0 {
		return failure
	}
	hr, _, _ = syscall.SyscallN(link.vt[0], uintptr(unsafe.Pointer(link)), uintptr(unsafe.Pointer(&persistID)), uintptr(unsafe.Pointer(&file)))
	if int32(hr) < 0 {
		return failure
	}
	defer file.release()
	dest, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	hr, _, _ = syscall.SyscallN(file.vt[6], uintptr(unsafe.Pointer(file)), uintptr(unsafe.Pointer(dest)), 1)
	if int32(hr) < 0 {
		return failure
	}
	return nil
}
