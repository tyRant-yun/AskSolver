//go:build windows && amd64

package updates

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"asksolver.local/launcher/internal/queue"
	"asksolver.local/launcher/internal/trust"
)

func TestSignedDeliveryPreferences(t *testing.T) {
	key, e := rsa.GenerateKey(rand.Reader, 3072)
	must(t, e)
	der, e := x509.MarshalPKIXPublicKey(&key.PublicKey)
	must(t, e)
	old := fakeTicket(t, key, 1, "old")
	starter := "entry-" + trust.PreviewChannel
	sign := func(protocol, tag string, n int) string {
		body := fmt.Sprintf("%s\n%d\n%s\n%s\n3\n%x\n%x\n%d\n%x", protocol, n, tag, strings.Repeat("2", 40), sha256.Sum256([]byte(tag)), sha256.Sum256([]byte("tree")), len(starter), sha256.Sum256([]byte(starter)))
		h := sha256.Sum256([]byte(body))
		sig, e := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, h[:])
		must(t, e)
		return body + "\n" + base64.StdEncoding.EncodeToString(sig)
	}
	current := sign(trust.Channel, "v0.4.1", 2)
	active, e := trust.Verify(&key.PublicKey, current)
	must(t, e)
	preview := "v0.4.2-preview.1"
	signed := sign(trust.PreviewChannel, preview, 3)
	if _, e = trust.Verify(&key.PublicKey, sign(trust.Channel, preview, 3)); e == nil {
		t.Fatal("wrong preview protocol")
	}
	if _, e = trust.Verify(&key.PublicKey, sign(trust.PreviewChannel, "v0.4.2", 4)); e == nil {
		t.Fatal("wrong stable protocol")
	}
	dir := filepath.Join(t.TempDir(), "AskSolver", "DesktopV1")
	app := filepath.Join(dir, "versions", active.ZIPHash, "app")
	assetsDir := filepath.Join(app, "dist", "assets")
	must(t, os.MkdirAll(assetsDir, 0700))
	id, _ := json.Marshal(map[string]string{"channel": trust.Channel, "pin": base64.StdEncoding.EncodeToString(der), "tag": active.Tag, "serial": "2"})
	must(t, os.WriteFile(filepath.Join(assetsDir, "desktop-v1.json"), id, 0600))
	state, _ := json.Marshal(selection{Active: current, Highest: current, Previous: old.Wire, Starter: current})
	must(t, os.WriteFile(filepath.Join(dir, "desktop.json"), state, 0600))
	file := filepath.Join(dir, "AskSolver.exe")
	must(t, os.WriteFile(file, []byte("old"), 0600))
	requests := 0
	listed := func(tag string, pre bool) string {
		return fmt.Sprintf(`{"tag_name":"%s","prerelease":%v,"assets":[{"name":"%s"},{"name":"%s"}]}`, tag, pre, trust.Metadata, trust.ZIP)
	}
	rows := listed(preview, true)
	open := func() *Service {
		u := New(app)
		u.client = client(roundTrip(func(r *http.Request) (*http.Response, error) {
			requests++
			switch r.URL.String() {
			case feed:
				return response("[" + rows + "]")
			case assets + preview + "/" + trust.Metadata:
				return response(signed)
			case assets + "v0.4.2/" + trust.Metadata:
				return response(sign(trust.Channel, "v0.4.2", 4))
			}
			t.Error("unexpected asset")
			return nil, trust.Invalid
		}))
		return u
	}
	u := open()
	call(t, u, "preview", "", 409)
	call(t, u, "auto", "", 200)
	finish(t, u, "current")
	if requests != 1 {
		t.Fatal("preview fetched with legacy starter")
	}
	u.Close()
	must(t, os.WriteFile(file, []byte(starter), 0600))
	u = open()
	call(t, u, "check", "", 200)
	finish(t, u, "current")
	if !call(t, u, "preview", "", 200).Preview {
		t.Fatal("not opted in")
	}
	call(t, u, "check", "", 200)
	v := finish(t, u, "available")
	if v.Tag != preview || v.Skipped {
		t.Fatal(v)
	}
	call(t, u, "skip", "stale", 409)
	if !call(t, u, "skip", v.Offer, 200).Skipped {
		t.Fatal("skip")
	}
	u.Close()
	u = open()
	call(t, u, "auto", "", 200)
	v = finish(t, u, "available")
	if !v.Skipped || !v.Preview {
		t.Fatal("lost skip")
	}
	call(t, u, "unskip", v.Offer, 200)
	v = call(t, u, "later", v.Offer, 200)
	if v.Later < time.Now().Add(23*time.Hour).UnixMilli() {
		t.Fatal(v)
	}
	u.Close()
	u = open()
	before := requests
	if call(t, u, "auto", "", 200).Phase != "idle" || requests != before {
		t.Fatal("snoozed request")
	}
	call(t, u, "check", "", 200)
	v = finish(t, u, "available")
	if v.Skipped || v.Offer == "" {
		t.Fatal("manual override lost")
	}
	call(t, u, "now", "", 200)
	call(t, u, "skip", v.Offer, 200)
	rows += "," + listed("v0.4.2", false)
	call(t, u, "check", "", 200)
	v = finish(t, u, "available")
	if v.Tag != "v0.4.2" || v.Skipped {
		t.Fatal("skipped a different signed version", v)
	}
	call(t, u, "stable", "", 200)
	call(t, u, "download", v.Offer, 409)
	u.Close()
	prefs, e := queue.Delivery(filepath.Join(dir, "updates"))
	must(t, e)
	if prefs.Preview || prefs.Later != 0 {
		t.Fatal(prefs)
	}
	rows = listed(preview, false)
	u = open()
	call(t, u, "auto", "", 200)
	finish(t, u, "current")
	u.Close()
	damaged := []byte(`{"preview":false,"preview":true}`)
	path := filepath.Join(dir, "updates", "delivery-v1.json")
	must(t, os.WriteFile(path, damaged, 0600))
	u = open()
	defer u.Close()
	before = requests
	v = call(t, u, "auto", "", 200)
	if !v.SettingsIssue || v.Preview || requests != before {
		t.Fatal("damaged record enabled network or preview")
	}
	call(t, u, "preview", "", 409)
	call(t, u, "later", "", 400)
	v = call(t, u, "reset", "", 200)
	if v.SettingsIssue || v.Preview {
		t.Fatal(v)
	}
	backups, e := filepath.Glob(filepath.Join(dir, "updates", ".preferences-*", "delivery-v1.json"))
	must(t, e)
	if len(backups) != 1 {
		t.Fatal(backups)
	}
	raw, e := os.ReadFile(backups[0])
	must(t, e)
	if string(raw) != string(damaged) {
		t.Fatal("lost damaged file")
	}
}
