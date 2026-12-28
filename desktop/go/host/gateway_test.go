package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"runtime"
	"testing"
	"time"
)

func TestWelcomeOnlyOnFreshClaim(t *testing.T) {
	for _, fresh := range []bool{true, false} {
		g := newGateway(t.Context(), "127.0.0.1:51111", "inside", http.DefaultTransport)
		g.firstLaunch = fresh
		claim := func(ticket string, status int, welcome bool) {
			t.Helper()
			r := httptest.NewRequest("POST", "/_host/claim", nil)
			r.Host = g.host
			r.Header.Set("Origin", "http://"+g.host)
			r.Header.Set("X-Launch", ticket)
			w := httptest.NewRecorder()
			g.ServeHTTP(w, r)
			if w.Code != status || (w.Header().Get("X-AskSolver-Welcome") == "1") != welcome {
				t.Fatalf("fresh=%t status=%d expected welcome=%t", fresh, w.Code, welcome)
			}
		}
		claim("wrong", 403, false)
		claim(g.ticket, 200, fresh)
		claim(g.ticket, 403, false)
	}
}

// Use an HTTP receiver so the test observes the actual length, headers and bytes on the wire.
func TestArchiveForwarding(t *testing.T) {
	const size = 14 << 20
	chunk := bytes.Repeat([]byte("ab01"), 8192)
	want := sha256.New()
	for i := 0; i < size/len(chunk); i++ {
		want.Write(chunk)
	}
	received := make(chan bool, 1)
	sink := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := sha256.New()
		n, err := io.Copy(h, r.Body)
		received <- err == nil && n == size && r.ContentLength == size && len(r.TransferEncoding) == 0 &&
			r.URL.Query().Get("name") == "合成" && r.Header.Get("Content-Type") == "application/octet-stream" &&
			r.Header.Get("X-Riverline-Session") == "ts" && r.Header.Get("X-Host-Internal") == "inside" &&
			r.Header.Get("X-Host-Session") == "" && bytes.Equal(want.Sum(nil), h.Sum(nil))
	}))
	defer sink.Close()
	u, _ := url.Parse(sink.URL)
	g := newGateway(t.Context(), u.Host, "inside", http.DefaultTransport)
	g.claimed.Store(true)
	req := func(route string, n int64) *http.Request {
		r := httptest.NewRequest("POST", route, nil)
		r.Host = u.Host
		r.Header.Set("Origin", sink.URL)
		r.Header.Set("Content-Type", "application/octet-stream")
		r.Header.Set("X-Riverline-Session", "ts")
		r.Header.Set("X-Host-Session", g.token)
		r.ContentLength = n
		return r
	}
	for _, c := range []struct {
		path   string
		size   int64
		status int
	}{
		{"/api/compact/import", -1, 400}, {"/api/compact/import", 23, 400}, {"/api/compact/import", 1 << 53, 413},
		{"/api/analysis/call", 2 << 20, 413}, {"/api/research/notebook", size, 413},
	} {
		w := httptest.NewRecorder()
		g.ServeHTTP(w, req(c.path, c.size))
		if w.Code != c.status {
			t.Fatalf("%s %d", c.path, w.Code)
		}
	}
	r := req("/api/compact/import?name="+url.QueryEscape("合成"), size)
	reader, writer := io.Pipe()
	r.Body = reader
	go func() {
		defer writer.Close()
		for i := 0; i < size/len(chunk); i++ {
			if _, e := writer.Write(chunk); e != nil {
				return
			}
		}
	}()
	w := httptest.NewRecorder()
	g.ServeHTTP(w, r)
	if w.Code != 200 || !<-received {
		t.Fatal("archive changed")
	}
}

func TestBoundary(t *testing.T) {
	g := newGateway(t.Context(), "127.0.0.1:12345", "inside", nil)
	claim := func(host, origin, token string) int {
		r := httptest.NewRequest("POST", "/_host/claim", nil)
		r.Host = host
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		r.Header.Set("X-Launch", token)
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		return w.Code
	}
	origin := "http://" + g.host
	if claim("localhost:12345", origin, g.ticket) != 403 || claim(g.host, "", g.ticket) != 403 || claim(g.host, "http://localhost:5173", g.ticket) != 403 ||
		claim(g.host, origin, "wrong") != 403 || claim(g.host, origin, g.ticket) != 200 || claim(g.host, origin, g.ticket) != 403 {
		t.Fatal("launch policy")
	}
	for _, path := range []string{"/api/analysis/session", "/api/research/profiles", "/api/analysis/reference/session", "/_host/window", "/assets/../api/analysis/session"} {
		r := httptest.NewRequest("GET", path, nil)
		r.Host = g.host
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != 403 {
			t.Fatalf("unauthenticated %s: %d", path, w.Code)
		}
	}
}

