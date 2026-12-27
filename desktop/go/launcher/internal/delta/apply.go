//go:build windows && amd64

// Package delta reproduces the exact signed ZIP from changed compressed data
// and an installed desktop tree. It never runs code, writes an installed file,
// extracts a patch path or relaxes the launcher's full ZIP and tree checks.
package delta

import (
	"bufio"
	"compress/flate"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"

	"asksolver.local/launcher/internal/trust"
)

// A literal contains ZIP framing or changed compressed bytes. A reference
// names an unchanged file plus its exact input and DEFLATE lengths, both
// bounded by the signed release limits. Integers are little endian.
const magic = "ASDP0001"

const (
	end byte = iota
	literal
	reuse
)

type reference struct {
	Name             uint16
	Size, Compressed uint32
}

type source struct {
	ctx context.Context
	r   io.Reader
}

func (s source) Read(p []byte) (int, error) {
	if err := s.ctx.Err(); err != nil {
		return 0, err
	}
	return s.r.Read(p)
}

type budgetWriter struct {
	dst  io.Writer
	left int64
}

func (w *budgetWriter) Write(p []byte) (int, error) {
	if int64(len(p)) > w.left {
		return 0, trust.Invalid
	}
	n, err := w.dst.Write(p)
	w.left -= int64(n)
	if err == nil && n != len(p) {
		err = io.ErrShortWrite
	}
	return n, err
}

// Apply requires a signature- and content-verified patch. The caller owns a
// fresh, private output, and must discard it on any error. A changed local
// file or different Go DEFLATE result fails closed at the final ZIP digest.
func Apply(ctx context.Context, base string, patch io.Reader, dst io.Writer, target trust.Ticket) error {
	if target.ZIPSize < 1 || target.ZIPSize > trust.MaxZIP {
		return trust.Invalid
	}
	root, err := os.OpenRoot(base)
	if err != nil {
		return err
	}
	defer root.Close()
	r := bufio.NewReaderSize(source{ctx, patch}, 32<<10)
	var header [len(magic)]byte
	if _, err = io.ReadFull(r, header[:]); err != nil || string(header[:]) != magic {
		return errors.Join(trust.Invalid, err)
	}
	hash := sha256.New()
	// DEFLATE emits very short blocks. Buffer before the file and digest
	// so rebuilding a large CEF payload does not issue a syscall per block.
	sink := bufio.NewWriterSize(io.MultiWriter(dst, hash), 256<<10)
	out := &budgetWriter{sink, target.ZIPSize}
	buffer := make([]byte, 32<<10)
	writer, err := flate.NewWriter(io.Discard, flate.BestSpeed)
	if err != nil {
		return err
	}
	remaining := trust.MaxExpanded
	seen := make(map[string]bool)
	for i := 0; i <= 2*trust.MaxEntries+1; i++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		op, err := r.ReadByte()
		if err != nil {
			return errors.Join(trust.Invalid, err)
		}
		switch op {
		case end:
			_, err = r.ReadByte()
			if err != io.EOF || len(seen) == 0 || out.left != 0 {
				return trust.Invalid
			}
			if err = sink.Flush(); err != nil {
				return err
			}
			if hex.EncodeToString(hash.Sum(nil)) != target.ZIPHash {
				return trust.Invalid
			}
			return ctx.Err()
		case literal:
			var n uint32
			if binary.Read(r, binary.LittleEndian, &n) != nil || n == 0 || int64(n) > out.left {
				return trust.Invalid
			}
			count, err := io.CopyBuffer(out, io.LimitReader(r, int64(n)), buffer)
			if err != nil {
				return err
			}
			if count != int64(n) {
				return trust.Invalid
			}
		case reuse:
			var ref reference
			if binary.Read(r, binary.LittleEndian, &ref) != nil || ref.Name == 0 || ref.Name > trust.MaxName || ref.Size == 0 || int64(ref.Size) > remaining || ref.Compressed == 0 || int64(ref.Compressed) > out.left || len(seen) >= trust.MaxEntries {
				return trust.Invalid
			}
			nameBytes := buffer[:ref.Name]
			if _, err = io.ReadFull(r, nameBytes); err != nil {
				return errors.Join(trust.Invalid, err)
			}
			name := string(nameBytes)
			key := strings.ToLower(name)
			if !trust.LocalName(name) || seen[key] {
				return trust.Invalid
			}
			seen[key] = true
			remaining -= int64(ref.Size)
			chunk := &budgetWriter{out, int64(ref.Compressed)}
			writer.Reset(chunk)
			if err = compress(ctx, root, name, int64(ref.Size), writer, buffer); err != nil {
				return err
			}
			if chunk.left != 0 {
				return trust.Invalid
			}
		default:
			return trust.Invalid
		}
	}
	return trust.Invalid
}

func compress(ctx context.Context, root *os.Root, name string, size int64, dst *flate.Writer, buf []byte) error {
	path := filepath.FromSlash(name)
	st, err := root.Lstat(path)
	if err != nil {
		return err
	}
	if !st.Mode().IsRegular() || st.Size() != size || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return trust.Invalid
	}
	f, err := root.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	var file syscall.ByHandleFileInformation
	info, err := f.Stat()
	if err != nil || !os.SameFile(st, info) || syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &file) != nil || file.NumberOfLinks != 1 {
		return trust.Invalid
	}
	n, err := io.CopyBuffer(dst, io.LimitReader(source{ctx, f}, size+1), buf)
	if err = errors.Join(err, dst.Close()); err != nil {
		return err
	}
	if n != size {
		return trust.Invalid
	}
	return nil
}
