package activity

import "testing"

func TestDiskSampleAndStudyReasonPersist(t *testing.T) {
	m := machine()
	m.Disk = nil
	q := New()
	a := lock(1, 340*mib, 340*mib)
	a.Budget.DiskBytes = 2 * mib
	if q.Submit(a, 1) != nil || len(q.Admit(m, 1)) != 0 {
		t.Fatal("admitted before sampling")
	}
	events := q.Admit(m, 10000)
	if len(events) != 1 || events[0].Reason != "STORAGE_SAMPLE_FAILED" || events[0].Limit != nil || q.Rows()[0].Limit != nil {
		t.Fatalf("wrong storage cause %+v", events)
	}
	for i, code := range []string{"LOCK_INVALID", "LOCK_UNAVAILABLE", "STALE_PREVIEW", "REFERENCE_REQUIRED"} {
		b := lock(i+2, 340*mib, 340*mib)
		if q.Submit(b, 10001) != nil || len(q.Admit(machine(), 10001)) != 1 || !q.Finish(b.ID, "failed", code, 10003) {
			t.Fatal("ack")
		}
		again := New()
		if !again.Restore(q.Rows(), 10004) || again.Rows()[0].Reason != code {
			t.Fatal("lost cause", code)
		}
	}
	if SafeReason("LOCK_INVALID secret") != "worker" {
		t.Fatal("unfiltered reason")
	}
}
