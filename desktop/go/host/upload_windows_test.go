//go:build windows && amd64

package main

import (
	"bytes"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"asksolver.local/jobs/activity"
)

func uploadOwner(t *testing.T, target string) (*desktop, *os.File, *uploadClaim) {
	t.Helper()
	data := t.TempDir()
	library := filepath.Join(data, "research", "library")
	if err := os.MkdirAll(library, 0700); err != nil {
		t.Fatal(err)
	}
	f, err := os.OpenFile(filepath.Join(library, target+".rls"), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { f.Close() })
	var s syscall.ByHandleFileInformation
	if err := syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &s); err != nil {
		t.Fatal(err)
	}
	return &desktop{queue: activity.New(), data: data, connected: true, events: make(chan activity.Event, 16), dirty: make(chan struct{}, 1), budget: newHostBudget(1)}, f, &uploadClaim{
		File: target, Dev: fmt.Sprint(s.VolumeSerialNumber), Ino: fmt.Sprint(uint64(s.FileIndexHigh)<<32 | uint64(s.FileIndexLow)),
	}
}
func TestUploadRequiresLiveByteGrantAndOneEmptyOwnedFile(t *testing.T) {
	const file = "d28ad6a6-7efc-4c30-abcd-123456789abc"
	const id = "aabbccddaabbccddaabbccddaabbccdd"
	raw := bytes.Repeat([]byte("fixture"), 160000)
	for _, tc := range []string{"ok", "stale", "wrong-volume", "substitution", "hardlink", "traversal", "short", "no-grant", "underpaid", "busy", "cancel"} {
		t.Run(tc, func(t *testing.T) {
			d, f, claim := uploadOwner(t, file)
			body := io.ReadCloser(io.NopCloser(bytes.NewReader(raw)))
			if tc == "short" {
				body = io.NopCloser(bytes.NewReader(raw[:5]))
			}
			if tc == "cancel" {
				r, w := io.Pipe()
				defer w.Close()
				body = r
			}
			size := int64(len(raw))
			token, detach := d.attachUpload(t.Context(), body, size)
			defer detach()
			claim.Token = token
			n := size
			if tc == "underpaid" {
				n--
			}
			if tc != "no-grant" {
				if err := d.queue.Submit(activity.Request{ID: id, Kind: "verify", Interruptible: true, Priority: "normal", Budget: &activity.Budget{MinBytes: 1, DiskBytes: n}}, 1); err != nil {
					t.Fatal(err)
				}
				ev := d.queue.Admit(activity.Machine(0, d.data), 2)
				if len(ev) != 1 || ev[0].Action != "start" {
					t.Fatal("not started", ev)
				}
			}
			switch tc {
			case "stale":
				claim.Token = strings.Repeat("8", 64)
			case "wrong-volume":
				claim.Dev += "1"
			case "substitution":
				claim.Ino = "0"
			case "hardlink":
				if err := os.Link(f.Name(), f.Name()+".other"); err != nil {
					t.Fatal(err)
				}
			case "traversal":
				claim.File = "../" + file
			case "busy":
				if _, err := f.WriteString("keep"); err != nil {
					t.Fatal(err)
				}
			}
			send := func() {
				if !d.accept(runtimeEvent{Op: "upload", Request: activity.Request{ID: id}, Upload: claim}) {
					t.Fatal("unexpected disconnect")
				}
			}
			read := func() string {
				select {
				case e := <-d.events:
					return e.Action
				case <-time.After(2 * time.Second):
					t.Fatal("missing ack")
					return ""
				}
			}
			send()
			if tc == "cancel" {
				if !d.accept(runtimeEvent{Op: "cancel", Request: activity.Request{ID: id}}) || read() != "abort" {
					t.Fatal("cancel")
				}
			}
			want := "upload-failed"
			if tc == "ok" {
				want = "uploaded"
			}
			if got := read(); got != want {
				t.Fatalf("%s want %s", got, want)
			}
			if tc == "ok" {
				send()
				if read() != "upload-failed" {
					t.Fatal("replayed")
				}
			}
			data, err := os.ReadFile(f.Name())
			if err != nil {
				t.Fatal(err)
			}
			switch tc {
			case "ok":
				if !bytes.Equal(data, raw) {
					t.Fatal("changed payload")
				}
			case "busy":
				if string(data) != "keep" {
					t.Fatal("overwrote")
				}
			case "short":
				if len(data) > 5 {
					t.Fatal("size")
				}
			default:
				if len(data) != 0 {
					t.Fatal("unexpected write")
				}
			}
		})
	}
}
