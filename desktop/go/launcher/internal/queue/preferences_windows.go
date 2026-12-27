//go:build windows && amd64

package queue

import (
	"bytes"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"time"

	"asksolver.local/launcher/internal/trust"
)

// Preferences are local delivery choices, never release authorization. Only
// a signed offer's digest may be skipped. Dates are Unix milliseconds.
type Preferences struct {
	Preview bool   `json:"preview"`
	Skip    string `json:"skip,omitempty"`
	Later   int64  `json:"later,omitempty"`
}

func (p Preferences) valid() bool {
	return (p.Skip == "" || trust.ValidDigest(p.Skip)) && p.Later >= 0 && p.Later <= 253402300799999
}

const prefsName = "delivery-v1.json"

// Delivery defaults to the stable channel. Corrupt settings never opt in.
func Delivery(dir string) (Preferences, error) {
	var p Preferences
	if err := Plain(dir, true); err != nil {
		return p, err
	}
	b, err := Read(filepath.Join(dir, prefsName), 1024)
	if errors.Is(err, os.ErrNotExist) {
		return p, nil
	}
	if err != nil {
		return p, err
	}
	// Require our canonical shape, including the preview key. A duplicate
	// property, unknown option or truncated record must not imply consent.
	if json.Unmarshal(b, &p) != nil || !p.valid() {
		return Preferences{}, trust.Invalid
	}
	expected, err := json.Marshal(p)
	if err != nil || !bytes.Equal(expected, bytes.TrimSpace(b)) {
		return Preferences{}, trust.Invalid
	}
	return p, nil
}

// SaveDelivery is serialized by the update service. Never write through a
// link or expose a partially written preference to the next launch.
func SaveDelivery(dir string, p Preferences) error {
	if !p.valid() || Plain(dir, true) != nil {
		return trust.Invalid
	}
	path := filepath.Join(dir, prefsName)
	if e := Plain(path, false); e != nil && !errors.Is(e, os.ErrNotExist) {
		return e
	}
	f, err := os.CreateTemp(dir, ".delivery-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(p)
	if err == nil {
		err = f.Sync()
	}
	if err = errors.Join(err, f.Close()); err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}

// RecoverDelivery moves a damaged local file out of the way on explicit
// request. An unknown directory or link is never followed or replaced.
func RecoverDelivery(dir string) error {
	if err := Plain(dir, true); err != nil {
		return err
	}
	path := filepath.Join(dir, prefsName)
	if err := Plain(path, false); err != nil {
		return err
	}
	if _, err := Delivery(dir); err == nil {
		return trust.Invalid
	}
	backup, err := os.MkdirTemp(dir, ".preferences-")
	if err != nil {
		return err
	}
	if err = os.Rename(path, filepath.Join(backup, prefsName)); err != nil {
		_ = os.Remove(backup)
	}
	return err
}

// PreviewStarter verifies the exact installed entry point, which can be older
// than the current app. A host-only upgrade cannot teach an old starter how to
// authenticate preview tickets. Only a signed, recognisable starter qualifies.
func PreviewStarter(root string, key *rsa.PublicKey, wire string) bool {
	ticket, e := trust.Verify(key, wire)
	if e != nil {
		return false
	}
	raw, e := Read(filepath.Join(root, "AskSolver.exe"), ticket.StarterSize)
	if e != nil || int64(len(raw)) != ticket.StarterSize || !bytes.Contains(raw, []byte(trust.PreviewChannel)) {
		return false
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:]) == ticket.StarterHash
}

// Snoozed treats implausible timestamps after a clock change as expired.
func (p Preferences) Snoozed(now time.Time) bool {
	return p.Later > now.UnixMilli() && p.Later <= now.Add(24*time.Hour).UnixMilli()
}
