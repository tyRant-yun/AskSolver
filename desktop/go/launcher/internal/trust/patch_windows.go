//go:build windows && amd64

package trust

import (
	"crypto/rsa"
	"crypto/sha256"
	"encoding/hex"
	"strings"
)

// ID identifies the exact signed ticket, including its channel and sequence.
func (t Ticket) ID() string {
	if t.Wire == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(t.Wire))
	return hex.EncodeToString(sum[:])
}

type Patch struct {
	Hash           string
	Size, Expanded int64
}

// PatchName uses a public release hash, never a local installation identifier.
func PatchName(current string) string {
	if !hashPattern.MatchString(current) {
		return ""
	}
	return "AskSolver-desktop-win-x64.from-" + current + ".delta"
}

// VerifyPatch authorizes only a transport optimization for an already
// verified release. The same key must authenticate both tickets.
func VerifyPatch(key *rsa.PublicKey, wire, current string, target Ticket) (Patch, error) {
	if len(wire) > MaxTicket || PatchName(current) == "" || target.Wire == "" || current == target.ZIPHash {
		return Patch{}, Invalid
	}
	a := strings.Split(wire, "\n")
	if len(a) != 7 || a[0] != Channel+"/delta/1" || a[1] != current || a[2] != target.ID() || !hashPattern.MatchString(a[4]) {
		return Patch{}, Invalid
	}
	p := Patch{Hash: a[4], Size: number(a[3], MaxZIP), Expanded: number(a[5], MaxExpanded)}
	if p.Size <= 0 || p.Size >= target.ZIPSize || p.Expanded <= 0 {
		return Patch{}, Invalid
	}
	if err := signature(key, a); err != nil {
		return Patch{}, err
	}
	return p, nil
}
