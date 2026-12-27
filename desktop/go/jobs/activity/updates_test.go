package activity

import (
	"strings"
	"testing"
)

func TestRemainingDownloadDisk(t *testing.T) {
	q := New()
	free := int64(900)
	room := Resources{Threads: 4, Memory: Memory{Known: true, Available: 8 << 30, CommitFree: 8 << 30, ProcessFree: 8 << 30}, Disk: &free}
	req := Request{ID: strings.Repeat("b", 32), Kind: "update", Priority: "background", Budget: &Budget{DiskBytes: 700}}
	if err := q.Submit(req, 1); err != nil {
		t.Fatal(err)
	}
	if len(q.Admit(room, 1)) != 1 {
		t.Fatal("update not admitted")
	}
	a := Request{ID: strings.Repeat("a", 32), Kind: "cpu", Priority: "normal", Budget: &Budget{DiskBytes: 200}}
	if err := q.Submit(a, 2); err != nil {
		t.Fatal(err)
	}
	free -= 500
	if len(q.Admit(room, 2)) != 0 {
		t.Fatal("oversubscribed disk")
	}
	q.UpdateRemaining(req.ID, 200)
	if len(q.Admit(room, 3)) != 1 {
		t.Fatal("wrote 500 but still holding 700")
	}
	q.UpdateRemaining(a.ID, 0)
	q.UpdateRemaining(req.ID, 700)
	if c, _, _ := q.account(room); c.disk != 900 {
		t.Fatal("incorrect credit after Range restart", c.disk)
	}
}
