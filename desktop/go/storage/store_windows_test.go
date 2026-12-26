//go:build windows && amd64

package storage

import (
	"bytes"
	"context"
	_ "embed"
	"errors"
	"path/filepath"
	"reflect"
	"testing"
)

//go:embed testdata/hu.json
var sample []byte
var ctx = context.Background()

func workspace(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "测试工作区")
	s, e := Create(ctx, path, "local")
	must(t, e)
	t.Cleanup(func() { must(t, s.Close()) })
	return s, path
}
func must(t *testing.T, e error) {
	t.Helper()
	if e != nil {
		t.Fatal(e)
	}
}
func checkErr(t *testing.T, e, want error) {
	t.Helper()
	if !errors.Is(e, want) {
		t.Fatalf("got %v, want %v", e, want)
	}
}
func TestCommit(t *testing.T) {
	s, path := workspace(t)
	_, e := Open(ctx, path, "local")
	checkErr(t, e, ErrBusy)
	before, e := s.ReadSnapshot(ctx, "local")
	must(t, e)
	if before.Revision != 0 || before.Line != nil {
		t.Fatal("nonempty")
	}
	_, e = s.Commit(ctx, "other", "r", 0, Digest(sample), sample)
	checkErr(t, e, ErrWorkspace)
	r, e := s.Commit(ctx, "local", "r", 0, Digest(sample), sample)
	must(t, e)
	if r.Revision != 1 {
		t.Fatal("revision")
	}
	next := bytes.ReplaceAll(sample, []byte("3712.5"), []byte("2312.125"))
	_, e = s.Commit(ctx, "local", "r", 0, Digest(next), next)
	checkErr(t, e, ErrReplay)
	_, e = s.Commit(ctx, "local", "r", 0, Digest(sample), next)
	checkErr(t, e, ErrInvalid)
	_, e = s.Commit(ctx, "local", "x", 0, Digest(next), next)
	checkErr(t, e, ErrConflict)
	_, e = s.Commit(ctx, "local", "x", 1, Digest(next), next)
	must(t, e)
	must(t, s.Close())
	_, e = Open(ctx, path, "other")
	checkErr(t, e, ErrWorkspace)
	s, e = Open(ctx, path, "local")
	must(t, e)
	defer s.Close()
	replay, e := s.Commit(ctx, "local", "r", 0, Digest(sample), sample)
	must(t, e)
	if !reflect.DeepEqual(replay, r) {
		t.Fatal("receipt mismatch")
	}
	snap, e := s.ReadSnapshot(ctx, "local")
	must(t, e)
	if !bytes.Equal(snap.Line, next) || snap.Revision != 2 {
		t.Fatal("lost write")
	}
	for _, table := range []string{"outbox", "receipts"} {
		n, e := s.db.one("SELECT count(*) FROM " + table)
		must(t, e)
		if n != "2" {
			t.Fatal(table)
		}
	}
}
func TestLine(t *testing.T) {
	for _, pair := range [][2]string{{"3712.5", "3712.501"}, {"1750", "1751"}, {"3100", "6288"}, {"AsAh", "AhAs"}, {"AsQs", "AsAs"}, {"KsKh", "KhKs"}, {`"slot":"call"`, `"slot":"call","slot":"three"`}} {
		if validLine(bytes.ReplaceAll(sample, []byte(pair[0]), []byte(pair[1]))) {
			t.Fatal(pair)
		}
	}
}
func TestAtomicity(t *testing.T) {
	s, path := workspace(t)
	other, e := openDB(filepath.Join(path, catalog), false)
	must(t, e)
	defer other.close()
	must(t, other.exec("BEGIN IMMEDIATE"))
	_, e = s.Commit(ctx, "local", "r", 0, Digest(sample), sample)
	checkErr(t, e, ErrBusy)
	must(t, other.exec("ROLLBACK"))
	// Force real SQLITE_FULL on a late insert after writing the line and receipt.
	must(t, s.db.exec("CREATE TABLE pressure(x BLOB)"))
	must(t, s.db.exec("CREATE TRIGGER fill AFTER INSERT ON outbox BEGIN INSERT INTO pressure VALUES(zeroblob(1048576)); END"))
	pages, e := s.db.one("PRAGMA page_count")
	must(t, e)
	must(t, s.db.exec("PRAGMA max_page_count="+pages))
	_, e = s.Commit(ctx, "local", "r", 0, Digest(sample), sample)
	checkErr(t, e, ErrFull)
	snap, e := s.ReadSnapshot(ctx, "local")
	must(t, e)
	if snap.Revision != 0 || snap.Line != nil {
		t.Fatal("partial update")
	}
	must(t, s.db.exec("DROP TRIGGER fill"))
	_, e = s.Commit(ctx, "local", "r", 0, Digest(sample), sample)
	must(t, e)
	n, e := s.db.one("SELECT count(*) FROM outbox")
	must(t, e)
	if n != "1" {
		t.Fatal("lost event")
	}
}

func TestInterleave(t *testing.T) {
	s, _ := workspace(t)
	start := make(chan struct{})
	result := make(chan error, 2)
	for _, id := range []string{"first", "second"} {
		go func() {
			<-start
			_, e := s.Commit(ctx, "local", id, 0, Digest(sample), sample)
			result <- e
		}()
	}
	close(start)
	a, b := <-result, <-result
	if a != nil {
		a, b = b, a
	}
	must(t, a)
	checkErr(t, b, ErrConflict)
	c, cancel := context.WithCancel(ctx)
	e := s.write(c, func(db *database) error {
		if e := db.exec("UPDATE meta SET revision=99"); e != nil {
			return e
		}
		cancel()
		return nil
	})
	checkErr(t, e, context.Canceled)
	snap, e := s.ReadSnapshot(ctx, "local")
	must(t, e)
	if snap.Revision != 1 || !bytes.Equal(snap.Line, sample) {
		t.Fatal("invalid snapshot")
	}
	must(t, s.db.exec("UPDATE current_line SET body='{}'"))
	_, e = s.ReadSnapshot(ctx, "local")
	checkErr(t, e, ErrCorrupt)
}
