//go:build windows && amd64

package activity

import "testing"

func TestWindowsMemorySample(t *testing.T) {
	m := Sample()
	if !m.Known || m.Physical == 0 || m.Available > m.Physical || m.CommitLimit == 0 || m.CommitFree > m.CommitLimit || m.ProcessFree < 0 {
		t.Fatal("invalid system counters")
	}
	if JobUsage(0).Known {
		t.Fatal("unbound job must not query inherited job")
	}
}
