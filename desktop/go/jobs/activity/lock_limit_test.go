package activity

import (
	"encoding/json"
	"testing"
)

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
