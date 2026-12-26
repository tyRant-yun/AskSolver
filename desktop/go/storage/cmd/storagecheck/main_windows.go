//go:build windows && amd64

// storagecheck uses an isolated synthetic workspace. It has no production
// path option, web server, external dependency or solver integration.
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"

	"asksolver.local/storage"
)

const line = `{"format":"riverline-hu-line/1","data":{"reference":"合成 HU","slot":"call","sizes":{"stack":"100","open":"2.5","three":"10","four":"24"},"anchors":{},"ranges":{"open":{"AsAh":6250},"call":{"KsKh":3712.5},"three":{},"defend":{},"four":{},"last":{}}}}`

type pattern struct{ header []byte }

func (src pattern) ReadAt(dst []byte, offset int64) (int, error) {
	for i := range dst {
		n := offset + int64(i)
		dst[i] = byte((n/4096)*13 + n%251)
	}
	if offset < int64(len(src.header)) {
		copy(dst, src.header[offset:])
	}
	return len(dst), nil
}

type usage struct {
	WorkingSet uint64 `json:"workingSetBytes"`
	Peak       uint64 `json:"peakWorkingSetBytes"`
	ReadBytes  uint64 `json:"processReadBytes"`
}

func measure() (usage, error) {
	dll := syscall.NewLazyDLL("kernel32.dll")
	handle, err := syscall.GetCurrentProcess()
	if err != nil {
		return usage{}, err
	}
	// PROCESS_MEMORY_COUNTERS and IO_COUNTERS, Windows amd64.
	var stats struct {
		Size, Faults  uint32
		Peak, Working uint64
		Quotas        [6]uint64
	}
	stats.Size = uint32(unsafe.Sizeof(stats))
	var counters [6]uint64
	ok, _, e := dll.NewProc("K32GetProcessMemoryInfo").Call(uintptr(handle), uintptr(unsafe.Pointer(&stats)), uintptr(stats.Size))
	if ok == 0 {
		return usage{}, e
	}
	ok, _, e = dll.NewProc("GetProcessIoCounters").Call(uintptr(handle), uintptr(unsafe.Pointer(&counters[0])))
	if ok == 0 {
		return usage{}, e
	}
	return usage{stats.Working, stats.Peak, counters[3]}, nil
}
func reopen(ctx context.Context) error {
	var m storage.Manifest
	if err := json.NewDecoder(io.LimitReader(os.Stdin, 1024)).Decode(&m); err != nil {
		return err
	}
	if m.InputSHA256 != storage.Digest([]byte(line)) {
		return storage.ErrInvalid
	}
	before, err := measure()
	if err != nil {
		return err
	}
	start := time.Now()
	s, err := storage.Open(ctx, ".", "smoke")
	if err != nil {
		return err
	}
	defer s.Close()
	snap, err := s.ReadSnapshot(ctx, "smoke")
	if err != nil {
		return err
	}
	if snap.Revision != 1 || string(snap.Line) != line {
		return storage.ErrCorrupt
	}
	ticket, err := s.FindPublished(ctx, m)
	if err != nil {
		return err
	}
	opened := time.Since(start)
	afterOpen, err := measure()
	if err != nil {
		return err
	}
	start = time.Now()
	index := m.ArchiveBytes/storage.PageSize - 1
	page, err := s.ReadPage(ctx, ticket, m, index)
	if err != nil {
		return err
	}
	elapsed := time.Since(start)
	afterRead, err := measure()
	if err != nil {
		return err
	}
	expected := make([]byte, storage.PageSize)
	pattern{m.SyntheticHeader()}.ReadAt(expected, index*storage.PageSize)
	if !bytes.Equal(page, expected) {
		return storage.ErrCorrupt
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]any{
		"before": before, "afterOpen": afterOpen, "afterPage": afterRead,
		"reopenAndLookupUs": opened.Microseconds(), "firstPageUs": elapsed.Microseconds(),
		"index": index, "bytes": len(page), "revision": snap.Revision,
	})
}
func run(ctx context.Context, mib int64) (err error) {
	if mib < 1 || mib > storage.MaxBytes>>20 {
		return storage.ErrInvalid
	}
	root, err := os.MkdirTemp("", "as-storage-smoke-")
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, os.RemoveAll(root)) }()
	dir := filepath.Join(root, "workspace")
	s, err := storage.Create(ctx, dir, "smoke")
	if err != nil {
		return err
	}
	defer s.Close()
	m := storage.Manifest{ArchiveBytes: mib << 20, InputSHA256: storage.Digest([]byte(line)), EngineSHA256: storage.Digest([]byte("synthetic/1"))}
	if _, err = s.Commit(ctx, "smoke", "save", 0, m.InputSHA256, []byte(line)); err != nil {
		return err
	}
	source := func() io.Reader { return io.NewSectionReader(pattern{m.SyntheticHeader()}, 0, m.ArchiveBytes) }
	hash := sha256.New()
	if _, err = io.Copy(hash, source()); err != nil {
		return err
	}
	m.SHA256 = hex.EncodeToString(hash.Sum(nil))
	start := time.Now()
	ticket, err := s.Stage(ctx, m, source())
	if err != nil {
		return err
	}
	staged := time.Since(start)
	start = time.Now()
	if err = s.Publish(ctx, ticket, m); err != nil {
		return err
	}
	published := time.Since(start)
	if err = s.Close(); err != nil {
		return err
	}
	writer, err := measure()
	if err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.CommandContext(ctx, exe, "-reopen")
	cmd.Dir = dir
	raw, _ := json.Marshal(m)
	cmd.Stdin = bytes.NewReader(raw)
	cmd.Stderr = os.Stderr
	child, err := cmd.Output()
	if err != nil {
		return err
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]any{
		"archive": m, "writer": writer, "stageMs": staged.Milliseconds(),
		"publishMs": published.Milliseconds(), "reader": json.RawMessage(child),
	})
}
func main() {
	size := flag.Int64("mib", 8, "synthetic file size in MiB")
	child := flag.Bool("reopen", false, "internal child on the test workspace")
	flag.Parse()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	var err error
	if *child {
		err = reopen(ctx)
	} else {
		err = run(ctx, *size)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "storagecheck failed:", err)
		os.Exit(1)
	}
}
