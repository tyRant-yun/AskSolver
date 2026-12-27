package activity

import (
	"testing"
)

func lock(i int, minimum, maximum int64) Request {
	r := work(i, "node-lock", "normal", 0)
	r.Budget = &Budget{MinBytes: minimum}
	if maximum >= 0 {
		r.Budget.MaxBytes = &maximum
	}
	return r
}

func machine() Resources { return Resources{Memory: ample, Threads: 6} }

func TestGrantUsesLiveBudgetOnlyOnce(t *testing.T) {
	for _, tc := range []struct {
		used, need int64
		allowed    bool
	}{
		{0, 5 << 30, false}, {2 << 30, 5 << 30, true}, {2 << 30, 5<<30 + 1, false}, {2 << 30, 4 << 30, true},
	} {
		// Eight GiB free and one GiB OS slack. Four GiB granted to A.
		// A's actual private use at this sample is already reflected in free.
		q := New()
		a, b := lock(1, 4<<30, 4<<30), lock(2, tc.need, tc.need)
		if q.Submit(a, 1) != nil {
			t.Fatal("submit A")
		}
		first := q.Admit(machine(), 1)
		if len(first) != 1 || first[0].Grant.MemoryBytes != 4<<30 {
			t.Fatal("first", first)
		}
		if q.Submit(b, 2) != nil {
			t.Fatal("submit B")
		}
		m := machine()
		m.Workers = map[string]Charge{a.ID: {Commit: tc.used, Resident: tc.used}}
		start := q.Admit(m, 3)
		if (len(start) == 1) != tc.allowed {
			t.Fatalf("%+v %#v %#v", tc, start, q.Rows())
		}
		if !tc.allowed {
			if q.Rows()[0].Reason != "reservation" {
				t.Fatal(q.Rows())
			}
			if len(q.Admit(m, 45000)) > 0 {
				t.Fatal("normal long task timed out waiting for peer")
			}
			if !q.Finish(a.ID, "succeeded", "", 45001) {
				t.Fatal("lost owner")
			}
			if got := q.Admit(m, 45001); len(got) != 1 || got[0].Action != "start" {
				t.Fatal(got)
			}
		}
	}
}

func TestVerifierDoesNotReserveAlreadyWrittenDisk(t *testing.T) {
	q := New()
	a, b := lock(1, 80*mib, 80*mib), lock(2, 80*mib, 80*mib)
	a.Kind, b.Kind = "verify", "verify"
	a.Budget.DiskBytes, b.Budget.DiskBytes = 3<<30, 2<<30
	disk := int64(4 << 30)
	m := machine()
	m.Disk = &disk
	if q.Submit(a, 1) != nil || len(q.Admit(m, 1)) != 1 || q.Submit(b, 2) != nil || len(q.Admit(m, 2)) != 0 {
		t.Fatal("overlap")
	}
	if q.BeginVerification(b.ID) != 0 || !q.BindUpload(a.ID, 3<<30) {
		t.Fatal("ungranted")
	}
	disk = 2 << 30
	if q.BeginVerification(a.ID) != 3<<30 || q.BeginVerification(a.ID) != 0 || q.BindUpload(a.ID, 3<<30) {
		t.Fatal("replayed")
	}
	if got := q.Admit(m, 3); len(got) != 1 || got[0].ID != b.ID || got[0].Action != "start" {
		t.Fatal(got)
	}
	c, _, _ := q.account(m)
	if c.memory != 160*mib || c.disk != 2<<30 || c.cpu != 2 {
		t.Fatal(c)
	}
}

