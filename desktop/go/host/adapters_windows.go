//go:build windows && amd64

package main

import (
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

// Only the present display class and a short vendor allowlist are relevant.
// An adapter does not establish driver health, available memory or CUDA support.
// Never persist or return a device or instance identifier.
func adapterVendor(id string) string {
	prefix, _, ok := strings.Cut(id, "&")
	if !ok {
		return ""
	}
	switch strings.ToUpper(prefix) {
	case "PCI\\VEN_10DE":
		return "nvidia"
	case "PCI\\VEN_1002":
		return "amd"
	case "PCI\\VEN_8086":
		return "intel"
	}
	return ""
}

// displayVendors runs lazily for the authenticated desktop status panel.
// Missing APIs or an unrecognized device give no positive match.
func displayVendors() []string {
	dir := driverDirectory(syscall.NewLazyDLL("kernel32.dll"))
	if dir == "" {
		return nil
	}
	api, err := syscall.LoadDLL(filepath.Join(dir, "setupapi.dll"))
	if err != nil {
		return nil
	}
	defer api.Release()
	get, e1 := api.FindProc("SetupDiGetClassDevsW")
	next, e2 := api.FindProc("SetupDiEnumDeviceInfo")
	identity, e3 := api.FindProc("SetupDiGetDeviceInstanceIdW")
	closeList, e4 := api.FindProc("SetupDiDestroyDeviceInfoList")
	if e1 != nil || e2 != nil || e3 != nil || e4 != nil {
		return nil
	}
	display := syscall.GUID{Data1: 0x4d36e968, Data2: 0xe325, Data3: 0x11ce, Data4: [8]byte{0xbf, 0xc1, 0x08, 0x00, 0x2b, 0xe1, 0x03, 0x18}}
	const present = 2
	list, _, _ := get.Call(uintptr(unsafe.Pointer(&display)), 0, 0, present)
	if list == uintptr(syscall.InvalidHandle) {
		return nil
	}
	defer closeList.Call(list)
	seen := map[string]bool{}
	var vendors []string
	for i := uintptr(0); ; i++ {
		var dev struct {
			Size     uint32
			Class    syscall.GUID
			Instance uint32
			Reserved uintptr
		}
		dev.Size = uint32(unsafe.Sizeof(dev))
		if ok, _, _ := next.Call(list, i, uintptr(unsafe.Pointer(&dev))); ok == 0 {
			break
		}
		var id [256]uint16
		if ok, _, _ := identity.Call(list, uintptr(unsafe.Pointer(&dev)), uintptr(unsafe.Pointer(&id[0])), uintptr(len(id)), 0); ok == 0 {
			continue
		}
		name := adapterVendor(syscall.UTF16ToString(id[:]))
		if name != "" && !seen[name] {
			seen[name] = true
			vendors = append(vendors, name)
		}
	}
	return vendors
}
