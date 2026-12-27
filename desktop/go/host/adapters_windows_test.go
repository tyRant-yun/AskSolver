//go:build windows && amd64

package main

import "testing"

func TestOnlyRecognizedDisplayVendors(t *testing.T) {
	for in, want := range map[string]string{
		"PCI\\VEN_10DE&DEV_ABCD":    "nvidia",
		"pci\\ven_1002&DEV_0001":    "amd",
		"PCI\\VEN_8086&DEV_1234":    "intel",
		"ROOT\\VEN_10DE&DEV_1234":   "",
		"PCI\\VEN_0000&SUBSYS_8086": "",
		"PCI\\VEN_10DE0&DEV_0000":   "",
		"PCI\\VEN_10DE":             "",
	} {
		if actual := adapterVendor(in); actual != want {
			t.Fatalf("expected %q, got %q", want, actual)
		}
	}
	seen := map[string]bool{}
	for _, name := range displayVendors() {
		if seen[name] || name != "nvidia" && name != "amd" && name != "intel" {
			t.Fatal("unexpected adapter detail")
		}
		seen[name] = true
	}
	t.Logf("present supported vendor groups: %d", len(seen))
}