func TestGrantLimitsAndUnknownSample(t *testing.T) {
	for _, tc := range []struct {
		reason string
		change func(*Resources, *Budget)
		avail  int64
	}{
		{"ram", func(m *Resources, b *Budget) { m.Available = 900 * mib }, 132 * mib},
		{"process-commit", func(m *Resources, b *Budget) { m.ProcessFree = 1200 * mib }, 176 * mib},
		{"commit", func(m *Resources, b *Budget) { m.CommitFree = 1200 * mib }, 176 * mib},
		{"sample", func(m *Resources, b *Budget) { m.Known = false }, 0},
		{"job-commit", func(m *Resources, b *Budget) { free := int64(128 * mib); m.JobFree = &free }, 128 * mib},
		{"ceiling", func(m *Resources, b *Budget) { n := int64(150 * mib); b.MaxBytes = &n }, 150 * mib},
		{"cpu", func(m *Resources, b *Budget) { b.CPUThreads = 7 }, 6},
		{"disk", func(m *Resources, b *Budget) { n := int64(20 * mib); m.Disk = &n; b.DiskBytes = 200 * mib }, 20 * mib},
		{"vram", func(m *Resources, b *Budget) {
			idx := 1
			m.VRAM = map[int]int64{1: 64 * mib}
			b.DeviceIndex = &idx
			b.VRAMBytes = 512 * mib
		}, 64 * mib},
	} {
		t.Run(tc.reason, func(t *testing.T) {
			m := machine()
			q := New()
			a := lock(1, 260*mib, -1)
			tc.change(&m, a.Budget)
			if q.Submit(a, 1) != nil {
				t.Fatal("submit")
			}
			e := q.Admit(m, 1)
			if len(e) == 0 {
				e = q.Admit(m, 10000)
			}
			if len(e) != 1 || e[0].Action != "refuse" || e[0].Reason != tc.reason || e[0].Limit == nil || e[0].Available != tc.avail || e[0].Required <= e[0].Available {
				t.Fatalf("expected %s (%d); got %+v %#v", tc.reason, tc.avail, e, q.Rows())
			}
		})
	}
}
func TestDynamicRootAndDeviceReservation(t *testing.T) {
	q := New()
	a := lock(1, 256*mib, -1)
	if q.Submit(a, 1) != nil {
		t.Fatal("submit")
	}
	m := machine()
	if got := q.Admit(m, 1); len(got) != 1 || got[0].Grant.MemoryBytes != 7<<30 {
		t.Fatalf("artificial cap: %+v", got)
	}
	if !q.Finish(a.ID, "succeeded", "", 2) {
		t.Fatal("finish")
	}
	idx := 0
	disk := int64(2 << 30)
	m.Disk = &disk
	m.VRAM = map[int]int64{0: 4 << 30, 1: 4 << 30}
	for i := 2; i < 5; i++ {
		req := lock(i, 2*mib, 32*mib)
		req.Kind = "gpu"
		req.Budget.DeviceIndex = &idx
		if i == 4 {
			other := 1
			req.Budget.DeviceIndex = &other
		}
		req.Budget.VRAMBytes = 3 << 30
		req.Budget.DiskBytes = 100 * mib
		if q.Submit(req, 4) != nil {
			t.Fatal("submit")
		}
	}
	got := q.Admit(m, 5)
	if len(got) != 2 || got[0].ID != work(2, "", "", 0).ID || got[1].ID != work(4, "", "", 0).ID {
		t.Fatal(got)
	}
	if got[1].Grant.VRAMBytes != 3<<30 || got[1].Grant.DiskBytes != 100*mib {
		t.Fatal("grant mismatch")
	}
}

