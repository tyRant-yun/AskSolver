//go:build windows && amd64

package delta

import (
	"archive/zip"
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"io"
	"math"
	"os"

	"asksolver.local/launcher/internal/trust"
)

// Stats records measured payload reuse, excluding ZIP framing.
type Stats struct {
	Bytes       int64
	Expanded    int64
	ReusedBytes int64
	ReusedFiles int
}

// Useful compares actual wire sizes, including the bounded patch ticket.
// Avoid a second request and recompression for a marginal reduction.
func Useful(patch, full int64) bool {
	return patch > 0 && patch <= trust.MaxZIP && full > 0 && full <= trust.MaxZIP && patch+trust.MaxTicket < full-full/8
}

func index(f *os.File) (*zip.Reader, int64, int64, error) {
	st, err := f.Stat()
	if err != nil {
		return nil, 0, 0, err
	}
	if !st.Mode().IsRegular() || st.Size() < 1 || st.Size() > trust.MaxZIP {
		return nil, 0, 0, trust.Invalid
	}
	r, expanded, err := trust.Contents(f, st.Size())
	return r, st.Size(), expanded, err
}

func rawHash(ctx context.Context, z *zip.File, buf []byte) ([32]byte, error) {
	var sum [32]byte
	r, err := z.OpenRaw()
	if err != nil {
		return sum, err
	}
	h := sha256.New()
	n, err := io.CopyBuffer(h, source{ctx, r}, buf)
	if err != nil || uint64(n) != z.CompressedSize64 {
		return sum, errors.Join(err, trust.Invalid)
	}
	h.Sum(sum[:0])
	return sum, nil
}

// Build compares two authenticated desktop ZIPs in their original wire format.
// Changed, added or renamed files are carried literally. Directories, metadata
// and the central directory come from the target. A removed file has no record.
func Build(ctx context.Context, base, target *os.File, dst io.Writer) (Stats, error) {
	var stats Stats
	b, _, _, err := index(base)
	if err != nil {
		return stats, err
	}
	t, size, expanded, err := index(target)
	if err != nil {
		return stats, err
	}
	stats.Expanded = expanded
	files := make(map[string]*zip.File, len(b.File))
	for _, z := range b.File {
		files[z.Name] = z
	}
	// Bound overhead for an incompressible no-gain input, even before deciding
	// whether to offer the patch. Keep one input buffer for all file pairs.
	const limit = trust.MaxZIP + trust.MaxEntries*(trust.MaxName+16) + 32
	w := &budgetWriter{dst, limit}
	out := bufio.NewWriterSize(w, 64<<10)
	buf := make([]byte, 32<<10)
	var cursor int64
	emit := func(until int64) error {
		n := until - cursor
		if n < 0 || until > size {
			return trust.Invalid
		}
		if n == 0 {
			return nil
		}
		if err := out.WriteByte(literal); err != nil {
			return err
		}
		if err := binary.Write(out, binary.LittleEndian, uint32(n)); err != nil {
			return err
		}
		length, err := io.CopyBuffer(out, source{ctx, io.NewSectionReader(target, cursor, n)}, buf)
		if length != n {
			return errors.Join(err, io.ErrUnexpectedEOF)
		}
		return err
	}
	if _, err = out.WriteString(magic); err != nil {
		return stats, err
	}
	for _, z := range t.File {
		if err = ctx.Err(); err != nil {
			return stats, err
		}
		other := files[z.Name]
		if other == nil || z.Method != zip.Deflate || other.Method != z.Method || z.UncompressedSize64 == 0 || z.UncompressedSize64 > math.MaxUint32 || z.CompressedSize64 < uint64(16+len(z.Name)) || z.CRC32 != other.CRC32 || z.UncompressedSize64 != other.UncompressedSize64 || z.CompressedSize64 != other.CompressedSize64 {
			continue
		}
		before, err := rawHash(ctx, other, buf)
		if err != nil {
			return stats, err
		}
		after, err := rawHash(ctx, z, buf)
		if err != nil {
			return stats, err
		}
		if before != after {
			continue
		}
		start, err := z.DataOffset()
		if err != nil || start < cursor || start > size-int64(z.CompressedSize64) {
			return stats, trust.Invalid
		}
		if err = emit(start); err != nil {
			return stats, err
		}
		ref := reference{uint16(len(z.Name)), uint32(z.UncompressedSize64), uint32(z.CompressedSize64)}
		if err = out.WriteByte(reuse); err != nil {
			return stats, err
		}
		if err = binary.Write(out, binary.LittleEndian, ref); err != nil {
			return stats, err
		}
		if _, err = out.WriteString(z.Name); err != nil {
			return stats, err
		}
		cursor = start + int64(z.CompressedSize64)
		stats.ReusedFiles++
		stats.ReusedBytes += int64(z.CompressedSize64)
	}
	if err = emit(size); err != nil {
		return stats, err
	}
	if err = out.WriteByte(end); err != nil {
		return stats, err
	}
	if err = out.Flush(); err != nil {
		return stats, err
	}
	stats.Bytes = limit - w.left
	return stats, ctx.Err()
}
