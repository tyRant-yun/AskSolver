//go:build windows && amd64

package main

import (
	"bufio"
	"encoding/json"
	"io"
	"net"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestPrivateDesktopWorkspace(t *testing.T) {
	data := t.TempDir()
	id := strings.Repeat("a", 32)
	digest := strings.Repeat("d", 64)
	run := func(mode string) {
		t.Helper()
		server, pipe := net.Pipe()
		defer pipe.Close()
		d := newDesktop(t.Context(), server, data, "", 0, 0)
		defer d.Close()
		if err := pipe.SetDeadline(time.Now().Add(4 * time.Second)); err != nil {
			t.Fatal(err)
		}
		rd := bufio.NewReader(pipe)
		request := func(body string, status int) string {
			t.Helper()
			w := httptest.NewRecorder()
			d.ServeHTTP(w, httptest.NewRequest("POST", "/_host/desktop", strings.NewReader(body)))
			if w.Code != status || strings.Contains(w.Body.String(), digest) {
				t.Fatal("leak or wrong status", w.Code, w.Body)
			}
			return w.Body.String()
		}
		read := func(op string, key string) string {
			t.Helper()
			message := `{"op":"` + op + `","id":"` + id + `","digest":"` + key + `"}`
			if _, e := io.WriteString(pipe, message+"\n"); e != nil {
				t.Fatal(e)
			}
			if op == "visit" {
				return ""
			}
			line, err := rd.ReadString('\n')
			if err != nil || !json.Valid([]byte(line)) || !strings.Contains(line, `"action":"recent"`) || !strings.Contains(line, id) || len(line) > 2048 {
				t.Fatal(line, err)
			}
			return line
		}
		request(`{"op":"visit","id":"`+digest+`"}`, 400)
		request(`{"op":"recent"}`, 400)
		request(`{"op":"theme","id":"coral"}`, 400)
		for _, bad := range []string{"unknown", "graphite", "original", "original-night", ""} {
			request(`{"op":"set-theme","id":"`+bad+`"}`, 400)
		}
		request(`{"op":"set-theme","id":"coral","path":"file"}`, 400)
		expected := 200
		if mode == "ready" {
			read("visit", digest)
			request(`{"op":"set-theme","id":"obsidian"}`, 200)
		} else {
			expected = 409
		}
		list := read("recent", "")
		if !strings.Contains(list, `"mode":"`+mode+`"`) || !strings.Contains(list, digest) {
			t.Fatal(list)
		}
		request(`{"op":"status"}`, 200)
		theme := request(`{"op":"theme"}`, 200)
		if !strings.Contains(theme, `"theme":"obsidian"`) || !strings.Contains(theme, `"mode":"`+mode+`"`) {
			t.Fatal(theme)
		}
		request(`{"op":"set-theme","id":"obsidian"}`, expected)
		if mode == "ready" {
			if s := read("forget", digest); !strings.Contains(s, `"entries":[]`) {
				t.Fatal(s)
			}
			read("visit", digest)
			if !strings.Contains(read("recent", ""), digest) {
				t.Fatal("lost second visit")
			}
		} else if s := read("forget", digest); strings.Contains(s, `"mode":"ready"`) {
			t.Fatal(s)
		}
	}
	run("ready")
	file := filepath.Join(data, "desktop-activity.sqlite")
	if e := os.WriteFile(file, []byte("damaged"), 0600); e != nil {
		t.Fatal(e)
	}
	run("backup")
	if b, e := os.ReadFile(file); e != nil || string(b) != "damaged" {
		t.Fatal(e)
	}
}
