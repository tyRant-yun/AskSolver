//go:build windows && amd64

package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDiagnosticsIntegrityAndPrivacy(t *testing.T) {
	root := t.TempDir()
	write := func(name, s string) string {
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(s), 0600); err != nil {
			t.Fatal(err)
		}
		return fmt.Sprintf("%x", sha256.Sum256([]byte(s)))
	}
	hash := write("compact/solver/entry.py", "hello")
	pin := write("compact/manifest.json", `{"files":[{"path":"solver/entry.py","bytes":5,"sha256":"`+hash+`"}]}`)
	if !verifyInventory(t.Context(), root, "compact", "manifest.json", pin) {
		t.Fatal("valid inventory refused")
	}
	write("compact/solver/entry.py", "other")
	if verifyInventory(t.Context(), root, "compact", "manifest.json", pin) {
		t.Fatal("same-sized corruption")
	}
	write("outside", "hello")
	bad := write("compact/manifest.json", `{"files":[{"path":"../outside","bytes":5,"sha256":"`+hash+`"}]}`)
	if verifyInventory(t.Context(), root, "compact", "manifest.json", bad) {
		t.Fatal("traversal")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if verifyInventory(ctx, root, "compact", "manifest.json", bad) {
		t.Fatal("cancel")
	}
	if g := parseGPU("NVIDIA Test 10, 552.12, 8192, 4096\r\n"); len(g) != 1 || g[0].FreeMiB != 4096 {
		t.Fatal("valid GPU query")
	}
	for _, s := range []string{"C:/Users/private, 456, 10, 0", "NVIDIA, secret, 542, 5", "NVIDIA, 456.10, 10, 20"} {
		if len(parseGPU(s)) > 0 {
			t.Error("noncanonical GPU result")
		}
	}
	write("solver-build.json", `{"build":{"productVersion":"C:/Users/private"},"solver":{"resident":{"sourceCommit":"private_id"}}}`)
	write("dist/build.json", `{"productVersion":"2.0.1","productCommit":"`+strings.Repeat("2", 40)+`"}`)
	v := inspectFiles(t.Context(), root)
	if v.Version != "2.0.1" || v.Product != strings.Repeat("2", 40) {
		t.Error("running UI identity lost when solver metadata is invalid")
	}
	b, _ := json.Marshal(v)
	if strings.Contains(string(b), "private") {
		t.Error("leaked path or arbitrary metadata")
	}
}
