//go:build windows && amd64

package delta

import (
	"archive/zip"
	"bytes"
	"compress/flate"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"math/rand/v2"
	"os"
	"path/filepath"
	"testing"

	"asksolver.local/launcher/internal/trust"
)

func must(t *testing.T, e error) {
	t.Helper()
	if e != nil {
		t.Fatal(e)
	}
}

func fixture(t *testing.T, dir, name string, stable, changed []byte, level int) *os.File {
	f, err := os.CreateTemp(dir, "bundle-*.zip")
	must(t, err)
	t.Cleanup(func() { f.Close() })
	z := zip.NewWriter(f)
	z.RegisterCompressor(zip.Deflate, func(w io.Writer) (io.WriteCloser, error) { return flate.NewWriter(w, level) })
	for _, part := range []struct {
		name string
		raw  []byte
	}{{"window/", nil}, {"window/libcef.dll", stable}, {"app.js", changed}, {name, []byte(name)}} {
		w, e := z.Create(part.name)
		must(t, e)
		if part.raw != nil {
			_, err = w.Write(part.raw)
			must(t, err)
		}
	}
	must(t, z.Close())
	return f
}

func TestExactFileReuse(t *testing.T) {
	d := t.TempDir()
	ctx := t.Context()
	raw := make([]byte, 1<<20+295)
	rng := rand.New(rand.NewPCG(34, 13))
	for i := range raw {
		raw[i] = byte(rng.Uint64())
	}
	before := fixture(t, d, "removed", raw, []byte("old"), flate.BestSpeed)
	after := fixture(t, d, "added", raw, []byte("new"), flate.BestSpeed)
	target, err := os.ReadFile(after.Name())
	must(t, err)
	want := trust.Ticket{ZIPHash: fmt.Sprintf("%x", sha256.Sum256(target)), ZIPSize: int64(len(target))}
	var patch bytes.Buffer
	stats, err := Build(ctx, before, after, &patch)
	must(t, err)
	if stats.Bytes != int64(patch.Len()) || stats.ReusedFiles != 1 || stats.Expanded != int64(len(raw))+8 || !Useful(stats.Bytes, want.ZIPSize) {
		t.Fatal(stats)
	}
	path := filepath.Join(d, "window", "libcef.dll")
	must(t, os.Mkdir(filepath.Dir(path), 0700))
	must(t, os.WriteFile(path, raw, 0600))
	var dst bytes.Buffer
	must(t, Apply(ctx, d, bytes.NewReader(patch.Bytes()), &dst, want))
	if !bytes.Equal(target, dst.Bytes()) {
		t.Fatal("ZIP not identical")
	}
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if Apply(cancelled, d, bytes.NewReader(patch.Bytes()), io.Discard, want) == nil {
		t.Fatal("cancelled")
	}
	for _, bad := range [][]byte{nil, patch.Bytes()[:len(magic)], patch.Bytes()[:patch.Len()-1], append(bytes.Clone(patch.Bytes()), 1), bytes.Replace(patch.Bytes(), []byte("window/libcef.dll"), []byte("../out/unsafe.dll"), -1)} {
		if Apply(ctx, d, bytes.NewReader(bad), io.Discard, want) == nil {
			t.Fatal("malformed patch")
		}
	}
	for _, bad := range []trust.Ticket{{ZIPHash: want.ZIPHash, ZIPSize: want.ZIPSize - 1}, {ZIPSize: want.ZIPSize + 1, ZIPHash: want.ZIPHash}, {ZIPSize: want.ZIPSize, ZIPHash: ""}} {
		if Apply(ctx, d, bytes.NewReader(patch.Bytes()), io.Discard, bad) == nil {
			t.Fatal("bad output accepted")
		}
	}
	linked := filepath.Join(d, "unrelated")
	must(t, os.Link(path, linked))
	if Apply(ctx, d, bytes.NewReader(patch.Bytes()), io.Discard, want) == nil {
		t.Fatal("shared file")
	}
	must(t, os.Remove(linked))
	raw[17] ^= 1
	must(t, os.WriteFile(path, raw, 0600))
	if Apply(ctx, d, bytes.NewReader(patch.Bytes()), io.Discard, want) == nil {
		t.Fatal("changed local file accepted")
	}
	other := fixture(t, d, "other", raw, []byte("new"), flate.BestSpeed)
	stats, err = Build(ctx, before, other, io.Discard)
	must(t, err)
	if Useful(stats.Bytes, want.ZIPSize) || stats.ReusedFiles != 0 {
		t.Fatal("no-gain patch")
	}
}
