//go:build windows && amd64

package main

import (
	"bufio"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestDesktopGatewayRestricted(t *testing.T) {
	const host = "127.0.0.1:46920"
	g := newGateway(t.Context(), host, "secret", nil)
	count := 0
	g.desktop = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { count++; w.WriteHeader(200) })
	request := func(uri, token string, extra ...string) int {
		req := httptest.NewRequest("POST", uri, strings.NewReader(`{"op":"status"}`))
		req.Host = host
		req.Header.Set("Origin", "http://"+host)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Host-Session", token)
		for _, name := range extra {
			req.Header.Add(name, "forged")
		}
		res := httptest.NewRecorder()
		g.ServeHTTP(res, req)
		return res.Code
	}
	if request("/_host/desktop", g.token) != 403 {
		t.Fatal("unclaimed access")
	}
	g.claimed.Store(true)
	for _, h := range []string{"Origin", "Content-Type", "Authorization", "X-Host-Session", "X-Host-Internal", "X-Riverline-Session"} {
		if request("/_host/desktop", g.token, h) != 403 {
			t.Fatal(h)
		}
	}
	if request("/_host/desktop?", g.token) != 403 || request("/_host/desktop", "wrong") != 403 || request("/_host/desktop", g.token) != 200 || count != 1 {
		t.Fatal(count)
	}
}

func TestDesktopSessionLifecycle(t *testing.T) {
	data := t.TempDir()
	id := strings.Repeat("a", 32)
	host, peer := net.Pipe()
	defer peer.Close()
	if err := peer.SetDeadline(time.Now().Add(6 * time.Second)); err != nil {
		t.Fatal(err)
	}
	d := newDesktop(t.Context(), host, data, "", 0, 0)
	defer d.Close()
	write := func(s string) {
		t.Helper()
		if _, e := io.WriteString(peer, s+"\n"); e != nil {
			t.Fatal(e)
		}
	}
	rd := bufio.NewReader(peer)
	read := func(action string) {
		t.Helper()
		s, e := rd.ReadString('\n')
		if e != nil || !strings.Contains(s, `"action":"`+action+`"`) {
			t.Fatal(action, s, e)
		}
	}
	write(`{"op":"submit","id":"` + id + `","kind":"equity","priority":"interactive","interruptible":true}`)
	read("start")
	call := func(body string) int {
		w := httptest.NewRecorder()
		d.ServeHTTP(w, httptest.NewRequest("POST", "/_host/desktop", strings.NewReader(body)))
		if strings.Contains(w.Body.String(), "sensitive") {
			t.Fatal("data exposed")
		}
		return w.Code
	}
	if call(`{"op":"submit","kind":"verify"}`) != 400 || call(`{"op":"status","path":"sensitive"}`) != 400 || call(`{"op":"cancel","id":"`+id+`"}`) != 200 {
		t.Fatal("control boundary")
	}
	read("abort")
	if d.snapshot().Tasks[0].Status != "cancelling" {
		t.Fatal("released before finish")
	}
	write(`{"op":"finish","id":"` + id + `","status":"failed","reason":"sensitive"}`)
	lockID := strings.Repeat("c", 32)
	write(`{"op":"submit","id":"` + lockID + `","kind":"node-lock","priority":"normal"}`)
	read("start")
	write(`{"op":"finish","id":"` + lockID + `","status":"failed","reason":"LOCK_LIMIT","limitDetail":{"stage":"paired-work","unit":"work","required":487688640,"limit":250000000}}`)
	write(`{"op":"submit","id":"` + strings.Repeat("b", 32) + `","kind":"verify","priority":"normal"}`)
	read("start")
	peer.Close()
	d.Close()
	if call(`{"op":"status"}`) != 200 {
		t.Fatal()
	}
	for _, f := range []string{"desktop-activity.sqlite", "desktop-activity.sqlite.backup"} {
		b, e := os.ReadFile(filepath.Join(data, f))
		if e != nil || strings.Contains(string(b), "sensitive") {
			t.Fatal("persistence", e)
		}
	}
	verify := func(want string) {
		a, b := net.Pipe()
		defer b.Close()
		d2 := newDesktop(t.Context(), a, data, "", 0, 0)
		defer d2.Close()
		result := d2.snapshot()
		if result.History != want || len(result.Tasks) != 3 || result.Tasks[0].Status != "interrupted" || result.Tasks[2].Reason != "worker" || result.Tasks[1].LimitDetail == nil || result.Tasks[1].LimitDetail.Unit != "work" || *result.Tasks[1].LimitDetail.Required != 487688640 {
			v, _ := json.Marshal(result)
			t.Fatal(string(v))
		}
	}
	verify("ready")
	if err := os.WriteFile(filepath.Join(data, "desktop-activity.sqlite"), []byte("broken"), 0600); err != nil {
		t.Fatal(err)
	}
	verify("backup")
}
