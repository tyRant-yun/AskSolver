//go:build windows && amd64 && !pack

package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"

	"asksolver.local/launcher/internal/queue"
	"asksolver.local/launcher/internal/trust"
)

// installStarter runs only inside a directly opened, verified self-installer.
// Downloads, dropped EXEs and ticket files never replace the entry point.
// Older installations did not remember their starter. Only replace a file
// that a known signed ticket can positively identify.
func (s *installation) installStarter(p payload) (string, error) {
	if p.start != p.StarterSize {
		return "", invalid
	}
	if queue.PreviewStarter(s.root, s.key, s.Starter) {
		return s.Starter, nil
	}
	path := filepath.Join(s.root, "AskSolver.exe")
	known := false
	raw, err := queue.Read(path, 32<<20)
	switch {
	case err == nil:
		hash := sha256.Sum256(raw)
		id := hex.EncodeToString(hash[:])
		if id == p.StarterHash && int64(len(raw)) == p.StarterSize && bytes.Contains(raw, []byte(trust.PreviewChannel)) {
			return p.Wire, nil
		}
		for _, wire := range []string{s.Starter, s.Active, s.Previous, s.Highest} {
			t, e := authenticate(s.key, wire)
			if e == nil && t.StarterHash == id && t.StarterSize == int64(len(raw)) {
				known = true
				break
			}
		}
		if !known {
			return "", nil
		}
	case !errors.Is(err, os.ErrNotExist):
		return "", err
	}
	data, err := io.ReadAll(io.NewSectionReader(p.file, 0, p.StarterSize))
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(data)
	if int64(len(data)) != p.StarterSize || hex.EncodeToString(sum[:]) != p.StarterHash {
		return "", invalid
	}
	capable := bytes.Contains(data, []byte(trust.PreviewChannel))
	if !capable && trust.ChannelFor(p.Tag) == trust.PreviewChannel {
		return "", invalid
	}
	if known && !capable {
		return "", nil
	}
	if err = replace(path, bytes.NewReader(data), known); err != nil {
		return "", err
	}
	if capable {
		return p.Wire, nil
	}
	return "", nil
}
