package activity

import (
	"encoding/json"
	"testing"
)

func TestUnavailableDiskHasNoInventedCapacity(t *testing.T) {
	m := machine()
	m.Disk = nil
	q := New()
	a := lock(1, 340*mib, 340*mib)
	a.Budget.DiskBytes = 2 * mib
	if q.Submit(a, 1) != nil || len(q.Admit(m, 1)) != 0 {
		t.Fatal("admitted before sampling")
	}
	e := q.Admit(m, 10000)
	if len(e) != 1 || e[0].Reason != "STORAGE_SAMPLE_FAILED" || e[0].Limit != nil || q.Rows()[0].Limit != nil {
		t.Fatalf("wrong storage cause %+v", e)
	}
	m = machine()
	b := lock(2, 340*mib, 340*mib)
	detail := &LockLimit{Stage: "disk-sample", Unit: "unknown"}
	if q.Submit(b, 10001) != nil || len(q.Admit(m, 10001)) != 1 || !q.FinishDetail(b.ID, "failed", "LOCK_LIMIT", detail, 10003) {
		t.Fatal("ack")
	}
	saved := q.Rows()
	if saved[0].LimitDetail == nil || saved[0].LimitDetail.Stage != "disk-sample" || saved[0].LimitDetail.Required != nil || !New().Restore(saved, 10004) {
		t.Fatal("lost disk cause on restart")
	}
}

func TestLockFailureIsNotPhysicalMemory(t *testing.T) {
	q := New()
	a := lock(1, 627169728, 627169728)
	if q.Submit(a, 1) != nil || len(q.Admit(machine(), 2)) != 1 {
		t.Fatal("grant")
	}
	work, limit := int64(487688640), int64(250000000)
	detail := &LockLimit{Stage: "paired-work", Unit: "work", Required: &work, Limit: &limit}
	if !q.FinishDetail(a.ID, "failed", "LOCK_LIMIT", detail, 3) {
		t.Fatal("finish")
	}
	work = 0
	check := func(rows []Row) {
		r := rows[0]
		if r.Status != "failed" || r.Reason != "LOCK_LIMIT" || r.Limit != nil || r.LimitDetail == nil || r.LimitDetail.Stage != "paired-work" || *r.LimitDetail.Required != 487688640 || *r.LimitDetail.Limit != 250000000 {
			t.Fatalf("%+v", r)
		}
		*r.LimitDetail.Required = 9
	}
	check(q.Rows())
	buf, err := json.Marshal(q.Rows())
	if err != nil {
		t.Fatal(err)
	}
	var saved []Row
	if json.Unmarshal(buf, &saved) != nil || !q.Restore(saved, 4) {
		t.Fatal("restore")
	}
	check(q.Rows())
	saved[0].LimitDetail.Unit = "bytes"
	if New().Restore(saved, 4) {
		t.Fatal("work reported as bytes")
	}
	for _, wrong := range []*LockLimit{
		{Stage: "paired-work", Unit: "bytes", Required: &work, Limit: &limit},
		{Stage: "unknown-device-name", Unit: "work", Required: &work, Limit: &limit},
		{Stage: "reader-index", Unit: "bytes", Required: &work, Limit: &limit},
		{Stage: "allocation", Unit: "unknown", Required: &work}, nil,
	} {
		if wrong.valid() {
			t.Fatalf("accepted %+v", wrong)
		}
	}
	if !(&LockLimit{Stage: "host-sample", Unit: "unknown"}).valid() {
		t.Fatal("unknown is not zero")
	}
}
