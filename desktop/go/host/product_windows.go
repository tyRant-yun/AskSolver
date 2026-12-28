//go:build windows && amd64 && product && nativecef

package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"

	"asksolver.local/jobs/reader"
)

// Product neither parses debug options nor publishes gateway details.
const probe = false

func options() {}

func (b *backend) startReaders(ctx context.Context, host, root, data string) func() {
	return reader.Start(ctx, b.transport, host, b.key, root, data)
}

// A GUI started directly has no pipe. An installed launcher gets exactly one
// line after the authenticated workbench has mounted, never a probe response.
func notifyReady() error {
	kind, err := syscall.GetFileType(syscall.Handle(os.Stdout.Fd()))
	if err != nil || kind != syscall.FILE_TYPE_PIPE {
		return nil
	}
	_, err = os.Stdout.WriteString("AskSolver.DesktopV1 ready\n")
	os.Stdout.Close()
	return err
}

func openWorkspace(_ string) (paths, func(), error) {
	name, _ := syscall.UTF16PtrFromString("Local\\AskSolver.DesktopV1")
	mutex, _, err := syscall.NewLazyDLL("kernel32.dll").NewProc("CreateMutexW").Call(0, 0, uintptr(unsafe.Pointer(name)))
	if mutex == 0 {
		return paths{}, nil, hint("无法确认是否已启动，请检查本机权限。", err)
	}
	release := func() { syscall.CloseHandle(syscall.Handle(mutex)) }
	if errors.Is(err, syscall.ERROR_ALREADY_EXISTS) {
		release()
		return paths{}, nil, errBusy
	}
	p, lock, err := lockData(os.Getenv("LOCALAPPDATA"))
	if err != nil {
		release()
		if errors.Is(err, syscall.Errno(32)) {
			return paths{}, nil, errBusy
		} // ERROR_SHARING_VIOLATION
		return paths{}, nil, hint("无法独占打开本机研究目录。请关闭其他会话中的 AskSolver，检查本地目录权限和磁盘空间，保留原数据。", err)
	}
	return p, func() { syscall.CloseHandle(lock); release() }, nil
}

// The session mutex alone cannot exclude a writer in another Windows session.
// Create one level at a time, refusing redirected paths before creating children.
func lockData(base string) (paths, syscall.Handle, error) {
	if !filepath.IsAbs(base) || len(filepath.VolumeName(base)) != 2 || filepath.Clean(base) != base {
		return paths{}, 0, errors.New("invalid local application directory")
	}
	for path := base; path != filepath.Dir(path); path = filepath.Dir(path) {
		if err := localDir(path); err != nil {
			return paths{}, 0, err
		}
	}
	dir := base
	firstLaunch := false
	for _, part := range []string{"AskSolver", "DesktopV1", "data"} {
		dir = filepath.Join(dir, part)
		err := os.Mkdir(dir, 0700)
		if err != nil && !errors.Is(err, os.ErrExist) {
			return paths{}, 0, err
		}
		if part == "data" {
			// Updates and reinstalls preserve the workspace, unlike the CEF profile.
			firstLaunch = err == nil
		}
		if err := localDir(dir); err != nil {
			return paths{}, 0, err
		}
	}
	path, err := syscall.UTF16PtrFromString(filepath.Join(dir, ".desktop-v1.lock"))
	if err != nil {
		return paths{}, 0, err
	}
	h, err := syscall.CreateFile(path, syscall.GENERIC_READ|syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_ALWAYS, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return paths{}, 0, err
	}
	return paths{data: dir, profiles: filepath.Dir(dir), explicit: true, firstLaunch: firstLaunch}, h, nil
}

func localDir(dir string) error {
	st, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if !st.IsDir() || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return errors.New("expected local application directory")
	}
	return nil
}
