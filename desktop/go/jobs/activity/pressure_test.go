package activity

import "testing"

func TestHeadroomQuotesExactlyOneAdditionalGrant(t *testing.T) {
	m := machine()
	q := New()
	a := lock(1, 4<<30, 4<<30)
	a.Budget.CPUThreads = 2
	if q.Submit(a, 1) != nil || len(q.Admit(m, 1)) != 1 {
		t.Fatal("grant")
	}
	m.Workers = map[string]Charge{a.ID: {Resident: 1 << 30, Commit: 2 << 30}}
	h := q.Headroom(m)
	if h == nil || h.Bytes != 4<<30 || h.FreeThreads != 4 || h.HeldRAM != 3<<30 || h.HeldCommit != 2<<30 || h.Limiting != "ram" {
		t.Fatalf("quote %+v", h)
	}
	b := lock(2, h.Bytes, -1)
	if q.Submit(b, 2) != nil {
		t.Fatal("submit")
	}
	ev := q.Admit(m, 2)
	if len(ev) != 1 || ev[0].Grant.MemoryBytes != h.Bytes {
		t.Fatal("drift")
	}
	if q.Headroom(Resources{}) != nil {
		t.Fatal("unknown presented as zero")
	}
}

func TestReaderPressure(t *testing.T) {
	q := New()
	m := machine()
	if q.MemoryPressure(m) || q.MemoryPressure(Resources{}) {
		t.Fatal("idle or unknown sample evicted data")
	}
	m.Available = 128 << 20
	if !q.MemoryPressure(m) {
		t.Fatal("pressure after caller left")
	}
	m = machine()
	free := int64(400 << 20)
	m.JobFree = &free
	a := lock(1, 512<<20, 512<<20)
	if q.Submit(a, 1) != nil || len(q.Admit(m, 1)) != 0 || !q.MemoryPressure(m) {
		t.Fatal("job constraint missed", q.Rows())
	}
	m.JobFree = nil
	if len(q.Admit(m, 500)) != 1 || q.MemoryPressure(m) {
		t.Fatal("pressure did not lift", q.Rows())
	}
	b := lock(2, 7<<30, 7<<30)
	if q.Submit(b, 600) != nil || len(q.Admit(m, 600)) != 0 || q.MemoryPressure(m) {
		t.Fatal("a held grant should not evict unrelated caches", q.Rows())
	}
}
