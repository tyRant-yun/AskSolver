//go:build windows && amd64

// Package space takes a fresh quota-aware sample of the installation volume.
// The host and the launcher check separate phases. Neither counts an already
// retained partial or an installed version as a future allocation.
package space

import (
	"errors"
	"math"
	"os"
	"syscall"
	"unsafe"

	"asksolver.local/launcher/internal/trust"
)

type Shortage struct{ Need, Available int64 }

func (*Shortage) Error() string { return "insufficient installation space" }

var Unknown = errors.New("installation volume unavailable")
var available = syscall.NewLazyDLL("kernel32.dll").NewProc("GetDiskFreeSpaceExW")

func Check(dir string, need int64) error {
	path, e := syscall.UTF16PtrFromString(dir)
	if e != nil || need < 0 {
		return Unknown
	}
	var n uint64
	if ok, _, _ := available.Call(uintptr(unsafe.Pointer(path)), uintptr(unsafe.Pointer(&n)), 0, 0); ok == 0 || n > math.MaxInt64 {
		return Unknown
	}
	free := int64(n)
	room := max(0, free-min(256<<20, max(32<<20, free/128)))
	if need > room {
		return &Shortage{need, room}
	}
	return nil
}

// Expanded checks the same authenticated directory the installer extracts.
func Expanded(path string, size int64) (int64, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	_, n, err := trust.Contents(f, size)
	return n, err
}
