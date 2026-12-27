package main

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestArchiveBoundAndProgress(t *testing.T) {
	g := newGateway(t.Context(), "127.0.0.1:3005", "inside", nil)
	g.claimed.Store(true)
	var admitted int64
	g.proxy = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { admitted = r.ContentLength; w.WriteHeader(202) })
	check := func(size int64) int {
		r := httptest.NewRequest("POST", "/api/compact/import", nil)
		r.Host = g.host
		r.Header.Set("Origin", "http://"+r.Host)
		r.Header.Set("Content-Type", "application/octet-stream")
		r.Header.Set("X-Riverline-Session", "ts")
		r.Header.Set("X-Host-Session", g.token)
		r.ContentLength = size
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		return w.Code
	}
	// No giant allocation. Check the outer framing boundary, not admission.
	if check(51<<30) != 202 || admitted != 51<<30 || check(1<<53) != 413 {
		t.Fatal("arbitrary hard cap or unsafe length")
	}
	var deadlines []time.Time
	src := &progressBody{ReadCloser: io.NopCloser(bytes.NewReader([]byte{1, 2})), setDeadline: func(x time.Time) error { deadlines = append(deadlines, x); return nil }, idle: 10 * time.Second}
	if _, e := src.Read(make([]byte, 1)); e != nil {
		t.Fatal(e)
	}
	src.renew = time.Time{}
	if _, e := src.Read(make([]byte, 1)); e != nil {
		t.Fatal(e)
	}
	if len(deadlines) != 2 || deadlines[1].Before(deadlines[0]) || deadlines[0].IsZero() {
		t.Fatal("missing rolling deadline")
	}
}

// A real receiver consumes the body for longer than its original deadline.
// An idle sender on another connection must not keep the receiver alive.
func TestArchiveProgressAndStall(t *testing.T) {
	const idle = 300 * time.Millisecond
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body := progressBody{ReadCloser: r.Body, setDeadline: http.NewResponseController(w).SetReadDeadline, idle: idle}
		if n, err := io.Copy(io.Discard, &body); err != nil || n != 10 {
			w.WriteHeader(http.StatusRequestTimeout)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()
	for _, stall := range []bool{false, true} {
		in, out := io.Pipe()
		req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, server.URL, in)
		if err != nil {
			t.Fatal(err)
		}
		req.ContentLength = 10
		done := make(chan struct{})
		go func() {
			defer close(done)
			defer out.Close()
			for i := 0; i < 10; i++ {
				if _, e := out.Write([]byte{0}); e != nil {
					return
				}
				if stall {
					time.Sleep(2 * idle)
					return
				}
				time.Sleep(idle / 6)
			}
		}()
		resp, err := server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		<-done
		if stall && resp.StatusCode != http.StatusRequestTimeout || !stall && resp.StatusCode != http.StatusNoContent {
			t.Fatalf("stall %v: got %d", stall, resp.StatusCode)
		}
	}
}
