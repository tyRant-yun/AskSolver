//go:build windows && amd64

package storage

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// These tests exercise the storage handshake with a stub, not policy decoding.
// TestW1 uses the actual pinned CPU reader and independently frozen queries.
func stubPolicy(t *testing.T, s *Store) (*PolicyStore, PolicySpec, []byte, *PolicyVerification) {
	t.Helper()
	b := bytes.Repeat([]byte{42}, PageSize+11)
	d := func(key string) string { return Digest([]byte(key)) }
	facts := PolicyFacts{d("input"), d("producer"), d("manifest"), d("game"), d("frozen"), d("strategy"), 17}
	spec := PolicySpec{"local", "92ec77e8-379e-4c30-9186-afa45ecebb72", 1, Digest(b), int64(len(b)), facts}
	proof := &PolicyVerification{facts, d("reader"), true}
	p, e := s.Policies(proof.ReaderSHA256, func(context.Context, string, string) (PolicyVerification, error) { return *proof, nil })
	must(t, e)
	return p, spec, b, proof
}

func TestPolicyAttemptFence(t *testing.T) {
	s, dir := workspace(t)
	p, spec, b, proof := stubPolicy(t, s)
	ref, e := p.Stage(ctx, spec, bytes.NewReader(b[:23]))
	checkErr(t, e, io.ErrUnexpectedEOF)
	checkErr(t, p.Resume(ctx, ref, 22, bytes.NewReader(b[22:])), ErrConflict)
	next := spec
	next.Attempt++
	_, e = p.Stage(ctx, next, bytes.NewReader(b))
	checkErr(t, e, ErrBusy)
	must(t, p.Discard(ctx, ref))
	if _, e = os.Stat(ref.path(dir, false)); !os.IsNotExist(e) {
		t.Fatal("partial not discarded")
	}
	_, e = p.Stage(ctx, spec, bytes.NewReader(b))
	checkErr(t, e, ErrConflict)
	retry, e := p.Stage(ctx, next, bytes.NewReader(b))
	must(t, e)
	stale := retry
	stale.Attempt = ref.Attempt
	checkErr(t, p.Discard(ctx, stale), ErrUnavailable)
	good := *proof
	for _, mutate := range []func(*PolicyVerification){
		func(v *PolicyVerification) { v.Verified = false },
		func(v *PolicyVerification) { v.ReaderSHA256 = Digest(nil) },
		func(v *PolicyVerification) { v.EngineSHA256 = Digest(nil) },
		func(v *PolicyVerification) { v.InputSHA256 = Digest(nil) },
		func(v *PolicyVerification) { v.PhysicalPolicySHA256 = Digest(nil) },
		func(v *PolicyVerification) { v.ManifestSHA256 = Digest(nil) },
	} {
		*proof = good
		mutate(proof)
		checkErr(t, p.Verify(ctx, retry), ErrUnverified)
		_, e = p.Publish(ctx, retry)
		checkErr(t, e, ErrUnverified)
	}
	*proof = good
	must(t, p.Verify(ctx, retry))
	wrong, e := s.Policies(Digest(nil), p.verify)
	must(t, e)
	_, e = wrong.Publish(ctx, retry)
	checkErr(t, e, ErrUnverified)
	stage := retry.path(dir, false)
	b[13] ^= 1
	must(t, os.WriteFile(stage, b, 0600))
	_, e = p.Publish(ctx, retry)
	checkErr(t, e, ErrCorrupt)
	must(t, p.Discard(ctx, retry))
}

func TestPolicyIndependentBackup(t *testing.T) {
	s, dir := workspace(t)
	p, spec, b, _ := stubPolicy(t, s)
	ref, e := p.Stage(ctx, spec, bytes.NewReader(b))
	must(t, e)
	must(t, p.Verify(ctx, ref))
	original, e := p.Publish(ctx, ref)
	must(t, e)
	other := spec
	other.JobID = "92ec77e8-379e-4c30-9186-afa45ecebb73"
	c, cancel := context.WithCancel(ctx)
	defer cancel()
	r, w := io.Pipe()
	defer r.Close()
	defer w.Close()
	result := make(chan error, 1)
	go func() { _, err := p.Stage(c, other, r); result <- err }()
	_, e = w.Write(b[:128])
	must(t, e)
	checkErr(t, s.Close(), ErrBusy)
	short, stop := context.WithTimeout(ctx, 2*time.Second)
	defer stop()
	before := time.Now()
	list, e := p.Pending(short, "", 10)
	must(t, e)
	if len(list) != 1 || list[0].PolicySpec != other {
		t.Fatal("lost reservation")
	}
	checkErr(t, p.Discard(short, list[0].PolicyRef), ErrBusy)
	must(t, p.WithFile(short, ref, func(_ context.Context, path string, proof PolicyReceipt) error {
		if original != proof {
			return ErrCorrupt
		}
		if f, e := os.OpenFile(path, os.O_WRONLY, 0); e == nil {
			f.Close()
			t.Fatal("shared write")
		}
		return nil
	}))
	backup := filepath.Join(filepath.Dir(dir), "independent")
	must(t, s.Backup(short, backup))
	saved, e := Open(short, backup, "local")
	must(t, e)
	defer saved.Close()
	q, _, _, _ := stubPolicy(t, saved)
	copy, e := q.Find(short, spec)
	must(t, e)
	if copy != original {
		t.Fatal("wrong restored attempt")
	}
	pending, e := q.Pending(short, "", 1)
	must(t, e)
	if len(pending) != 0 {
		t.Fatal("restored an incomplete upload")
	}
	_, e = q.Find(short, other)
	checkErr(t, e, ErrUnavailable)
	t.Log("query and backup while upload blocked", time.Since(before))
	cancel()
	select {
	case err := <-result:
		checkErr(t, err, context.Canceled)
	case <-time.After(2 * time.Second):
		t.Fatal("blocked on input")
	}
	must(t, p.Discard(ctx, list[0].PolicyRef))
	// A handle on the same underlying file must not turn a different object
	// into an authorized published result.
	final := ref.path(dir, true)
	must(t, os.Rename(final, final+".original"))
	must(t, os.WriteFile(final, b, 0600))
	_, e = p.Find(ctx, spec)
	if !errors.Is(e, ErrCorrupt) {
		t.Fatal("file substitution accepted", e)
	}
}
