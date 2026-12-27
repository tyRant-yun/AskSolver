//go:build windows && amd64

package updates

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"asksolver.local/launcher/internal/queue"
	"asksolver.local/launcher/internal/trust"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (r roundTrip) RoundTrip(q *http.Request) (*http.Response, error) { return r(q) }
func response(body string) (*http.Response, error) {
	return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body)), ContentLength: int64(len(body))}, nil
}
func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func fakeTicket(t *testing.T, key *rsa.PrivateKey, sequence int, data string) trust.Ticket {
	body := fmt.Sprintf("%s\n%d\nv0.4.%d\n%s\n%d\n%x\n%x\n4\n%x", trust.Channel, sequence, sequence-1, strings.Repeat("1", 40), len(data), sha256.Sum256([]byte(data)), sha256.Sum256([]byte("tree")), sha256.Sum256([]byte("stub")))
	h := sha256.Sum256([]byte(body))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, h[:])
	must(t, err)
	signed, err := trust.Verify(&key.PublicKey, body+"\n"+base64.StdEncoding.EncodeToString(sig))
	must(t, err)
	return signed
}

func call(t *testing.T, u *Service, action, offer string, want int) view {
	t.Helper()
	b, e := json.Marshal(command{action, offer})
	must(t, e)
	r := httptest.NewRequest("POST", "http://127.0.0.1:51000/_host/updates", bytes.NewReader(b))
	r.Header.Set("Origin", "http://127.0.0.1:51000")
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("X-Host-Session", "synthetic")
	w := httptest.NewRecorder()
	u.ServeHTTP(w, r)
	if w.Code != want {
		t.Fatalf("%s HTTP %d", action, w.Code)
	}
	var v view
	if want == 200 {
		must(t, json.Unmarshal(w.Body.Bytes(), &v))
	}
	return v
}

func finish(t *testing.T, u *Service, phase string) view {
	t.Helper()
	done := make(chan struct{})
	go func() { u.wg.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("worker did not return")
	}
	v := call(t, u, "status", "", 200)
	if v.Phase != phase {
		t.Fatalf("phase %s, expected %s", v.Phase, phase)
	}
	return v
}

