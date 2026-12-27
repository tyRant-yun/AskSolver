package activity

import (
	"fmt"
	"testing"
)

func work(i int, kind, priority string, reserve int64) Request {
	return Request{ID: fmt.Sprintf("%032x", i), Kind: kind, Priority: priority, ReserveBytes: reserve, Interruptible: true}
}

const mib = 1 << 20

var ample = Memory{Available: 8 << 30, CommitFree: 12 << 30, ProcessFree: 8 << 30, Known: true}

func TestReadingNeverChangesOutcomeTime(t *testing.T) {
	q := New()
	a := work(8, "verify", "background", 64*mib)
	if err := q.Submit(a, 1000); err != nil {
		t.Fatal(err)
	}
	if len(q.Dispatch(ample, 1030)) != 1 || !q.Finish(a.ID, "failed", "ARCHIVE_CHANGED", 1830) {
		t.Fatal("missing outcome")
	}
	if events, ok := q.Control(a.ID, "read", 9999); !ok || len(events) != 0 {
		t.Fatal("no acknowledgement")
	}
	r := q.Rows()[0]
	if !r.Read || r.UpdatedAt != 1830 || r.Reason != "ARCHIVE_CHANGED" {
		t.Fatal("read receipt changed failure", r)
	}
}

func TestPressureIsNotAnAlgorithmLimit(t *testing.T) {
	for _, tc := range []struct {
		mem    Memory
		reason string
	}{
		{Memory{Known: true, Available: 800 * mib, CommitFree: 6 << 30, ProcessFree: 6 << 30}, "ram"},
		{Memory{Known: true, Available: 12 << 30, CommitFree: 1050 * mib, ProcessFree: 1050 * mib}, "commit"},
		{Memory{Known: true, Available: 12 << 30, CommitFree: 9 << 30, ProcessFree: 1024 * mib}, "process-commit"},
		{Memory{}, "sample"},
	} {
		q := New()
		a := work(1, "verify", "background", 64*mib)
		if err := q.Submit(a, 1000); err != nil {
			t.Fatal(err)
		}
		if got := q.Dispatch(tc.mem, 1001); len(got) != 0 || q.Rows()[0].Reason != tc.reason {
			t.Fatalf("expected %s: %#v", tc.reason, q.Rows())
		}
		// A zero-reservation cache hit must not wait for a blocked verifier.
		b := work(2, "policy", "interactive", 0)
		if err := q.Submit(b, 1002); err != nil {
			t.Fatal(err)
		}
		if got := q.Dispatch(tc.mem, 1002); len(got) != 1 || got[0].ID != b.ID || got[0].Action != "start" {
			t.Fatal(got)
		}
		if got := q.Dispatch(ample, 1003); len(got) != 1 || got[0].ID != a.ID {
			t.Fatal(got)
		}
		if !q.Finish(b.ID, "failed", "VALUE_LIMIT_GROUP_CELLS", 1004) {
			t.Fatal("lost finish")
		}
		if q.Rows()[0].Reason != "VALUE_LIMIT_GROUP_CELLS" {
			t.Fatal("reason conflated")
		}
	}
}

func TestQueueHoldsReservationUntilReaped(t *testing.T) {
	q := New()
	low := work(1, "values", "background", 64*mib)
	high := work(2, "equity", "interactive", 64*mib)
	for _, r := range []Request{low, high} {
		if err := q.Submit(r, 10); err != nil {
			t.Fatal(err)
		}
	}
	mem := Memory{Known: true, Available: 12 << 30, CommitFree: 1100 * mib, ProcessFree: 1100 * mib}
	starts := q.Dispatch(mem, 10)
	if len(starts) != 1 || starts[0].ID != high.ID {
		t.Fatal(starts)
	}
	if events, ok := q.Control(high.ID, "cancel", 11); !ok || len(events) != 1 || events[0].Action != "abort" {
		t.Fatal(events)
	}
	if starts := q.Dispatch(mem, 12); len(starts) != 0 {
		t.Fatal("released before worker returned")
	}
	if !q.Finish(high.ID, "cancelled", "", 13) || q.Finish(high.ID, "succeeded", "", 14) {
		t.Fatal("late completion")
	}
	if got := q.Dispatch(mem, 15); len(got) != 1 || got[0].ID != low.ID {
		t.Fatal(got)
	}
}

func TestDependencyHoldAndShutdown(t *testing.T) {
	q := New()
	a := work(1, "cpu", "normal", 0)
	a.Interruptible = false
	b := work(2, "verify", "interactive", 0)
	b.After = a.ID
	c := work(3, "practice", "interactive", 0)
	if q.Submit(b, 99) == nil {
		t.Fatal("unknown dependency")
	}
	for _, r := range []Request{a, b, c} {
		if err := q.Submit(r, 100); err != nil {
			t.Fatal(err)
		}
	}
	if _, ok := q.Control(c.ID, "pause", 101); !ok {
		t.Fatal("hold refused")
	}
	if events := q.Dispatch(ample, 102); len(events) != 1 || events[0].ID != a.ID {
		t.Fatal(events)
	}
	if _, ok := q.Control(a.ID, "cancel", 103); ok {
		t.Fatal("protected task interrupted")
	}
	if !q.Finish(a.ID, "failed", "private/path/secret", 104) {
		t.Fatal()
	}
	if ev := q.Dispatch(ample, 105); len(ev) != 1 || ev[0].ID != b.ID || ev[0].Action != "refuse" || ev[0].Reason != "dependency" {
		t.Fatal(ev)
	}
	if _, ok := q.Control(c.ID, "resume", 106); !ok {
		t.Fatal("resume refused")
	}
	q.Dispatch(ample, 107)
	q.Interrupt(108)
	rows := q.Rows()
	if rows[0].Status != "interrupted" || rows[1].Status != "failed" || rows[2].Reason != "worker" {
		t.Fatal(rows)
	}
	if !q.Restore(rows, 200) {
		t.Fatal("valid durable receipts rejected")
	}
	rows[0].Kind = "untrusted"
	if q.Restore(rows, 200) {
		t.Fatal("untrusted task accepted")
	}
}

func TestAdmissionIsBoundedAndRejectsStaleIDs(t *testing.T) {
	q := New()
	for i := 0; i < 32; i++ {
		if err := q.Submit(work(i, "policy", "normal", 1), 1); err != nil {
			t.Fatal(err)
		}
	}
	if q.Submit(work(35, "policy", "normal", 0), 2) == nil {
		t.Fatal("overflow")
	}
	if got := q.Dispatch(Memory{}, 9000); len(got) != 32 || got[0].Reason != "sample" {
		t.Fatal(got)
	}
	if q.Submit(work(5, "verify", "normal", 1), 9001) == nil {
		t.Fatal("replayed identity")
	}
	if q.Submit(work(35, "private", "normal", 1), 9002) == nil {
		t.Fatal("unknown task")
	}
}
