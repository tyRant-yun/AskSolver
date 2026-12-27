//go:build windows && amd64 && pack

package main

import (
	"encoding/binary"
	"fmt"
	"os"
	"runtime"
	"syscall"
	"unsafe"
)

// Resource 101 is shared by the two unsigned Go images and our own CEF DLL.
// Never edit the CEF bootstrap, an installed program or a signed installer.
func addBrand(file, icon string) error {
	data, err := os.ReadFile(icon)
	if err != nil {
		return err
	}
	le := binary.LittleEndian
	const frames = 9
	if len(data) < 6+16*frames || le.Uint32(data) != 1<<16 || le.Uint16(data[4:]) != frames {
		return fmt.Errorf("invalid AskSolver icon header")
	}
	group := append(make([]byte, 0, 6+14*frames), data[:6]...)
	dll := syscall.NewLazyDLL("kernel32.dll")
	name, err := syscall.UTF16PtrFromString(file)
	if err != nil {
		return err
	}
	handle, _, err := dll.NewProc("BeginUpdateResourceW").Call(uintptr(unsafe.Pointer(name)), 0)
	if handle == 0 {
		return fmt.Errorf("begin icon for %s: %w", file, err)
	}
	end := dll.NewProc("EndUpdateResourceW")
	defer func() {
		if handle != 0 {
			end.Call(handle, 1)
		}
	}()
	update := dll.NewProc("UpdateResourceW")
	put := func(kind, id uintptr, b []byte) error {
		ok, _, e := update.Call(handle, kind, id, 0, uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
		runtime.KeepAlive(b)
		if ok == 0 {
			return fmt.Errorf("resource %d/%d: %w", kind, id, e)
		}
		return nil
	}
	next := 6 + frames*16
	for i, size := range []int{16, 20, 24, 32, 40, 48, 64, 128, 256} {
		entry := data[6+16*i:][:16]
		n := int(le.Uint32(entry[8:]))
		if entry[0] != byte(size) || entry[1] != byte(size) || le.Uint16(entry[6:]) != 32 ||
			int(le.Uint32(entry[12:])) != next || n != 40+size*(size*4+((size+31)/32)*4) || next+n > len(data) {
			return fmt.Errorf("invalid icon frame %d", size)
		}
		if err := put(3, uintptr(i+1), data[next:next+n]); err != nil {
			return err
		}
		next += n
		group = append(group, entry[:12]...)
		group = le.AppendUint16(group, uint16(i+1))
	}
	if next != len(data) {
		return fmt.Errorf("trailing bytes in icon")
	}
	if err := put(14, 101, group); err != nil {
		return err
	}
	ok, _, err := end.Call(handle, 0)
	handle = 0
	if ok == 0 {
		return fmt.Errorf("commit icon: %w", err)
	}
	return nil
}