// A peer's committed pages have already reduced the counters. They are
// grounds to wait, never a reason to admit before the peer has released them.
func TestWaitForSpentGrantAndRelease(t *testing.T) {
	q := New()
	a, b := lock(1, 5<<30, 5<<30), lock(2, 4<<30, 4<<30)
	if q.Submit(a, 1) != nil || len(q.Admit(machine(), 1)) != 1 || q.Submit(b, 2) != nil {
		t.Fatal("setup")
	}
	m := machine()
	m.Available = 3 << 30
	m.CommitFree = 7 << 30
	m.ProcessFree = 7 << 30
	m.Workers = map[string]Charge{a.ID: {Commit: 5 << 30, Resident: 5 << 30}}
	for _, now := range []int64{3, 60000} {
		if ev := q.Admit(m, now); len(ev) != 0 || q.Rows()[0].Reason != "reservation" {
			t.Fatal(ev, q.Rows())
		}
	}
	if !q.Finish(a.ID, "cancelled", "", 60001) {
		t.Fatal("finish")
	}
	if ev := q.Admit(machine(), 60002); len(ev) != 1 || ev[0].ID != b.ID || ev[0].Action != "start" {
		t.Fatal(ev)
	}
}
func TestDiskLimitIsImmediateUnlessPeerOwnsClaim(t *testing.T) {
	q := New()
	a, b := lock(1, 0, 0), lock(2, 0, 0)
	a.Budget.DiskBytes = 3 << 30
	b.Budget.DiskBytes = 1 << 30
	m := machine()
	available := int64(2 << 30)
	m.Disk = &available
	if q.Submit(a, 1) != nil {
		t.Fatal("setup")
	}
	if got := q.Admit(m, 1); len(got) != 1 || got[0].Action != "refuse" || got[0].Reason != "disk" {
		t.Fatal("known deficit delayed", got)
	}
	if q.Submit(b, 2) != nil || len(q.Admit(m, 3)) != 1 {
		t.Fatal("setup")
	}
	c := lock(3, 0, 0)
	c.Budget.DiskBytes = 2 << 30
	if q.Submit(c, 4) != nil || len(q.Admit(m, 4)) > 0 || len(q.Admit(m, 60004)) > 0 {
		t.Fatal("wait until peer releases")
	}
	if !q.Finish(b.ID, "succeeded", "", 60005) || len(q.Admit(m, 60005)) != 1 {
		t.Fatal("recheck")
	}
}
func TestPreflightReturnsUnusedCapacityBeforeCPUCompletes(t *testing.T) {
	q := New()
	m := machine()
	disk := int64(24 << 30)
	m.Disk = &disk
	a := work(1, "cpu", "normal", 0)
	a.Budget = &Budget{MinBytes: 64 * mib, CPUThreads: 4, DiskBytes: 1, ClaimDisk: true}
	if q.Submit(a, 1) != nil {
		t.Fatal("submit")
	}
	ev := q.Admit(m, 1)
	if len(ev) != 1 || ev[0].Grant.MemoryBytes != 7<<30 || ev[0].Grant.DiskBytes != disk {
		t.Fatal("incomplete grant", ev)
	}
	b := lock(2, 3<<30, 3<<30)
	b.Budget.DiskBytes = 6 << 30
	b.Budget.CPUThreads = 4
	if q.Submit(b, 2) != nil || len(q.Admit(m, 2)) > 0 {
		t.Fatal("double assignment")
	}
	quote := Grant{MemoryBytes: 2 << 30, CPUThreads: 2, DiskBytes: 4 << 30}
	for _, bad := range []Grant{
		{MemoryBytes: 8 << 30, CPUThreads: 2, DiskBytes: 4 << 30},
		{MemoryBytes: 2 << 30, CPUThreads: 5, DiskBytes: 4 << 30},
		{MemoryBytes: 2 << 30, CPUThreads: 1, DiskBytes: 25 << 30},
		{MemoryBytes: 2 << 30, CPUThreads: 1, DiskBytes: 1, VRAMBytes: 1},
		{MemoryBytes: 2 << 30, CPUThreads: 1, DiskBytes: -1}, {},
	} {
		if q.ConfirmCPU(a.ID, bad, 3) {
			t.Fatal("unearned grant", bad)
		}
	}
	if q.ConfirmCPU(b.ID, quote, 4) || !q.ConfirmCPU(a.ID, quote, 4) || q.ConfirmCPU(a.ID, quote, 4) {
		t.Fatal("not single-use")
	}
	if ev[0].Grant.MemoryBytes != 7<<30 || ev[0].Grant.DiskBytes != disk {
		t.Fatal("mutated queued frame")
	}
	if after := q.Admit(m, 4); len(after) != 1 || after[0].ID != b.ID || q.Rows()[1].ReserveBytes != quote.MemoryBytes {
		t.Fatal("surplus held", after)
	}
	if !q.Finish(a.ID, "succeeded", "", 5) || q.ConfirmCPU(a.ID, quote, 6) {
		t.Fatal("stale grant")
	}
	q = New()
	b.Budget.ClaimDisk = true
	if q.Submit(b, 1) == nil {
		t.Fatal("unexpected claim kind")
	}
}
