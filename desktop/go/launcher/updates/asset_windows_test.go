//go:build windows && amd64

package updates

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"

	"asksolver.local/launcher/internal/trust"
)

func fragment(text string, offset, total int) *http.Response {
	res, _ := response(text)
	res.StatusCode = http.StatusPartialContent
	res.Header.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", offset, total-1, total))
	return res
}

func TestAssetResume(t *testing.T) {
	const body = "archive has a signed hash"
	a := artifact{tag: "v0.4.2", name: trust.ZIP, hash: fmt.Sprintf("%x", sha256.Sum256([]byte(body))), size: int64(len(body))}
	for _, mode := range []string{"resume", "server-restart", "bad-range", "encoded", "hash-mismatch", "complete", "cancel", "416"} {
		t.Run(mode, func(t *testing.T) {
			dir := t.TempDir()
			partial := filepath.Join(dir, a.partial())
			calls := 0
			var n int64
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			c := client(roundTrip(func(r *http.Request) (*http.Response, error) {
				calls++
				if r.Header.Get("Accept-Encoding") != "identity" || r.URL.String() != assets+a.tag+"/"+trust.ZIP {
					t.Fatal("foreign asset")
				}
				if calls == 1 {
					if r.Header.Get("Range") != "" {
						t.Fatal("range before any bytes")
					}
					return response(body[:7])
				}
				if calls == 3 && mode == "416" {
					if r.Header.Get("Range") != "" {
						t.Fatal("range on restart")
					}
					return response(body)
				}
				if r.Header.Get("Range") != "bytes=7-" {
					t.Fatal("missing exact range")
				}
				res := fragment(body[7:], 7, len(body))
				switch mode {
				case "server-restart":
					return response(body)
				case "bad-range":
					res.Header.Set("Content-Range", "bytes 6-20/21")
				case "encoded":
					res.Header.Set("Content-Encoding", "gzip")
				case "hash-mismatch":
					return fragment(strings.Repeat("x", len(body)-7), 7, len(body)), nil
				case "cancel":
					cancel()
					return nil, ctx.Err()
				case "416":
					res.StatusCode = http.StatusRequestedRangeNotSatisfiable
				}
				return res, nil
			}))
			progress := func(v int64) { n = v }
			if _, err := fetchAsset(ctx, c, dir, a, progress); !errors.Is(err, io.ErrUnexpectedEOF) || n != 7 {
				t.Fatalf("partial: %v %d", err, n)
			}
			saved, e := os.ReadFile(partial)
			must(t, e)
			if string(saved) != body[:7] {
				t.Fatal("prefix changed")
			}
			if mode == "complete" {
				must(t, os.WriteFile(partial, []byte(body), 0600))
			}
			path, e := fetchAsset(ctx, c, dir, a, progress)
			switch mode {
			case "bad-range", "encoded", "hash-mismatch":
				if !errors.Is(e, trust.Invalid) {
					t.Fatal("untrusted content accepted", e)
				}
				if _, e = os.Stat(partial); !errors.Is(e, os.ErrNotExist) {
					t.Fatal("bad bytes retained")
				}
			case "cancel":
				if !errors.Is(e, context.Canceled) {
					t.Fatal(e)
				}
				p, e := os.ReadFile(partial)
				must(t, e)
				if string(p) != body[:7] {
					t.Fatal("cancel lost resumable bytes")
				}
			default:
				must(t, e)
				b, e := os.ReadFile(path)
				must(t, e)
				if string(b) != body || n != a.size || mode == "complete" && calls != 1 {
					t.Fatal("resume changed archive", n, calls)
				}
			}
			if _, err := os.Stat(filepath.Join(dir, "ready")); !errors.Is(err, os.ErrNotExist) {
				t.Fatal("partial visible as pending update")
			}
		})
	}
}

func TestAssetRefusesLinkAndOverrun(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "foreign")
	must(t, os.WriteFile(path, []byte("foreign"), 0600))
	a := artifact{tag: "v0.4.2", name: trust.ZIP, hash: strings.Repeat("c", 64), size: 9}
	l := filepath.Join(dir, a.partial())
	must(t, os.Link(path, l))
	calls := 0
	c := client(roundTrip(func(*http.Request) (*http.Response, error) { calls++; return response("0123456789") }))
	if _, err := fetchAsset(t.Context(), c, dir, a, func(int64) {}); err == nil || calls != 0 {
		t.Fatal("opened link")
	}
	original, e := os.ReadFile(path)
	must(t, e)
	if string(original) != "foreign" {
		t.Fatal("wrote to another file")
	}
	if _, e = os.Lstat(l); e == nil {
		must(t, os.Remove(l))
	}
	if _, err := fetchAsset(t.Context(), c, dir, a, func(int64) {}); !errors.Is(err, trust.Invalid) {
		t.Fatal("oversize payload")
	}
}

func TestAssetLockedThenRetry(t *testing.T) {
	const data = "previous version in use"
	a := artifact{tag: "v0.4.3", name: trust.ZIP, hash: fmt.Sprintf("%x", sha256.Sum256([]byte(data))), size: int64(len(data))}
	dir := t.TempDir()
	path := filepath.Join(dir, a.partial())
	must(t, os.WriteFile(path, []byte("previous"), 0600))
	p, e := syscall.UTF16PtrFromString(path)
	must(t, e)
	handle, e := syscall.CreateFile(p, syscall.GENERIC_READ, 0, nil, syscall.OPEN_EXISTING, syscall.FILE_ATTRIBUTE_NORMAL, 0)
	must(t, e)
	c := client(roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("Range") != "bytes=8-" {
			t.Fatal("unexpected write while locked")
		}
		return fragment(data[8:], 8, len(data)), nil
	}))
	_, e = fetchAsset(t.Context(), c, dir, a, func(int64) {})
	must(t, syscall.CloseHandle(handle))
	if e == nil || retained(dir, a) != 8 {
		t.Fatal("locked prefix discarded")
	}
	got, e := fetchAsset(t.Context(), c, dir, a, func(int64) {})
	must(t, e)
	if got != path || retained(dir, a) != a.size {
		t.Fatal("retry failed")
	}
}
