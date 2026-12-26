//go:build windows && amd64

package storage

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func fixture() (Manifest, []byte) {
	m := Manifest{InputSHA256: Digest(sample), EngineSHA256: Digest([]byte("synthetic CPU"))}
	raw := append(m.SyntheticHeader(), bytes.Repeat([]byte("policy!"), 80000)...)
	m.ArchiveBytes = int64(len(raw))
	m.SHA256 = Digest(raw)
	return m, raw
}
func TestPublication(t *testing.T) {
	s, path := workspace(t)
	m, data := fixture()
	_, e := s.Commit(ctx, "local", "r", 0, Digest(sample), sample)
	must(t, e)
	ticket, e := s.Stage(ctx, m, bytes.NewReader(data))
	must(t, e)
	_, e = s.ReadPage(ctx, ticket, m, 0)
	checkErr(t, e, ErrUnavailable)
	changed := m
	changed.EngineSHA256 = Digest([]byte("other engine"))
	checkErr(t, s.Publish(ctx, ticket, changed), ErrConflict)
	must(t, s.Publish(ctx, ticket, m))
	_, e = s.ReadPage(ctx, ticket, changed, 0)
	checkErr(t, e, ErrUnavailable)
	_, e = s.ReadPage(ctx, ticket, m, m.pageCount())
	checkErr(t, e, ErrInvalid)
	checkErr(t, s.Discard(ctx, ticket), ErrConflict)
	dest := filepath.Join(filepath.Dir(path), "backup")
	must(t, s.Backup(ctx, dest))
	must(t, s.Close())
	for _, p := range []string{path, dest} {
		a, e := Open(ctx, p, "local")
		must(t, e)
		snap, e := a.ReadSnapshot(ctx, "local")
		must(t, e)
		if snap.Revision != 1 || !bytes.Equal(snap.Line, sample) {
			t.Fatal("snapshot changed")
		}
		for i := int64(0); i < m.pageCount(); i++ {
			page, e := a.ReadPage(ctx, ticket, m, i)
			must(t, e)
			if !bytes.Equal(page, data[i*PageSize:min(int64(len(data)), (i+1)*PageSize)]) {
				t.Fatal(i)
			}
		}
		replay, e := a.Commit(ctx, "local", "r", 0, Digest(sample), sample)
		must(t, e)
		if replay.Revision != 1 {
			t.Fatal("lost receipt")
		}
		must(t, a.Close())
	}
}

func TestCorrupt(t *testing.T) {
	s, path := workspace(t)
	m, data := fixture()
	for _, input := range [][]byte{data[:len(data)-1], append(bytes.Clone(data), 1), append([]byte("oops"), data[4:]...)} {
		ticket, e := s.Stage(ctx, m, bytes.NewReader(input))
		if e == nil {
			t.Fatal("invalid stream accepted")
		}
		checkErr(t, s.Publish(ctx, ticket, m), ErrUnavailable)
		must(t, s.Discard(ctx, ticket))
	}
	other := m
	other.InputSHA256 = Digest(nil)
	ticket, e := s.Stage(ctx, other, bytes.NewReader(data))
	checkErr(t, e, ErrCorrupt)
	must(t, s.Discard(ctx, ticket))
	ticket, e = s.Stage(ctx, m, bytes.NewReader(data))
	must(t, e)
	final := s.path(m.SHA256, false)
	must(t, os.WriteFile(final, []byte("foreign"), 0600))
	if s.Publish(ctx, ticket, m) == nil {
		t.Fatal("collision accepted")
	}
	got, e := os.ReadFile(final)
	must(t, e)
	if string(got) != "foreign" {
		t.Fatal("overwritten")
	}
	must(t, os.Remove(final))
	must(t, s.Publish(ctx, ticket, m))
	must(t, s.Close())
	damaged := bytes.Clone(data)
	damaged[PageSize+77] ^= 1
	must(t, os.WriteFile(final, damaged, 0600))
	a, e := Open(ctx, path, "local")
	must(t, e)
	defer a.Close()
	_, e = a.ReadPage(ctx, ticket, m, 0)
	must(t, e)
	_, e = a.ReadPage(ctx, ticket, m, 1)
	checkErr(t, e, ErrCorrupt)
	dest := filepath.Join(filepath.Dir(path), "incomplete-backup")
	checkErr(t, a.Backup(ctx, dest), ErrCorrupt)
	_, e = Open(ctx, dest, "local")
	checkErr(t, e, ErrWorkspace)
	must(t, os.Remove(final))
	if _, e = a.ReadPage(ctx, ticket, m, 0); !os.IsNotExist(e) {
		t.Fatal("missing archive returned", e)
	}
}

