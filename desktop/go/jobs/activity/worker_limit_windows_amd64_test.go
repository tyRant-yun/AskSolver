//go:build windows && amd64

package activity

import (
	"syscall"
	"testing"
	"unsafe"
)

func TestProcessLimitIsPerWorker(t *testing.T) {
	job, _, err := kernel.NewProc("CreateJobObjectW").Call(0, 0)
	if job == 0 {
		t.Fatal(err)
	}
	defer syscall.CloseHandle(syscall.Handle(job))
	var limits struct {
		Times                              [2]int64
		Flags                              uint32
		Rest                               [92]byte
		Process, Job, PeakProcess, PeakJob uint64
	}
	limits.Flags = 0x100
	limits.Process = 1 << 30
	if ok, _, err := kernel.NewProc("SetInformationJobObject").Call(job, 9, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits)); ok == 0 {
		t.Fatal(err)
	}
	m := Machine(job, "")
	if !m.Known {
		t.Fatal("sample")
	}
	// Only host-wide headroom and concurrency are deterministic. The per-process
	// limit comes from the real Windows job and must not become a shared pool.
	m.Threads = 4
	m.Available = 8 << 30
	m.CommitFree = 12 << 30
	q := New()
	for i := 1; i <= 2; i++ {
		a := lock(i, 768*mib, 768*mib)
		if q.Submit(a, int64(i)) != nil || len(q.Admit(m, int64(i))) != 1 || q.Rows()[0].Status != "running" {
			t.Fatalf("blocked worker %d, %v", i, q.Rows()[0].Reason)
		}
	}
	b := lock(3, 1<<30+1, 1<<30+1)
	if q.Submit(b, 3) != nil {
		t.Fatal("submit")
	}
	ev := q.Admit(m, 3)
	if len(ev) != 1 || ev[0].Action != "refuse" || ev[0].Reason != "process-commit" || ev[0].Available != 1<<30 {
		t.Fatalf("missed process limit %+v", ev)
	}
	t.Log("two grants of 768 MiB under independent Windows 1GiB per-process ceiling; 1GiB+1 rejected")
}
