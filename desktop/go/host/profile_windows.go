//go:build windows && amd64

package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// Only the product owner holds the workspace lock across sessions. A previous
// process may have died before its CEF children let go of the cache. Never
// infer ownership from the random directory name or an old PID alone.
func newProfile(p paths) (*os.File, func(), error) {
	if p.explicit {
		reapProfiles(p.profiles)
	}
	name, err := os.MkdirTemp(p.profiles, ".browser-")
	if err != nil {
		return nil, nil, err
	}
	dir, marker, err := pinProfile(name)
	if err != nil {
		return nil, nil, err
	}
	if p.explicit && marker != "" {
		// On a volume without persistent file IDs or a writable marker,
		// cleanup is limited to the lifetime of this open directory.
		if f, err := os.OpenFile(filepath.Join(name, marker), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600); err == nil {
			f.Close()
		}
	}
	return dir, func() {
		if !clearProfile(dir, marker, 20) {
			fmt.Fprintln(os.Stderr, "临时窗口目录尚未完全释放。研究工作区已保留。")
		}
	}, nil
}

// os.Open on Windows excludes FILE_SHARE_DELETE. Keep that handle while
// removing children so a replacement directory cannot inherit permission.
// FileIdInfo is 128 bits on ReFS. Also bind the receipt to this name and
// creation time so a moved or recycled directory is not a new candidate.
func pinProfile(path string) (*os.File, string, error) {
	dir, err := os.Open(path)
	if err != nil {
		return nil, "", err
	}
	info, err := os.Lstat(path)
	if err != nil || !info.IsDir() || info.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		dir.Close()
		return nil, "", os.ErrInvalid
	}
	pinned, err := dir.Stat()
	if err != nil || !os.SameFile(info, pinned) {
		dir.Close()
		return nil, "", os.ErrInvalid
	}
	var id struct {
		Volume uint64
		File   [16]byte
	}
	ok, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetFileInformationByHandleEx").Call(
		dir.Fd(), 18, uintptr(unsafe.Pointer(&id)), unsafe.Sizeof(id))
	if ok == 0 || id.File == [16]byte{} {
		return dir, "", nil
	}
	created := info.Sys().(*syscall.Win32FileAttributeData).CreationTime
	marker := fmt.Sprintf(".asksolver-cef-%s-%x-%x-%x", filepath.Base(path)[len(".browser-"):], id.Volume, id.File, created.Nanoseconds())
	return dir, marker, nil
}

func reapProfiles(root string) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return
	}
	for _, entry := range entries {
		number, ok := strings.CutPrefix(entry.Name(), ".browser-")
		if !ok || !entry.IsDir() {
			continue
		}
		if _, err := strconv.ParseUint(number, 10, 32); err != nil {
			continue
		}
		path := filepath.Join(root, entry.Name())
		dir, marker, err := pinProfile(path)
		if err != nil {
			continue
		}
		if marker != "" {
			if st, err := os.Lstat(filepath.Join(path, marker)); err == nil && st.Mode().IsRegular() && st.Size() == 0 {
				clearProfile(dir, marker, 1)
				continue
			}
		}
		dir.Close()
	}
}

// Remove the receipt last. A locked file or a second interruption leaves
// enough information to retry. After unpinning, remove only an empty directory.
func clearProfile(dir *os.File, marker string, attempts int) bool {
	name := dir.Name()
	for i := 0; i < attempts; i++ {
		if i != 0 {
			time.Sleep(75 * time.Millisecond)
		}
		if removeContents(name, marker) {
			dir.Close()
			// Use RemoveDirectory, never DeleteFile, after dropping the pin.
			path, err := syscall.UTF16PtrFromString("\\\\?\\" + name)
			return err == nil && syscall.RemoveDirectory(path) == nil
		}
	}
	dir.Close()
	return false
}

func removeContents(path, marker string) bool {
	entries, err := os.ReadDir(path)
	if err != nil {
		return false
	}
	for _, child := range entries {
		if child.Name() != marker && os.RemoveAll(filepath.Join(path, child.Name())) != nil {
			return false
		}
	}
	if marker != "" {
		if err := os.Remove(filepath.Join(path, marker)); err != nil && !os.IsNotExist(err) {
			return false
		}
	}
	return true
}