func TestLeaseRefresh(t *testing.T) {
	g := newGateway(t.Context(), "127.0.0.1:12345", "inside", nil)
	g.grace = 50 * time.Millisecond
	g.claimed.Store(true)
	live := func() context.CancelFunc {
		ctx, cancel := context.WithCancel(t.Context())
		r := httptest.NewRequestWithContext(ctx, "GET", "/_host/window", nil)
		r.Host = g.host
		r.Header.Set("X-Host-Session", g.token)
		go g.ServeHTTP(httptest.NewRecorder(), r)
		return cancel
	}
	cancel := live()
	<-g.ready
	cancel()
	again := live()
	select {
	case <-g.closed:
		t.Fatal("refresh terminated host")
	case <-time.After(3 * g.grace):
	}
	again()
	select {
	case <-g.closed:
	case <-time.After(time.Second):
		t.Fatal("last window did not expire")
	}
}

// Close the window while a handler owns a write. The shutdown barrier must
// reject any later request and allow the accepted response through.
func TestShutdownAdmission(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	entered, release := make(chan struct{}), make(chan struct{})
	g := newGateway(ctx, "127.0.0.1:12345", "inside", nil)
	g.claimed.Store(true)
	g.proxy = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(entered)
		<-release
		io.WriteString(w, "saved")
	})
	s := httptest.NewServer(g)
	defer s.Close()
	response := make(chan string, 1)
	go func() {
		r, _ := http.NewRequestWithContext(t.Context(), "POST", s.URL+"/api/analysis/call", nil)
		r.Host = g.host
		r.Header.Set("Origin", "http://"+g.host)
		r.Header.Set("X-Host-Session", g.token)
		r.Header.Set("X-Riverline-Session", "ts")
		res, err := s.Client().Do(r)
		if err != nil {
			response <- err.Error()
			return
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		response <- string(b)
	}()
	select {
	case <-entered:
	case <-time.After(3 * time.Second):
		close(release)
		t.Fatal("no active write")
	}
	cancel()
	finished := make(chan struct{})
	go func() { g.shutdown(s.Config); close(finished) }()
	deadline := time.After(time.Second)
	for {
		g.mu.Lock()
		closing := g.closing
		g.mu.Unlock()
		if closing {
			break
		}
		select {
		case <-deadline:
			close(release)
			t.Fatal("shutdown did not begin")
		default:
			runtime.Gosched()
		}
	}
	w := httptest.NewRecorder()
	g.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
	close(release)
	if w.Code != http.StatusServiceUnavailable {
		t.Errorf("new request got %d", w.Code)
	}
	if got := <-response; got != "saved" {
		t.Errorf("lost active write response: %s", got)
	}
	<-finished
}

func TestLocaleCapabilityScope(t *testing.T) {
	const locale = "/api/product/ui-locale/v1"
	g := newGateway(t.Context(), "127.0.0.1:12345", "inside", nil)
	g.claimed.Store(true)
	g.proxy = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	for _, tc := range []struct {
		path string
		caps []string
		want int
	}{
		{locale, []string{"cap"}, 204},
		{locale, nil, 403},
		{locale, []string{"cap", "cap"}, 403},
		{locale + "?", []string{"cap"}, 403},
		{"/api/analysis/call", []string{"cap"}, 403},
	} {
		r := httptest.NewRequest("POST", tc.path, nil)
		r.Host = g.host
		r.Header.Set("Origin", "http://"+g.host)
		r.Header.Set("X-Host-Session", g.token)
		for _, cap := range tc.caps {
			r.Header.Add("X-AskSolver-Locale-Cap", cap)
		}
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Fatalf("%s: got %d, want %d", tc.path, w.Code, tc.want)
		}
	}
}
