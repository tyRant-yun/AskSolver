//go:build windows && amd64

// Package queue hands one next-launch decision from the host to the starter.
// Only a completed, atomically renamed directory is visible to the reader.
package queue

import (
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"syscall"

	"asksolver.local/launcher/internal/trust"
)

// Plan is scoped to one confirmed installation. Neither field is a path.
type Plan struct {
	Action string
	From   string
	Target string
}

// Plain disallows following a reparse point in a managed location.
func Plain(path string, dir bool) error {
	st, e := os.Lstat(path)
	if e != nil {
		return e
	}
	if st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 || st.IsDir() != dir || !dir && !st.Mode().IsRegular() {
		return trust.Invalid
	}
	return nil
}

// Read reads only bounded local metadata.
func Read(path string, limit int64) ([]byte, error) {
	if err := Plain(path, false); err != nil {
		return nil, err
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, limit+1))
	if int64(len(b)) > limit {
		return nil, trust.Invalid
	}
	return b, err
}

// Load returns a zero Plan when nothing has been queued.
func Load(dir string) (Plan, error) {
	var p Plan
	if err := Plain(dir, true); errors.Is(err, os.ErrNotExist) {
		return p, nil
	} else if err != nil {
		return p, err
	}
	path := filepath.Join(dir, "ready")
	if err := Plain(path, true); errors.Is(err, os.ErrNotExist) {
		return p, nil
	} else if err != nil {
		return p, err
	}
	b, err := Read(filepath.Join(path, "plan.json"), 1024)
	if err != nil {
		return p, err
	}
	if json.Unmarshal(b, &p) != nil || p.From == "" || p.Target == "" || p.Action != "update" && p.Action != "rollback" {
		return Plan{}, trust.Invalid
	}
	return p, nil
}

// Publish commits the whole private staging directory or leaves it with its caller.
func Publish(dir, tmp string, p Plan) error {
	b, err := json.Marshal(p)
	if err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(tmp, "plan.json"), b, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(dir, "ready"))
}

// Remove detaches the intent before cleaning only the three owned files.
// Unrecognized files remain for manual inspection.
func Remove(dir string) error {
	path := filepath.Join(dir, "ready")
	if err := Plain(dir, true); err != nil {
		return err
	}
	if err := Plain(path, true); err != nil {
		return err
	}
	quarantine, err := os.MkdirTemp(dir, ".used-")
	if err != nil {
		return err
	}
	defer os.Remove(quarantine)
	moved := filepath.Join(quarantine, "finished")
	if err = os.Rename(path, moved); err != nil {
		return err
	}
	for _, name := range []string{trust.ZIP, trust.Metadata, "plan.json"} {
		full := filepath.Join(moved, name)
		if Plain(full, false) == nil {
			_ = os.Remove(full)
		}
	}
	_ = os.Remove(moved)
	return nil
}
