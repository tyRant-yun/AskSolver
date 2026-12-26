//go:build windows && amd64 && !pack

package main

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
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"asksolver.local/launcher/internal/queue"
)

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// No pre-existing keys or profiles. A freshly signed ZIP per attempt, with
// an independently constructed directory digest, drives the real selector.
func update(t *testing.T, key *rsa.PrivateKey, n int) string {
	t.Helper()
	dir := t.TempDir()
	data := fmt.Sprintf("test-host-%d", n)
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	w, err := z.Create("AskSolver.exe")
	must(t, err)
	_, err = w.Write([]byte(data))
	must(t, err)
	must(t, z.Close())
	inventory := fmt.Sprintf("F %x %d AskSolver.exe\n", sha256.Sum256([]byte(data)), len(data))
	body := fmt.Sprintf("%s\n%d\nv0.4.%d\n%s\n%d\n%x\n%x\n4\n%x", channel, n, n-1, strings.Repeat("b", 40), b.Len(), sha256.Sum256(b.Bytes()), sha256.Sum256([]byte(inventory)), sha256.Sum256([]byte("stub")))
	h := sha256.Sum256([]byte(body))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, h[:])
	must(t, err)
	ticket := filepath.Join(dir, ticketName)
	must(t, os.WriteFile(ticket, []byte(body+"\n"+base64.StdEncoding.EncodeToString(sig)), 0600))
	must(t, os.WriteFile(filepath.Join(dir, zipName), b.Bytes(), 0600))
	return ticket
}

