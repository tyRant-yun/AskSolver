//go:build windows && amd64

package main

import (
	"bufio"
	"context"
	"errors"
	"io"
	"os"
	"regexp"
	"strconv"
	"sync"
	"syscall"

	"asksolver.local/jobs/activity"
)

// The browser never sees this nonce or supplies a path. The private runtime
// must first authorize the operation, acquire the byte grant and exclusively
// create the empty destination. It alone certifies and publishes the result.
type uploadClaim struct {
	Token string `json:"token"`
	File  string `json:"file"`
	Dev   string `json:"dev"`
	Ino   string `json:"ino"`
}

type incomingUpload struct {
	token  string
	size   int64
	task   string
	cancel context.CancelFunc
	start  func(string, uploadClaim)
	done   chan struct{}
}

// attachUpload registers a request, without reading or writing any bytes.
// Both detachment and session loss join any writer before releasing ownership.
func (d *desktop) attachUpload(parent context.Context, body io.ReadCloser, size int64) (string, func()) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if !d.connected || d.upload != nil {
		return "", nil
	}
	closeBody := sync.OnceFunc(func() { _ = body.Close() })
	ctx, cancel := context.WithCancel(parent)
	token := secret()
	u := &incomingUpload{token: token, size: size, cancel: cancel}
	d.upload = u
	u.start = func(id string, claim uploadClaim) {
		u.task = id
		u.done = make(chan struct{})
		d.writers.Add(1)
		go func() {
			defer d.writers.Done()
			defer close(u.done)
			closed := make(chan struct{})
			stop := context.AfterFunc(ctx, func() {
				defer close(closed)
				closeBody()
			})
			err := writeUpload(ctx, d.data, claim, body, size)
			if !stop() {
				<-closed
			}
			closeBody()
			action := "uploaded"
			if err != nil || ctx.Err() != nil {
				action = "upload-failed"
			}
			d.mu.Lock()
			d.sendLocked([]activity.Event{{ID: id, Action: action}})
			d.mu.Unlock()
		}()
	}
	return token, func() {
		d.mu.Lock()
		if d.upload == u {
			d.upload = nil
		}
		cancel()
		done := u.done
		d.mu.Unlock()
		if done != nil {
			<-done
		}
		closeBody()
	}
}

func (d *desktop) uploadLocked(id string, claim *uploadClaim) {
	if claim != nil {
		u := d.upload
		if u != nil && u.token == claim.Token && u.task == "" && d.queue.BindUpload(id, u.size) {
			u.start(id, *claim)
			return
		}
	}
	d.sendLocked([]activity.Event{{ID: id, Action: "upload-failed"}})
}

var uploadID = regexp.MustCompile("^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")

func writeUpload(ctx context.Context, data string, claim uploadClaim, body io.Reader, size int64) error {
	if !uploadID.MatchString(claim.File) || size < 24 || size > 1<<53-1 || ctx.Err() != nil {
		return os.ErrInvalid
	}
	root, err := os.OpenRoot(data)
	if err != nil {
		return err
	}
	defer root.Close()
	for _, part := range []string{"research", "library"} {
		info, err := root.Lstat(part)
		if err != nil || !info.IsDir() || info.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
			return os.ErrInvalid
		}
		root, err = root.OpenRoot(part)
		if err != nil {
			return err
		}
		defer root.Close()
	}
	name := claim.File + ".rls"
	info, err := root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() || info.Size() != 0 {
		return os.ErrInvalid
	}
	// No CREATE, TRUNCATE, APPEND, rename or unlink rights are needed.
	f, err := root.OpenFile(name, os.O_WRONLY, 0)
	if err != nil {
		return err
	}
	err = copyUpload(ctx, f, claim, body, size)
	return errors.Join(err, f.Close())
}

func copyUpload(ctx context.Context, file *os.File, claim uploadClaim, body io.Reader, size int64) error {
	var s syscall.ByHandleFileInformation
	if err := syscall.GetFileInformationByHandle(syscall.Handle(file.Fd()), &s); err != nil {
		return err
	}
	if s.FileAttributes&(syscall.FILE_ATTRIBUTE_REPARSE_POINT|syscall.FILE_ATTRIBUTE_DIRECTORY) != 0 ||
		s.NumberOfLinks != 1 || s.FileSizeHigh != 0 || s.FileSizeLow != 0 ||
		strconv.FormatUint(uint64(s.VolumeSerialNumber), 10) != claim.Dev ||
		strconv.FormatUint(uint64(s.FileIndexHigh)<<32|uint64(s.FileIndexLow), 10) != claim.Ino {
		return os.ErrInvalid
	}
	// Bound memory independently of file size. Do not hold the scheduler lock
	// across a blocked read, disk write or file close.
	out := bufio.NewWriterSize(file, 512<<10)
	b := make([]byte, 128<<10)
	for size > 0 {
		if err := ctx.Err(); err != nil {
			return err
		}
		n, err := body.Read(b[:min(int64(len(b)), size)])
		if n > 0 {
			if _, e := out.Write(b[:n]); e != nil {
				return e
			}
			size -= int64(n)
		}
		if err == io.EOF && size == 0 {
			break
		}
		if err != nil {
			return err
		}
		if n == 0 {
			return io.ErrNoProgress
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	return out.Flush()
}
