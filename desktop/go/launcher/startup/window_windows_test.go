//go:build windows && amd64 && !pack && progresscheck

package startup

import (
	"context"
	"syscall"
	"testing"
	"time"
	"unsafe"
)

// An explicit visible-window smoke test. Never call the real desktop shortcut
// resolver here: exercise the opt-in control without creating a user item.
func TestInstallerWindow(t *testing.T) {
	for _, install := range []bool{true, false} {
		ctx, cancel := context.WithCancel(context.Background())
		started := time.Now()
		p := Show(cancel, install, Checking)
		defer p.Finish()
		defer cancel()
		if p.hwnd == 0 || uiCall("IsWindowVisible", p.hwnd) != 1 || p.button == 0 || p.label == 0 {
			t.Fatal("missing feedback")
		}
		elapsed := time.Since(started)
		if install {
			if p.check == 0 || uiCall("SendMessageW", p.check, 0xf0, 0, 0) != 0 {
				t.Fatal("shortcut must be opt-in")
			}
			uiCall("SendMessageW", p.check, 0xf5, 0, 0)
			if ctx.Err() != nil {
				t.Fatal("shortcut canceled installation")
			}
		}
		uiCall("SendMessageW", p.hwnd, wmStatus, 2, 0)
		var b [130]uint16
		uiCall("GetWindowTextW", p.label, uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
		if syscall.UTF16ToString(b[:]) != stages[2] {
			t.Fatal("wrong stage", syscall.UTF16ToString(b[:]))
		}
		uiCall("SendMessageW", p.button, 0xf5, 0, 0)
		select {
		case <-ctx.Done():
		case <-time.After(2 * time.Second):
			t.Fatal("did not cancel")
		}
		p.Finish()
		if p.shortcut.Load() != install || uiCall("IsWindow", p.hwnd) != 0 {
			t.Fatal("wrong consent or leaked window")
		}
		t.Log("installer", install, "show", elapsed, "canceled and released")
	}
}
