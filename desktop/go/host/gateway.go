package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"io"
	"log"
	"net/http"
	"net/http/httputil"
	"path"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

func secret() string {
	var b [32]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

type gateway struct {
	host, ticket, token string
	claimed             atomic.Bool
	proxy, updates      http.Handler
	ctx                 context.Context
	ready, closed       chan struct{}
	mu                  sync.Mutex
	windows             int
	closing             bool
	requests            sync.WaitGroup
	timer               *time.Timer
	grace               time.Duration
}

func newGateway(ctx context.Context, host, internal string, transport http.RoundTripper) *gateway {
	g := &gateway{host: host, ticket: secret(), token: secret(), ctx: ctx, ready: make(chan struct{}), closed: make(chan struct{}), grace: 6 * time.Second}
	g.proxy = &httputil.ReverseProxy{
		Transport: transport, FlushInterval: -1, ErrorLog: log.New(io.Discard, "", 0),
		Rewrite: func(p *httputil.ProxyRequest) {
			p.Out.URL.Scheme = "http"
			p.Out.URL.Host = host
			p.Out.Host = host
			// Forward only the product's headers. No ambient cookie, bearer or routing information.
			h := http.Header{}
			for _, key := range []string{"Accept", "Content-Type", "Origin", "X-Riverline-Session", "X-AskSolver-Locale-Mode", "X-AskSolver-Ui-Locale", "X-AskSolver-Locale-Cap"} {
				if v := p.In.Header.Get(key); v != "" {
					h.Set(key, v)
				}
			}
			h.Set("X-Host-Internal", internal)
			p.Out.Header = h
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) {
			http.Error(w, "本地业务服务已停止，请重新打开。", 502)
		},
	}
	return g
}

func single(h http.Header, name, want string) bool {
	vs := h.Values(name)
	return len(vs) == 1 && subtle.ConstantTimeCompare([]byte(vs[0]), []byte(want)) == 1
}

func (g *gateway) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	g.mu.Lock()
	if g.closing {
		g.mu.Unlock()
		http.Error(w, "工作台正在关闭", http.StatusServiceUnavailable)
		return
	}
	g.requests.Add(1)
	g.mu.Unlock()
	defer g.requests.Done()
	deny := func() { http.Error(w, "Forbidden", http.StatusForbidden) }
	origin := r.Header.Values("Origin")
	post := r.Method == "POST"
	p := r.URL.Path
	if r.Host != g.host || r.URL.IsAbs() || (len(origin) > 0 || post) && !single(r.Header, "Origin", "http://"+g.host) ||
		(r.Method != "GET" && !post) || r.Header.Get("Upgrade") != "" || r.Header.Get("X-Host-Internal") != "" ||
		!strings.HasPrefix(p, "/") || p != path.Clean(p) || strings.ContainsAny(p, "\\:\x00%") || r.URL.RawPath != "" {
		deny()
		return
	}
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	w.Header().Set("X-Frame-Options", "DENY")
	if p == "/_host/claim" {
		if !post || !single(r.Header, "X-Launch", g.ticket) || !g.claimed.CompareAndSwap(false, true) {
			deny()
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "text/plain")
		io.WriteString(w, g.token)
		return
	}
	if strings.HasPrefix(p, "/api/") || p == "/_host/window" || p == "/_host/updates" {
		if !g.claimed.Load() || !single(r.Header, "X-Host-Session", g.token) {
			deny()
			return
		}
		if p == "/_host/updates" {
			// Only the authenticated workbench can reach the local launcher.
			// Reject even an empty query, and never proxy this request to Node.
			if g.updates == nil || !post || r.RequestURI != p ||
				len(r.Header.Values("Authorization")) != 0 || len(r.Header.Values("X-Riverline-Session")) != 0 ||
				!single(r.Header, "Content-Type", "application/json") {
				deny()
				return
			}
			w.Header().Set("Cache-Control", "no-store")
			g.updates.ServeHTTP(w, r)
			return
		}
		if p == "/_host/window" {
			if post {
				deny()
				return
			}
			g.hold(w, r)
			return
		}
		if post {
			// The runtime validates the locale capability separately from tool access.
			header := "X-Riverline-Session"
			if r.URL.RequestURI() == "/api/product/ui-locale/v1" {
				header = "X-AskSolver-Locale-Cap"
			}
			if len(r.Header.Values(header)) != 1 || r.Header.Get(header) == "" {
				deny()
				return
			}
		}
	} else if post || !(p == "/" || p == "/play" || p == "/solver/real" || p == "/build.json" ||
		p == "/solver/real/range-studio" || p == "/ranges" || p == "/hands" || p == "/solver" || p == "/review" || p == "/legacy" ||
		strings.HasPrefix(p, "/coach-skins/") || strings.HasPrefix(p, "/quick-start/") || p == "/host.js" || p == "/asksolver.svg" || p == "/favicon.ico" || strings.HasPrefix(p, "/assets/")) {
		http.NotFound(w, r)
		return
	}
	// Preserve TS token checks, JSON and streaming bodies. Drain accepted writes on shutdown.
	// The compact archive is a raw File, not JSON. Go's Transport writes
	// Content-Length from the request field; Node also enforces remaining library quota.
	limit := int64(1 << 20)
	switch p {
	case "/api/compact/import":
		limit = 50 << 30 // runtime/analysis/managed-studies.ts cap
		if !post || r.ContentLength < 24 || len(r.TransferEncoding) != 0 {
			http.Error(w, "需要完整文件和明确长度", 400)
			return
		}
		http.NewResponseController(w).SetReadDeadline(time.Time{})
	case "/api/analysis/strategy-import":
		limit = 8 << 20
	case "/api/research/notebook":
		limit = 13 << 20
	}
	if r.ContentLength > limit {
		http.Error(w, "内容超出限制", 413)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	g.proxy.ServeHTTP(w, r)
}

func (g *gateway) hold(w http.ResponseWriter, r *http.Request) {
	g.mu.Lock()
	if g.timer != nil {
		g.timer.Stop()
		g.timer = nil
	}
	g.windows++
	select {
	case <-g.ready:
	default:
		close(g.ready)
	}
	g.mu.Unlock()
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(200)
	http.NewResponseController(w).Flush()
	select {
	case <-g.ctx.Done():
	case <-r.Context().Done():
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	g.windows--
	if !g.closing && g.windows == 0 && g.ctx.Err() == nil {
		var t *time.Timer
		t = time.AfterFunc(g.grace, func() {
			g.mu.Lock()
			defer g.mu.Unlock()
			if !g.closing && g.timer == t && g.windows == 0 {
				select {
				case <-g.closed:
				default:
					close(g.closed)
				}
			}
		})
		g.timer = t
	}
}

// Stop admission under the same lock as Add. Wait for handlers, not unused
// preconnections. A stalled upload or stream can lose its transport after the
// grace period; Node still joins dispatched work before releasing the writer.
func (g *gateway) shutdown(s *http.Server) {
	g.mu.Lock()
	g.closing = true
	if g.timer != nil {
		g.timer.Stop()
		g.timer = nil
	}
	g.mu.Unlock()
	done := make(chan struct{})
	go func() { g.requests.Wait(); close(done) }()
	select {
	case <-done:
		// ServeHTTP has returned. Give net/http time to flush its final buffered
		// bytes, without waiting for its five-second StateNew preconnect timeout.
		ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		defer cancel()
		if s.Shutdown(ctx) == nil {
			return
		}
	case <-time.After(2 * time.Second):
	}
	s.Close()
	<-done
}
