//go:build windows && amd64

package main

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf16"
	"unsafe"
)

func TestStudyPairIdentity(t *testing.T) {
	if unsafe.Sizeof(openFileName{}) != 152 {
		t.Fatal("OPENFILENAMEW ABI")
	}
	dir := filepath.Join(t.TempDir(), strings.Repeat("多语言 🂡 long-", 12), strings.Repeat("另一层 long-", 12))
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	key := strings.Repeat("6", 64)
	title := "研究 & A + 甲"
	source := filepath.Join(dir, title+".RLS")
	sidecar := filepath.Join(dir, "回执.json")
	if err := os.WriteFile(source, bytes.Repeat([]byte("rls"), 8), 0600); err != nil {
		t.Fatal(err)
	}
	receipt := []byte(`{"manifestSha256":"` + key + `"}`)
	if err := os.WriteFile(sidecar, append([]byte{0xef, 0xbb, 0xbf}, receipt...), 0600); err != nil {
		t.Fatal(err)
	}
	input := func(names ...string) []uint16 {
		return utf16.Encode([]rune(dir + "\x00" + strings.Join(names, "\x00") + "\x00\x00"))
	}
	for _, bad := range [][]uint16{input("a.rls"), input("a.rls", "a.rls"), input("a.rls", "b.json", "c.rls"), input("a.rls", "../b.json"), input("a.rls", "x:stream.json"), input("CON.rls", "a.json")} {
		if _, err := parsePair(bad); err == nil {
			t.Fatal("not a pair")
		}
	}
	for _, selection := range [][]uint16{input("回执.json", title+".RLS"), input(title+".RLS", "回执.json")} {
		pair, err := parsePair(selection)
		if err != nil {
			t.Fatal(err)
		}
		p, f, err := openPair(pair)
		if err != nil {
			t.Fatal(err)
		}
		if p.title != title || p.size != 24 || p.digest != key {
			t.Fatal("changed selection")
		}
		if writer, err := os.OpenFile(source, os.O_WRONLY, 0); err == nil {
			writer.Close()
			t.Fatal("selected archive can change in flight")
		}
		f.Close()
	}
	for _, bad := range [][]byte{[]byte("null"), bytes.Repeat([]byte("x"), 1<<20+1)} {
		if err := os.WriteFile(sidecar, bad, 0600); err != nil {
			t.Fatal(err)
		}
		if _, f, e := openPair([]string{source, sidecar}); e == nil {
			f.Close()
			t.Fatal("invalid receipt")
		}
	}
}

type chooser struct {
	http.Handler
	calls, closed int
}

func (c *chooser) chooseStudy(ctx context.Context, english bool) (*selectedStudy, error) {
	c.calls++
	if english {
		return nil, nil
	}
	return &selectedStudy{token: strings.Repeat("b", 64), digest: strings.Repeat("c", 64), title: "研究 & 甲+", size: 2<<30 + 1, release: func() { c.closed++ }}, nil
}
func TestStudyDialogRequestCarriesNoPaths(t *testing.T) {
	c := &chooser{}
	ok := make(chan bool, 1)
	sink := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		ok <- len(b) == 0 && r.URL.Path == "/api/compact/import" && r.URL.Query().Get("name") == "研究 & 甲+" && r.URL.Query().Get("digest") == strings.Repeat("c", 64) && r.Header.Get("X-Host-Upload") == strings.Repeat("b", 64)+" 2147483649" && r.Header.Get("X-Riverline-Session") == "session"
	}))
	defer sink.Close()
	u, _ := url.Parse(sink.URL)
	g := newGateway(t.Context(), u.Host, "private", http.DefaultTransport)
	g.desktop = c
	g.claimed.Store(true)
	probe := func(query string, auth bool, body string) int {
		r := httptest.NewRequest("POST", "/api/compact/import?"+query, strings.NewReader(body))
		r.Host = u.Host
		r.Header.Set("Origin", sink.URL)
		r.Header.Set("X-Host-Upload", "forged")
		if auth {
			r.Header.Set("X-Host-Session", g.token)
			r.Header.Set("X-Riverline-Session", "session")
		}
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		return w.Code
	}
	if probe("native=en", false, "") != 403 || probe("native=en", true, "raw") != 403 || probe("native=en&path=file", true, "") != 400 || c.calls != 0 {
		t.Fatal("invalid client reached dialog")
	}
	if probe("native=en", true, "") != 204 || c.calls != 1 {
		t.Fatal("dismissal")
	}
	if probe("native=zh-CN", true, "") != 200 || c.calls != 2 || c.closed != 1 || !<-ok {
		t.Fatal("handoff")
	}
}