// Stop actual subprocesses without Close/defer. The final path is never
// sufficient for a read, even when a crash occurred just after the move.
func TestCrash(t *testing.T) {
	if path := os.Getenv("AS_STORAGE_CRASH_ROOT"); path != "" {
		s, e := Create(ctx, path, "local")
		must(t, e)
		_, e = s.Commit(ctx, "local", "r", 0, Digest(sample), sample)
		must(t, e)
		m, data := fixture()
		phase := os.Getenv("AS_STORAGE_CRASH_PHASE")
		if phase == "writing" {
			_, _ = s.Stage(ctx, m, io.MultiReader(bytes.NewReader(data[:PageSize]), crashReader{}))
			t.Fatal("expected abrupt exit")
		}
		ticket, e := s.Stage(ctx, m, bytes.NewReader(data))
		must(t, e)
		switch phase {
		case "moved":
			must(t, moveNew(s.path(ticket, true), s.path(m.SHA256, false)))
		case "published":
			must(t, s.Publish(ctx, ticket, m))
		case "ready":
		default:
			t.Fatal(phase)
		}
		os.Exit(29)
	}
	for _, phase := range []string{"writing", "ready", "moved", "published"} {
		t.Run(phase, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "crash")
			command := exec.Command(os.Args[0], "-test.run=^TestCrash$")
			command.Env = append(os.Environ(), "AS_STORAGE_CRASH_ROOT="+path, "AS_STORAGE_CRASH_PHASE="+phase)
			out, e := command.CombinedOutput()
			var exit *exec.ExitError
			if !errors.As(e, &exit) || exit.ExitCode() != 29 {
				t.Fatalf("%v %s", e, out)
			}
			s, e := Open(ctx, path, "local")
			must(t, e)
			defer s.Close()
			replay, e := s.Commit(ctx, "local", "r", 0, Digest(sample), sample)
			must(t, e)
			if replay.Revision != 1 {
				t.Fatal("replay")
			}
			list, e := s.Pending(ctx, "", 4)
			must(t, e)
			m, data := fixture()
			var ticket string
			if phase == "published" {
				if len(list) != 0 {
					t.Fatal("not finalized")
				}
				ticket, e = s.FindPublished(ctx, m)
				must(t, e)
			} else {
				if len(list) != 1 || list[0].Manifest != m {
					t.Fatal("untracked file")
				}
				ticket = list[0].Ticket
				_, e = s.ReadPage(ctx, ticket, m, 0)
				checkErr(t, e, ErrUnavailable)
				if phase == "writing" {
					must(t, s.Discard(ctx, ticket))
					if _, e = os.Stat(s.path(ticket, true)); !os.IsNotExist(e) {
						t.Fatal("not removed")
					}
					ticket, e = s.Stage(ctx, m, bytes.NewReader(data))
					must(t, e)
				}
			}
			must(t, s.Publish(ctx, ticket, m))
			page, e := s.ReadPage(ctx, ticket, m, 0)
			must(t, e)
			if !bytes.Equal(page, data[:PageSize]) {
				t.Fatal("wrong page")
			}
		})
	}
}

type crashReader struct{}

func (crashReader) Read([]byte) (int, error) { os.Exit(29); return 0, io.EOF }

func TestCancelAndConcurrentCommit(t *testing.T) {
	s, _ := workspace(t)
	m, data := fixture()
	c, cancel := context.WithCancel(ctx)
	defer cancel()
	r, w := io.Pipe()
	defer r.Close()
	defer w.Close()
	result := make(chan error, 1)
	go func() { _, e := s.Stage(c, m, r); result <- e }()
	_, e := w.Write(data[:256])
	must(t, e)
	short, done := context.WithTimeout(ctx, time.Second)
	defer done()
	_, e = s.Commit(short, "local", "r", 0, Digest(sample), sample)
	must(t, e)
	checkErr(t, s.Close(), ErrBusy)
	cancel()
	select {
	case e := <-result:
		checkErr(t, e, context.Canceled)
	case <-time.After(2 * time.Second):
		t.Fatal("blocked read")
	}
	list, e := s.Pending(ctx, "", 2)
	must(t, e)
	if len(list) != 1 {
		t.Fatal("lost reservation")
	}
	must(t, s.Discard(ctx, list[0].Ticket))
}

func TestPrivateFiles(t *testing.T) {
	s, path := workspace(t)
	m, raw := fixture()
	ticket, e := s.Stage(ctx, m, bytes.NewReader(raw))
	must(t, e)
	foreign := filepath.Join(filepath.Dir(path), "foreign")
	must(t, os.WriteFile(foreign, raw, 0600))
	stage := s.path(ticket, true)
	must(t, os.Rename(stage, stage+".original"))
	must(t, os.Link(foreign, stage))
	checkErr(t, s.Discard(ctx, ticket), ErrCorrupt)
	checkErr(t, s.Publish(ctx, ticket, m), ErrCorrupt)
	if _, e = os.Stat(stage); e != nil {
		t.Fatal("removed foreign link")
	}
	must(t, os.Remove(stage))
	must(t, os.Rename(stage+".original", stage))
	must(t, s.Discard(ctx, ticket))
	must(t, s.Close())
	must(t, os.Link(filepath.Join(path, catalog), filepath.Join(filepath.Dir(path), "catalog-link")))
	_, e = Open(ctx, path, "local")
	checkErr(t, e, ErrWorkspace)
}