func TestSignedWorkflow(t *testing.T) {
	key, e := rsa.GenerateKey(rand.Reader, 3072)
	must(t, e)
	der, e := x509.MarshalPKIXPublicKey(&key.PublicKey)
	must(t, e)
	var archive bytes.Buffer
	zw := zip.NewWriter(&archive)
	file, err := zw.Create("AskSolver.exe")
	must(t, err)
	_, err = file.Write([]byte("full archive fixture"))
	must(t, err)
	must(t, zw.Close())
	data := archive.String()
	old := fakeTicket(t, key, 1, "old")
	active := fakeTicket(t, key, 2, "active")
	target := fakeTicket(t, key, 3, data)
	dir := filepath.Join(t.TempDir(), "AskSolver", "DesktopV1")
	app := filepath.Join(dir, "versions", active.ZIPHash, "app")
	assetsDir := filepath.Join(app, "dist", "assets")
	must(t, os.MkdirAll(assetsDir, 0700))
	id, _ := json.Marshal(map[string]string{"channel": trust.Channel, "pin": base64.StdEncoding.EncodeToString(der), "tag": active.Tag, "serial": "2"})
	must(t, os.WriteFile(filepath.Join(assetsDir, "desktop-v1.json"), id, 0600))
	state, _ := json.Marshal(selection{Active: active.Wire, Highest: active.Wire, Previous: old.Wire})
	must(t, os.WriteFile(filepath.Join(dir, "desktop.json"), state, 0600))
	mode := "offline"
	count := 0
	started := make(chan struct{}, 1)
	const list = `[{"tag_name":"v0.4.2","assets":[{"name":"AskSolver-desktop-win-x64.ticket"},{"name":"AskSolver-desktop-win-x64.zip","url":"https://not-allowed.invalid/"}]}]`
	transport := roundTrip(func(req *http.Request) (*http.Response, error) {
		count++
		switch req.URL.String() {
		case feed:
			switch mode {
			case "offline":
				return nil, errors.New("offline")
			case "redirect":
				r, _ := response("")
				r.StatusCode = 302
				r.Header.Set("Location", "https://not-allowed.invalid/")
				return r, nil
			case "empty":
				return response("[]")
			}
			return response(list)
		case assets + target.Tag + "/" + trust.Metadata:
			if mode == "unsigned" {
				return response(strings.Replace(target.Wire, "v0.4.2", "v0.4.3", 1))
			}
			return response(target.Wire)
		case assets + target.Tag + "/" + trust.ZIP:
			switch mode {
			case "corrupt":
				return response(strings.Repeat("x", len(data)))
			case "block":
				started <- struct{}{}
				<-req.Context().Done()
				return nil, req.Context().Err()
			}
			return response(data)
		}
		t.Errorf("unexpected request")
		return nil, errors.New("not allowed")
	})
	open := func() *Service {
		s := New(app)
		s.client = client(transport)
		return s
	}
	// Same release after a canceled trial is eligible only with a matching
	// high watermark. No implicit retry after failure/rollback.
	mode = "success"
	prior, e := discover(context.Background(), client(transport), &key.PublicKey, target, false, active.ZIPHash, false)
	must(t, e)
	if prior.Wire != "" {
		t.Fatal("replayed highest")
	}
	exact, e := discover(context.Background(), client(transport), &key.PublicKey, target, true, active.ZIPHash, false)
	must(t, e)
	if exact.Ticket != target {
		t.Fatal("lost canceled trial")
	}
	mode = "offline"
	count = 0
	u := open()
	if call(t, u, "disable", "", 200).Automatic {
		t.Fatal("automatic still on")
	}
	u.Close()
	u = open()
	defer u.Close()
	if call(t, u, "auto", "", 200).Automatic || count != 0 {
		t.Fatal("startup setting lost")
	}
	call(t, u, "check", "", 200)
	finish(t, u, "offline")
	call(t, u, "enable", "", 200)
	for _, tc := range []struct{ mode, phase string }{{"empty", "current"}, {"redirect", "invalid"}, {"unsigned", "invalid"}, {"corrupt", "available"}} {
		mode = tc.mode
		call(t, u, "check", "", 200)
		finish(t, u, tc.phase)
	}
	v := call(t, u, "status", "", 200)
	if v.Tag != target.Tag || v.Bytes != int64(len(data)) || v.Offer == "" {
		t.Fatal("unbound offer")
	}
	call(t, u, "download", "wrong", 409)
	call(t, u, "download", v.Offer, 200)
	if finish(t, u, "invalid").Pending != "" {
		t.Fatal("corrupt bytes queued")
	}
	mode = "block"
	call(t, u, "download", v.Offer, 200)
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("no request")
	}
	call(t, u, "cancel", "", 200)
	if finish(t, u, "canceled").Pending != "" {
		t.Fatal("canceled update queued")
	}
	mode = "success"
	call(t, u, "download", v.Offer, 200)
	if finish(t, u, "queued").Pending != "update" {
		t.Fatal("missing update")
	}
	saved, e := os.ReadFile(filepath.Join(u.dir, "ready", trust.ZIP))
	must(t, e)
	if string(saved) != data {
		t.Fatal("changed download")
	}
	call(t, u, "unqueue", "", 200)
	call(t, u, "rollback", "", 200)
	plan, e := queue.Load(u.dir)
	must(t, e)
	if plan.Target != old.ZIPHash || plan.From != active.ZIPHash {
		t.Fatal("wrong rollback")
	}
	call(t, u, "unqueue", "", 200)
	call(t, u, "check", "", 200)
	v = finish(t, u, "available")
	mode = "block"
	call(t, u, "download", v.Offer, 200)
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("not started")
	}
	done := make(chan struct{})
	go func() { defer close(done); u.Close() }()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("shutdown blocked")
	}
	entries, e := os.ReadDir(u.dir)
	must(t, e)
	if len(entries) != 0 {
		t.Fatal("leftover partials", entries)
	}
	unchanged, e := os.ReadFile(filepath.Join(dir, "desktop.json"))
	must(t, e)
	if !bytes.Equal(state, unchanged) {
		t.Fatal("updater changed the selected version")
	}
	t.Log("mock requests", count, "no network or production data")
}