func TestDesktopTransitions(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 3072)
	must(t, err)
	der, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	must(t, err)
	old := pin
	pin = base64.StdEncoding.EncodeToString(der)
	defer func() { pin = old }()
	local := t.TempDir()
	root := filepath.Join(local, "AskSolver", "DesktopV1")
	must(t, os.MkdirAll(filepath.Join(root, "versions"), 0700))
	starter := filepath.Join(root, "AskSolver.exe")
	must(t, os.WriteFile(starter, []byte("stub"), 0600))
	s := installation{root: root, key: &key.PublicKey}
	firstTicket := update(t, key, 1)
	first, err := offline(s.key, firstTicket)
	must(t, err)
	must(t, s.stage(context.Background(), nil, first))
	must(t, first.file.Close())
	var launched []string
	failures := map[string]error{}
	notices := 0
	executeFrom := func(entry string, args ...string) error {
		launched = nil
		return run(context.Background(), nil, entry, local, args, func(path string, ready func() error) error {
			data, err := os.ReadFile(path)
			must(t, err)
			launched = append(launched, string(data))
			if e := failures[string(data)]; e != nil {
				return e
			}
			return ready()
		}, func() { notices++ })
	}
	execute := func(args ...string) error { return executeFrom(starter, args...) }
	expect := func(want string) {
		t.Helper()
		if strings.Join(launched, ",") != want {
			t.Fatalf("launched %q expected %q", launched, want)
		}
	}
	must(t, execute())
	expect("test-host-1")
	lock, err := acquire(root)
	must(t, err)
	if !errors.Is(execute(), busy) {
		t.Fatal("second launch admitted")
	}
	expect("")
	must(t, lock.Close())
	second := update(t, key, 2)
	failures["test-host-2"] = canceled
	if !errors.Is(execute("--install", second), canceled) {
		t.Fatal("cancellation lost")
	}
	expect("test-host-2")
	must(t, execute())
	expect("test-host-1")
	delete(failures, "test-host-2")
	// Windows drag/drop passes one path. This is deliberately NOT executable:
	// the installed launcher must authenticate the overlay and never run it.
	wire, err := os.ReadFile(second)
	must(t, err)
	packed, err := os.ReadFile(filepath.Join(filepath.Dir(second), zipName))
	must(t, err)
	body := append([]byte("stub"), packed...)
	body = append(body, wire...)
	body = binary.LittleEndian.AppendUint32(body, uint32(len(wire)))
	body = append(body, []byte("ASDESK01")...)
	dropped := filepath.Join(t.TempDir(), "release.exe")
	body[0] ^= 1
	must(t, os.WriteFile(dropped, body, 0600))
	if !errors.Is(execute(dropped), invalid) {
		t.Fatal("unverified starter accepted")
	}
	expect("")
	body[0] ^= 1
	must(t, os.WriteFile(dropped, body, 0600))
	must(t, execute(dropped))
	expect("test-host-2")
	must(t, execute())
	expect("test-host-2")
	third := update(t, key, 3)
	failures["test-host-3"] = notReady
	must(t, execute("--install", third))
	expect("test-host-3,test-host-2")
	if notices != 1 {
		t.Fatal("missing fallback notice")
	}
	for _, path := range []string{second, third} {
		if !errors.Is(execute("--install", path), replay) {
			t.Fatal("replay accepted")
		}
		expect("")
	}
	must(t, execute("--rollback"))
	expect("test-host-1")
	must(t, execute())
	expect("test-host-1")
	// A newer update is allowed, but a body changed after signing must
	// never replace the active directory or advance the replay fence.
	fourth := update(t, key, 4)
	badZip := filepath.Join(filepath.Dir(fourth), zipName)
	zipBytes, err := os.ReadFile(badZip)
	must(t, err)
	zipBytes[0] ^= 1
	must(t, os.WriteFile(badZip, zipBytes, 0600))
	if !errors.Is(execute("--install", fourth), invalid) {
		t.Fatal("changed ZIP accepted")
	}
	expect("")
	zipBytes[0] ^= 1
	must(t, os.WriteFile(badZip, zipBytes, 0600))
	must(t, execute("--install", fourth))
	expect("test-host-4")
	must(t, s.load())
	damaged, err := authenticate(s.key, s.Active)
	must(t, err)
	must(t, os.WriteFile(filepath.Join(s.app(damaged), "AskSolver.exe"), []byte("changed"), 0600))
	must(t, execute("--install", fourth))
	expect("test-host-4")
	copies, err := filepath.Glob(filepath.Join(root, "versions", ".recovered-*", "original", "app", "AskSolver.exe"))
	must(t, err)
	if len(copies) != 1 {
		t.Fatal("repair did not preserve changed bytes")
	}
	must(t, s.load())
	r, err := authenticate(s.key, s.Active)
	must(t, err)
	must(t, os.WriteFile(filepath.Join(s.app(r), "injected.dll"), []byte("x"), 0600))
	must(t, execute())
	expect("test-host-1")
	if notices != 2 {
		t.Fatal("injected file not detected")
	}
	if !errors.Is(execute("--install", fourth), replay) {
		t.Fatal("reverted release accepted")
	}
	body, err = os.ReadFile(fourth)
	must(t, err)
	body[bytes.Index(body, []byte("v0.4.3"))+5] = '5'
	must(t, os.WriteFile(fourth, body, 0600))
	if !errors.Is(execute("--install", fourth), invalid) {
		t.Fatal("changed ticket accepted")
	}
	expect("")
	// Bridge handoff. A damaged download is rechecked at next launch,
	// then the previous version opens without a retry loop.
	dir := filepath.Join(root, "updates")
	must(t, os.Mkdir(dir, 0700))
	enqueue := func(n int, corrupt bool) {
		must(t, s.load())
		current, err := authenticate(s.key, s.Active)
		must(t, err)
		ticket := update(t, key, n)
		raw, err := os.ReadFile(ticket)
		must(t, err)
		next, err := authenticate(s.key, string(raw))
		must(t, err)
		if corrupt {
			must(t, os.WriteFile(filepath.Join(filepath.Dir(ticket), zipName), []byte("invalid"), 0600))
		}
		must(t, queue.Publish(dir, filepath.Dir(ticket), queue.Plan{Action: "update", From: current.ZIPHash, Target: next.ZIPHash}))
	}
	enqueue(5, true)
	must(t, execute())
	expect("test-host-1")
	if notices != 3 {
		t.Fatal("missing queue failure")
	}
	enqueue(5, false)
	must(t, execute())
	expect("test-host-5")
	must(t, s.load())
	current, err := authenticate(s.key, s.Active)
	must(t, err)
	previous, err := authenticate(s.key, s.Previous)
	must(t, err)
	pending, err := os.MkdirTemp(dir, ".rollback-")
	must(t, err)
	must(t, queue.Publish(dir, pending, queue.Plan{Action: "rollback", From: current.ZIPHash, Target: previous.ZIPHash}))
	must(t, execute())
	expect("test-host-1")
	plan, err := queue.Load(dir)
	must(t, err)
	if plan.Action != "" {
		t.Fatal("left replayable intent")
	}
	// After rollback the signed original must still repair the active
	// version without lowering the replay fence or selecting another build.
	must(t, s.load())
	beforeRepair := s.state
	if beforeRepair.Previous != "" || beforeRepair.Active != first.Wire || beforeRepair.Highest == first.Wire {
		t.Fatal("expected an older active release after rollback")
	}
	if !errors.Is(execute("--install", firstTicket), replay) {
		t.Fatal("accepted an older package for an intact tree")
	}
	expect("")
	must(t, os.WriteFile(filepath.Join(s.app(first.release), "AskSolver.exe"), []byte("damaged"), 0600))
	if !errors.Is(execute(), invalid) {
		t.Fatal("launched a damaged application")
	}
	expect("")
	must(t, execute("--install", firstTicket))
	expect("test-host-1")
	must(t, s.load())
	if s.state != beforeRepair {
		t.Fatal("repair changed the replay fence or selection")
	}
	if !errors.Is(execute("--install", second), replay) {
		t.Fatal("an unrelated older release was accepted after repair")
	}
	expect("")
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	attempt, err := offline(s.key, update(t, key, 6))
	must(t, err)
	must(t, s.load())
	if !errors.Is(s.stage(ctx, nil, attempt), context.Canceled) {
		t.Fatal("ignored installer cancellation")
	}
	must(t, attempt.file.Close())
	must(t, execute())
	expect("test-host-1")
	// A valid old installer is a second entry point, not permission to
	// select that installer's target if the active release is damaged.
	sixth := update(t, key, 6)
	must(t, execute("--install", sixth))
	expect("test-host-6")
	must(t, s.load())
	broken, err := authenticate(s.key, s.Active)
	must(t, err)
	must(t, os.WriteFile(filepath.Join(s.app(broken), "AskSolver.exe"), []byte("damaged"), 0600))
	must(t, executeFrom(dropped))
	expect("test-host-1")
	if notices != 4 || !errors.Is(execute("--install", sixth), replay) {
		t.Fatal("old installer bypassed normal fallback")
	}
}

func TestArchiveNames(t *testing.T) {
	for _, names := range [][]string{{"../escaped"}, {"C:/absolute"}, {"a:stream"}, {"a\\b"}, {"NUL.txt"}, {"aux .bin"}, {"lPt3.log"}, {"app."}, {"name", "Name"}, {"webview2loader.dll"}, {"data/"}} {
		var b bytes.Buffer
		z := zip.NewWriter(&b)
		for _, name := range names {
			_, err := z.Create(name)
			must(t, err)
		}
		must(t, z.Close())
		if extract(context.Background(), t.TempDir(), bytes.NewReader(b.Bytes()), int64(b.Len())) == nil {
			t.Fatal("unsafe ZIP", names)
		}
	}
}
