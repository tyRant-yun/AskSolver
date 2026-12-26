//go:build windows && amd64 && !pack

package main

import (
	"crypto/rsa"
	"encoding/binary"
	"io"
	"os"
	"path/filepath"
	"strings"

	"asksolver.local/launcher/internal/trust"
)

var pin string

const (
	footer     = "ASDESK01"
	zipName    = trust.ZIP
	ticketName = trust.Metadata
)

type release = trust.Ticket

func authenticate(key *rsa.PublicKey, wire string) (release, error) { return trust.Verify(key, wire) }
func anchor() (*rsa.PublicKey, error)                               { return trust.PublicKey(pin) }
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

func (p payload) zip() *io.SectionReader { return io.NewSectionReader(p.file, p.start, p.ZIPSize) }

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
	if err != nil || r.StarterSize+r.ZIPSize != off {
		return payload{}, invalid
	}
	h, err := digest(io.NewSectionReader(f, 0, r.StarterSize))
	if err != nil || h != r.StarterHash {
		return payload{}, invalid
	}
	return payload{r, f, r.StarterSize}, nil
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
	if err != nil || st.Size() != r.ZIPSize {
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
