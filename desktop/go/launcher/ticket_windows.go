//go:build windows && amd64 && !pack

package main

import (
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// Set at build time. Never load trust anchors from the installation directory.
var pin string

const (
	footer     = "ASDESK01"
	zipName    = "AskSolver-desktop-win-x64.zip"
	ticketName = "AskSolver-desktop-win-x64.ticket"
)

var tagPattern = regexp.MustCompile("^v(0|[1-9][0-9]{0,7})[.](0|[1-9][0-9]{0,7})[.](0|[1-9][0-9]{0,7})$")
var commitPattern = regexp.MustCompile("^[a-f0-9]{40}$")

type release struct {
	wire, tag, zipHash, tree, starterHash string
	sequence, zipSize, starterSize        int64
}

func anchor() (*rsa.PublicKey, error) {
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
		return nil, invalid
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
func newer(tag, base string) bool {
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
	return false
}

func authenticate(key *rsa.PublicKey, wire string) (release, error) {
	if len(wire) > maxTicket {
		return release{}, invalid
	}
	a := strings.Split(wire, "\n")
	if len(a) != 10 || a[0] != channel || !commitPattern.MatchString(a[3]) || !hashPattern.MatchString(a[5]) || !hashPattern.MatchString(a[6]) || !hashPattern.MatchString(a[8]) {
		return release{}, invalid
	}
	r := release{wire: wire, tag: a[2], sequence: number(a[1], 999999999), zipSize: number(a[4], maxZIP), zipHash: a[5], tree: a[6], starterSize: number(a[7], 32<<20), starterHash: a[8]}
	if r.sequence == 0 || r.zipSize == 0 || r.starterSize == 0 || !(r.sequence == 1 && r.tag == "v0.4.0" || r.sequence > 1 && newer(r.tag, "v0.4.0")) {
		return release{}, invalid
	}
	sig, err := base64.StdEncoding.DecodeString(a[9])
	if err != nil || base64.StdEncoding.EncodeToString(sig) != a[9] {
		return release{}, invalid
	}
	h := sha256.Sum256([]byte(strings.Join(a[:9], "\n")))
	if err = rsa.VerifyPKCS1v15(key, crypto.SHA256, h[:], sig); err != nil {
		return release{}, errors.Join(invalid, err)
	}
	return r, nil
}
func smallFile(path string, limit int) ([]byte, error) {
	if err := plain(path, false); err != nil {
		return nil, err
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, int64(limit+1)))
	if len(b) > limit {
		return nil, invalid
	}
	return b, err
}

type payload struct {
	release
	file  *os.File
	start int64
}

func (p payload) zip() *io.SectionReader { return io.NewSectionReader(p.file, p.start, p.zipSize) }

// The file remains open until the caller has staged both sections.
// [starter][ZIP][signed ticket][uint32 LE ticket bytes][ASDESK01]
func embedded(key *rsa.PublicKey, f *os.File) (payload, error) {
	st, err := f.Stat()
	if err != nil {
		return payload{}, err
	}
	var tail [12]byte
	if st.Size() < 12 || st.Size() > maxZIP+(32<<20)+maxTicket+12 {
		return payload{}, invalid
	}
	if _, err = f.ReadAt(tail[:], st.Size()-12); err != nil || string(tail[4:]) != footer {
		return payload{}, invalid
	}
	size := int64(binary.LittleEndian.Uint32(tail[:]))
	if size <= 0 || size > maxTicket {
		return payload{}, invalid
	}
	wire := make([]byte, size)
	off := st.Size() - 12 - size
	if _, err = f.ReadAt(wire, off); err != nil {
		return payload{}, invalid
	}
	r, err := authenticate(key, string(wire))
	if err != nil || r.starterSize+r.zipSize != off {
		return payload{}, invalid
	}
	h, err := digest(io.NewSectionReader(f, 0, r.starterSize))
	if err != nil || h != r.starterHash {
		return payload{}, invalid
	}
	return payload{r, f, r.starterSize}, nil
}

func offline(key *rsa.PublicKey, ticket string) (payload, error) {
	if filepath.Base(ticket) != ticketName || !filepath.IsAbs(ticket) {
		return payload{}, invalid
	}
	b, err := smallFile(ticket, maxTicket)
	if err != nil {
		return payload{}, err
	}
	r, err := authenticate(key, string(b))
	if err != nil {
		return payload{}, err
	}
	name := filepath.Join(filepath.Dir(ticket), zipName)
	if err = plain(name, false); err != nil {
		return payload{}, err
	}
	f, err := os.Open(name)
	if err != nil {
		return payload{}, err
	}
	st, err := f.Stat()
	if err != nil || st.Size() != r.zipSize {
		f.Close()
		return payload{}, invalid
	}
	return payload{r, f, 0}, nil
}

// Read the downloaded executable as data using the already installed pin.
// Never execute an update supplied on the command line.
func localUpdate(key *rsa.PublicKey, path string) (payload, error) {
	if !filepath.IsAbs(path) || len(filepath.VolumeName(path)) != 2 {
		return payload{}, invalid
	}
	if !strings.EqualFold(filepath.Ext(path), ".exe") {
		return offline(key, path)
	}
	if err := plain(path, false); err != nil {
		return payload{}, err
	}
	f, err := os.Open(path)
	if err != nil {
		return payload{}, err
	}
	p, err := embedded(key, f)
	if err != nil {
		f.Close()
		return payload{}, err
	}
	return p, nil
}
