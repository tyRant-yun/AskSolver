//go:build windows && amd64

package updates

import (
	"archive/zip"
	"bytes"
	"compress/flate"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"asksolver.local/launcher/internal/delta"
	"asksolver.local/launcher/internal/space"
	"asksolver.local/launcher/internal/trust"
)

func signedPatch(t *testing.T, key *rsa.PrivateKey, old string, next trust.Ticket, data []byte, expanded int64) string {
	body := fmt.Sprintf("%s/delta/1\n%s\n%s\n%d\n%x\n%d", trust.Channel, old, next.ID(), len(data), sha256.Sum256(data), expanded)
	h := sha256.Sum256([]byte(body))
	sig, e := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, h[:])
	must(t, e)
	return body + "\n" + base64.StdEncoding.EncodeToString(sig)
}

func TestSignedDesktopDelta(t *testing.T) {
	key, e := rsa.GenerateKey(rand.Reader, 3072)
	must(t, e)
	der, e := x509.MarshalPKIXPublicKey(&key.PublicKey)
	must(t, e)
	stable := make([]byte, 256<<10)
	_, e = rand.Read(stable)
	must(t, e)
	archive := func(ui string) (*os.File, string) {
		f, e := os.CreateTemp(t.TempDir(), "bundle")
		must(t, e)
		t.Cleanup(func() { f.Close() })
		zw := zip.NewWriter(f)
		zw.RegisterCompressor(zip.Deflate, func(w io.Writer) (io.WriteCloser, error) { return flate.NewWriter(w, flate.BestSpeed) })
		for _, entry := range []struct{ name, body string }{{"window.dll", string(stable)}, {"AskSolver.exe", ui}} {
			w, e := zw.Create(entry.name)
			must(t, e)
			_, e = io.WriteString(w, entry.body)
			must(t, e)
		}
		must(t, zw.Close())
		raw, e := os.ReadFile(f.Name())
		must(t, e)
		return f, string(raw)
	}
	old, prior := archive("old")
	next, data := archive("new")
	active := fakeTicket(t, key, 1, prior)
	target := fakeTicket(t, key, 2, data)
	var output bytes.Buffer
	stats, e := delta.Build(t.Context(), old, next, &output)
	must(t, e)
	proof := signedPatch(t, key, active.ZIPHash, target, output.Bytes(), stats.Expanded)
	name := trust.PatchName(active.ZIPHash)
	for _, tc := range []string{"exact", "wrong-signature", "wrong-release", "missing-asset", "changed-base", "tampered", "resume", "no-space", "low-on-stage", "retained-full"} {
		t.Run(tc, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "AskSolver", "DesktopV1")
			app := filepath.Join(dir, "versions", active.ZIPHash, "app")
			assetsDir := filepath.Join(app, "dist", "assets")
			must(t, os.MkdirAll(assetsDir, 0700))
			id, _ := json.Marshal(map[string]string{"channel": trust.Channel, "pin": base64.StdEncoding.EncodeToString(der), "tag": active.Tag, "serial": "1"})
			must(t, os.WriteFile(filepath.Join(assetsDir, "desktop-v1.json"), id, 0600))
			original := bytes.Clone(stable)
			if tc == "changed-base" {
				original[10] ^= 1
			}
			local := filepath.Join(app, "window.dll")
			must(t, os.WriteFile(local, original, 0600))
			state, _ := json.Marshal(selection{Active: active.Wire, Highest: active.Wire})
			must(t, os.WriteFile(filepath.Join(dir, "desktop.json"), state, 0600))
			listing := fmt.Sprintf(`[{"tag_name":"%s","assets":[{"name":"%s"},{"name":"%s"},{"name":"%s"},{"name":"%s.ticket"}]}]`, target.Tag, trust.Metadata, trust.ZIP, name, name)
			full, diff := 0, 0
			transport := roundTrip(func(req *http.Request) (*http.Response, error) {
				switch req.URL.String() {
				case feed:
					return response(listing)
				case assets + target.Tag + "/" + trust.Metadata:
					return response(target.Wire)
				case assets + target.Tag + "/" + name + ".ticket":
					switch tc {
					case "wrong-signature":
						return response(proof + "a")
					case "wrong-release":
						return response(signedPatch(t, key, active.ZIPHash, active, output.Bytes(), stats.Expanded))
					}
					return response(proof)
				case assets + target.Tag + "/" + name:
					diff++
					switch tc {
					case "missing-asset":
						r, _ := response("")
						r.StatusCode = 404
						return r, nil
					case "tampered":
						return response(strings.Repeat("!", output.Len()))
					case "resume":
						if diff == 1 {
							return response(output.String()[:25])
						}
						if req.Header.Get("Range") != "bytes=25-" {
							t.Error("no delta range")
						}
						return fragment(output.String()[25:], 25, output.Len()), nil
					}
					return response(output.String())
				case assets + target.Tag + "/" + trust.ZIP:
					full++
					return response(data)
				}
				t.Errorf("unexpected URL %q", req.URL)
				return nil, trust.Invalid
			})
			admissions := 0
			completed := ""
			u := NewManaged(app, func(ctx context.Context, cancel context.CancelFunc, remaining func() int64) (func(string), error) {
				admissions++
				if tc == "exact" && remaining() != target.ZIPSize+stats.Bytes {
					t.Errorf("wrong initial grant %d", remaining())
				}
				return func(phase string) {
					completed = phase
					if phase == "queued" {
						if remaining() != 0 {
							t.Errorf("leaked space %d", remaining())
						}
						if _, err := os.Stat(filepath.Join(dir, "updates", "ready", trust.ZIP)); err != nil {
							t.Error("released before publish", err)
						}
					}
				}, nil
			})
			defer u.Close()
			u.client = client(transport)
			if tc == "retained-full" {
				must(t, os.WriteFile(filepath.Join(u.dir, fullAsset(target).partial()), []byte(data), 0600))
			}
			call(t, u, "check", "", 200)
			offered := finish(t, u, "available")
			fallback := tc == "missing-asset" || tc == "changed-base" || tc == "tampered"
			useFull := tc == "wrong-signature" || tc == "wrong-release" || tc == "retained-full"
			if offered.Delta == useFull || !useFull && offered.Bytes != stats.Bytes || offered.FullBytes != target.ZIPSize {
				t.Fatal("proposal", offered)
			}
			if tc == "no-space" || tc == "low-on-stage" {
				u.spaceCheck = func(_ string, n int64) error {
					if tc == "low-on-stage" && n != stats.Expanded {
						return nil
					}
					return &space.Shortage{Need: n, Available: 7}
				}
				call(t, u, "download", offered.Offer, 200)
				denied := finish(t, u, "space")
				if denied.Pending != "" || denied.Need <= 7 || denied.Available != 7 || full != 0 || tc == "no-space" && diff != 0 {
					t.Fatal(denied)
				}
				u.spaceCheck = nil
			}
			call(t, u, "download", offered.Offer, 200)
			if tc == "resume" {
				v := finish(t, u, "offline")
				if v.Received != 25 || !v.Delta || v.Pending != "" {
					t.Fatal(v)
				}
				u.Close()
				u = New(app)
				defer u.Close()
				u.client = client(transport)
				call(t, u, "check", "", 200)
				v = finish(t, u, "available")
				if v.Received != 25 {
					t.Fatal("restart lost partial")
				}
				call(t, u, "download", v.Offer, 200)
			}
			done := finish(t, u, "queued")
			if done.Pending != "update" || done.Fallback != fallback {
				t.Fatal(done)
			}
			wantDiff, wantFull := 1, 0
			if useFull {
				wantDiff = 0
			}
			if (useFull || fallback) && tc != "retained-full" {
				wantFull = 1
			}
			if tc == "resume" {
				wantDiff = 2
			}
			if diff != wantDiff || full != wantFull {
				t.Fatalf("downloads delta=%d full=%d", diff, full)
			}
			for path, want := range map[string]string{filepath.Join(u.dir, "ready", trust.ZIP): data, filepath.Join(u.dir, "ready", trust.Metadata): target.Wire, local: string(original), filepath.Join(dir, "desktop.json"): string(state)} {
				b, e := os.ReadFile(path)
				must(t, e)
				if string(b) != want {
					t.Fatal("wrong data at", filepath.Base(path))
				}
			}
			if tc == "exact" && (admissions != 1 || completed != "queued") {
				t.Fatal("admission or completion missing")
			}
			call(t, u, "unqueue", "", 200)
			files, e := os.ReadDir(u.dir)
			must(t, e)
			if len(files) != 0 {
				t.Fatal("retained unowned update files", files)
			}
		})
	}
}
