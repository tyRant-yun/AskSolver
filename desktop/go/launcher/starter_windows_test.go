//go:build windows && amd64 && !pack

package main

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"asksolver.local/launcher/internal/queue"
	"asksolver.local/launcher/internal/trust"
)

// Make a complete signed self-extracting envelope, without executing its
// contents. The selector below sees normal files, a real pin and real tickets.
func envelope(t *testing.T, key *rsa.PrivateKey, n int, starter, tag string) (string, release) {
	t.Helper()
	ticket := update(t, key, n)
	raw, err := os.ReadFile(ticket)
	must(t, err)
	zip, err := os.ReadFile(filepath.Join(filepath.Dir(ticket), zipName))
	must(t, err)
	lines := strings.Split(string(raw), "\n")[:9]
	lines[0], lines[2] = trust.ChannelFor(tag), tag
	lines[7] = fmt.Sprint(len(starter))
	lines[8] = fmt.Sprintf("%x", sha256.Sum256([]byte(starter)))
	body := strings.Join(lines, "\n")
	h := sha256.Sum256([]byte(body))
	signature, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, h[:])
	must(t, err)
	wire := body + "\n" + base64.StdEncoding.EncodeToString(signature)
	must(t, os.WriteFile(ticket, []byte(wire), 0600))
	r, err := authenticate(&key.PublicKey, wire)
	must(t, err)
	b := append([]byte(starter), zip...)
	b = append(b, wire...)
	b = binary.LittleEndian.AppendUint32(b, uint32(len(wire)))
	b = append(b, footer...)
	path := filepath.Join(filepath.Dir(ticket), "Setup.exe")
	must(t, os.WriteFile(path, b, 0600))
	return path, r
}

func TestStarterRefreshAndConsent(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 3072)
	must(t, err)
	der, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	must(t, err)
	old := pin
	pin = base64.StdEncoding.EncodeToString(der)
	defer func() { pin = old }()
	local := t.TempDir()
	root := filepath.Join(local, "AskSolver", "DesktopV1")
	installed := filepath.Join(root, "AskSolver.exe")
	s := installation{root: root, key: &key.PublicKey}
	var launched []byte
	warnings := 0
	open := func(path string, args ...string) error {
		launched = nil
		return run(context.Background(), nil, path, local, args, func(exe string, ready func() error) error {
			var e error
			launched, e = os.ReadFile(exe)
			must(t, e)
			return ready()
		}, func() { warnings++ })
	}
	first, _ := envelope(t, key, 1, "stub", "v0.4.0")
	must(t, open(first))
	starter := "verified-" + trust.PreviewChannel
	second, b := envelope(t, key, 2, starter, "v0.4.1")
	preview, c := envelope(t, key, 3, starter, "v0.4.2-preview.1")
	// Dragging an EXE is a data-only update. It must not change the launcher.
	must(t, open(installed, second))
	if !errors.Is(open(installed, preview), invalid) {
		t.Fatal("incompatible launcher accepted preview")
	}
	must(t, s.load())
	if s.Highest != b.Wire || s.Starter != "" {
		t.Fatal("changed replay fence")
	}
	must(t, os.WriteFile(installed, []byte("unrelated"), 0600))
	if !errors.Is(open(preview), invalid) {
		t.Fatal("unrecognized starter")
	}
	got, err := os.ReadFile(installed)
	must(t, err)
	if !bytes.Equal(got, []byte("unrelated")) {
		t.Fatal("overwrote unrelated file")
	}
	must(t, os.WriteFile(installed, []byte("stub"), 0600))
	must(t, open(second))
	must(t, s.load())
	if !queue.PreviewStarter(root, s.key, s.Starter) {
		t.Fatal("same release did not refresh")
	}
	dir := filepath.Join(root, "updates")
	must(t, os.Mkdir(dir, 0700))
	queuePreview := func() {
		path, _ := envelope(t, key, 3, starter, "v0.4.2-preview.1")
		must(t, os.Remove(path))
		must(t, queue.Publish(dir, filepath.Dir(path), queue.Plan{From: b.ZIPHash, Action: "update", Target: c.ZIPHash}))
	}
	queuePreview()
	must(t, open(installed))
	if warnings != 1 || string(launched) != "test-host-2" {
		t.Fatal("no opt-in", warnings, string(launched))
	}
	must(t, queue.SaveDelivery(dir, queue.Preferences{Preview: true}))
	queuePreview()
	must(t, open(installed))
	if warnings != 1 || string(launched) != "test-host-3" {
		t.Fatal("preview not applied")
	}
	must(t, s.load())
	if s.Active != c.Wire || s.Previous != b.Wire {
		t.Fatal("lost rollback")
	}
	fourth, d := envelope(t, key, 4, starter, "v0.4.2")
	must(t, open(fourth))
	must(t, s.load())
	if s.Active != d.Wire || s.Previous != c.Wire {
		t.Fatal("final did not supersede preview")
	}
	must(t, open(installed, "--rollback"))
	if string(launched) != "test-host-3" || !errors.Is(open(installed, fourth), replay) {
		t.Fatal("bad rollback fence")
	}
}
