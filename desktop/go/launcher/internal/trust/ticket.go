// Package trust verifies the DesktopV1 release wire format independently of
// transports and installation state. Both updater and starter use this parser.
package trust

import (
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"regexp"
	"strconv"
	"strings"
)

const (
	Channel              = "asksolver/tyRant-yun/AskSolver/win-x64/desktop/1"
	PreviewChannel       = Channel + "/preview/1"
	MaxZIP         int64 = 1800 << 20
	MaxTicket            = 8192
	ZIP                  = "AskSolver-desktop-win-x64.zip"
	Metadata             = "AskSolver-desktop-win-x64.ticket"
)

var Invalid = errors.New("invalid desktop release")
var hashPattern = regexp.MustCompile("^[0-9a-f]{64}$")
var tagPattern = regexp.MustCompile("^v(0|[1-9][0-9]{0,7})[.](0|[1-9][0-9]{0,7})[.](0|[1-9][0-9]{0,7})(-preview[.]([1-9][0-9]{0,7}))?$")
var commitPattern = regexp.MustCompile("^[a-f0-9]{40}$")

// Ticket binds one signed full archive to its release identity.
type Ticket struct {
	Wire, Tag, ZIPHash, Tree, StarterHash string
	Sequence, ZIPSize, StarterSize        int64
}

// PublicKey parses a build-time SPKI pin.
func PublicKey(pin string) (*rsa.PublicKey, error) {
	der, err := base64.StdEncoding.DecodeString(pin)
	if err != nil {
		return nil, err
	}
	pub, err := x509.ParsePKIXPublicKey(der)
	if err != nil {
		return nil, err
	}
	key, ok := pub.(*rsa.PublicKey)
	if !ok || key.N.BitLen() < 3072 || key.N.BitLen() > 8192 {
		return nil, Invalid
	}
	return key, nil
}

func number(raw string, limit int64) int64 {
	n, e := strconv.ParseInt(raw, 10, 64)
	if e != nil || n <= 0 || n > limit || strconv.FormatInt(n, 10) != raw {
		return 0
	}
	return n
}

// ValidDigest reports whether s is a canonical request or artifact digest.
func ValidDigest(s string) bool { return hashPattern.MatchString(s) }

// ChannelFor maps canonical release tags to their signed protocol. Never
// infer eligibility from a repository's mutable prerelease flag alone.
func ChannelFor(tag string) string {
	m := tagPattern.FindStringSubmatch(tag)
	if m == nil {
		return ""
	}
	if m[4] != "" {
		return PreviewChannel
	}
	return Channel
}

// Newer orders numbered previews before the final release of the same
// version. Both channels share one strictly increasing replay fence.
func Newer(tag, base string) bool {
	a, b := tagPattern.FindStringSubmatch(tag), tagPattern.FindStringSubmatch(base)
	if a == nil || b == nil {
		return false
	}
	for i := 1; i <= 3; i++ {
		x, _ := strconv.Atoi(a[i])
		y, _ := strconv.Atoi(b[i])
		if x != y {
			return x > y
		}
	}
	if a[4] == "" || b[4] == "" {
		return a[4] == "" && b[4] != ""
	}
	x, _ := strconv.Atoi(a[5])
	y, _ := strconv.Atoi(b[5])
	return x > y
}

// Verify checks canonical encoding, Channel, version, budgets and signature.
func Verify(key *rsa.PublicKey, wire string) (Ticket, error) {
	if len(wire) > MaxTicket {
		return Ticket{}, Invalid
	}
	a := strings.Split(wire, "\n")
	if len(a) != 10 || a[0] == "" || a[0] != ChannelFor(a[2]) || !commitPattern.MatchString(a[3]) || !hashPattern.MatchString(a[5]) || !hashPattern.MatchString(a[6]) || !hashPattern.MatchString(a[8]) {
		return Ticket{}, Invalid
	}
	r := Ticket{Wire: wire, Tag: a[2], Sequence: number(a[1], 999999999), ZIPSize: number(a[4], MaxZIP), ZIPHash: a[5], Tree: a[6], StarterSize: number(a[7], 32<<20), StarterHash: a[8]}
	if r.Sequence == 0 || r.ZIPSize == 0 || r.StarterSize == 0 || !(r.Sequence == 1 && r.Tag == "v0.4.0" || r.Sequence > 1 && Newer(r.Tag, "v0.4.0")) {
		return Ticket{}, Invalid
	}
	if err := signature(key, a); err != nil {
		return Ticket{}, err
	}
	return r, nil
}

func signature(key *rsa.PublicKey, fields []string) error {
	encoded := fields[len(fields)-1]
	sig, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || base64.StdEncoding.EncodeToString(sig) != encoded {
		return Invalid
	}
	h := sha256.Sum256([]byte(strings.Join(fields[:len(fields)-1], "\n")))
	if err = rsa.VerifyPKCS1v15(key, crypto.SHA256, h[:], sig); err != nil {
		return errors.Join(Invalid, err)
	}
	return nil
}
