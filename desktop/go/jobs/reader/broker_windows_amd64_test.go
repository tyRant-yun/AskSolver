//go:build windows && amd64

package reader

import (
	"bufio"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestWorkspaceBinding(t *testing.T) {
	base := t.TempDir()
	w := worker{data: filepath.Join(base, "合成")}
	library := filepath.Join(w.data, "research", "library")
	if err := os.MkdirAll(library, 0700); err != nil {
		t.Fatal(err)
	}
	id := strings.Repeat("a", 64)
	name := filepath.Join(library, id+".rls")
	if err := os.WriteFile(name, []byte("test"), 0600); err != nil {
		t.Fatal(err)
	}
	args := func(w worker, s string) []string { return w.bind(bufio.NewReaderSize(strings.NewReader(s), 256)) }
	for _, mode := range []string{"strategy", "hybrid"} {
		first := mode + " " + id + "\n"
		if got := args(w, first+"trailing data"); !reflect.DeepEqual(got, []string{pythonPath(name), id, mode}) {
			t.Fatalf("%s: %v", mode, got)
		}
		if args(worker{data: filepath.Join(base, "second")}, first) != nil {
			t.Fatal("cross-workspace bind")
		}
	}
	for _, line := range []string{"strategy " + id, "strategy ../" + id + "\n", "metrics " + id + "\n", "strategy " + strings.ToUpper(id) + "\n",
		"hybrid " + id + " --budget-bytes 0\n", "hybrid " + strings.Repeat("b", 64) + "\n", "strategy " + strings.Repeat("f", 4096) + "\n"} {
		if args(w, line) != nil {
			t.Fatal("invalid bind accepted")
		}
	}
	if err := os.Remove(name); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(name, 0700); err != nil {
		t.Fatal(err)
	}
	if args(w, "strategy "+id+"\n") != nil {
		t.Fatal("directory accepted as an archive")
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestPrivateStreams(t *testing.T) {
	const host = "127.0.0.1:23801"
	const key = "test-internal"
	peers := make(chan net.Conn, 4)
	transport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if r.Method != "GET" || r.Host != host || r.URL.RequestURI() != "/_host/reader" ||
			r.Header.Get("X-Host-Internal") != key || r.Header.Get("Upgrade") != "asksolver-reader/1" ||
			r.Header.Get("Connection") != "Upgrade" {
			t.Error("unexpected request")
		}
		a, b := net.Pipe()
		select {
		case peers <- b:
			return &http.Response{StatusCode: 101, Header: http.Header{"Connection": {"Upgrade"}, "Upgrade": {protocol}}, Body: a}, nil
		case <-r.Context().Done():
			a.Close()
			b.Close()
			return nil, r.Context().Err()
		}
	})
	dir := t.TempDir()
	stop := Start(t.Context(), transport, host, key, dir, dir)
	t.Cleanup(stop)
	next := func() net.Conn {
		t.Helper()
		select {
		case p := <-peers:
			t.Cleanup(func() { p.Close() })
			p.SetDeadline(time.Now().Add(5 * time.Second))
			return p
		case <-time.After(5 * time.Second):
			t.Fatal("missing private stream")
			return nil
		}
	}
	first, second := next(), next()
	// No runtime in dir. No attempt to start until the shelf requests one.
	if _, err := io.WriteString(first, "prepare\ninvalid\n"); err != nil {
		t.Fatal(err)
	}
	if _, err := first.Read(make([]byte, 1)); !errors.Is(err, io.EOF) {
		t.Fatalf("startup failure: %v", err)
	}
	replacement := next()
	var wg sync.WaitGroup
	for range 3 {
		wg.Add(1)
		go func() { defer wg.Done(); stop() }()
	}
	wg.Wait()
	for _, conn := range []net.Conn{second, replacement} {
		if _, err := conn.Read(make([]byte, 1)); !errors.Is(err, io.EOF) {
			t.Fatalf("open after shutdown: %v", err)
		}
	}
	select {
	case p := <-peers:
		p.Close()
		t.Error("more than two reservations")
	default:
	}
}

func TestRejectedHandshakeDoesNotReconnect(t *testing.T) {
	var mu sync.Mutex
	calls := 0
	done := make(chan struct{})
	transport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		mu.Lock()
		defer mu.Unlock()
		calls++
		if calls == 2 {
			close(done)
		}
		return &http.Response{StatusCode: 403, Body: io.NopCloser(strings.NewReader("denied"))}, nil
	})
	stop := Start(t.Context(), transport, "127.0.0.1:23801", "test", t.TempDir(), t.TempDir())
	select {
	case <-done:
	case <-time.After(4 * time.Second):
		t.Error("expected two handshake attempts")
	}
	stop()
	if calls != 2 {
		t.Fatalf("unexpected retries: %d", calls)
	}
}

func TestLongInstallationPath(t *testing.T) {
	// The shipped evaluator appends a fixed 107-character receipt name.
	// A 153-character application root already reaches MAX_PATH.
	root := "D:\\" + strings.Repeat("x", 150)
	w := worker{root: root, data: t.TempDir()}
	cmd := w.command(t.Context())
	want := "\\\\?\\" + filepath.Join(root, "compact", "solver")
	if got := cmd.Args[len(cmd.Args)-1]; got != want {
		t.Fatalf("plain solver root (%d chars)", len(got))
	}
	w.root = "\\\\?\\" + root
	cmd = w.command(t.Context())
	if got := cmd.Args[len(cmd.Args)-1]; got != want {
		t.Fatal("prefixed the same installation twice")
	}
}
