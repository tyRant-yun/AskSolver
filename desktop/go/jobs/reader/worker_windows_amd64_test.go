//go:build windows && amd64

package reader

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// This subprocess has no solver or UI dependencies. One line for the
// greeting and one per request, like both pinned policy reader protocols.
func TestEchoReader(t *testing.T) {
	if os.Getenv("P01_READER_CHILD") != "echo" {
		return
	}
	in := bufio.NewReader(os.Stdin)
	line, err := in.ReadBytes('\n')
	var args []string
	if err != nil || json.Unmarshal(line, &args) != nil || len(args) != 3 || args[1] != strings.Repeat("e", 64) || args[2] != "hybrid" || filepath.Base(args[0]) != args[1]+".rls" {
		os.Exit(2)
	}
	io.WriteString(os.Stdout, "ready\n")
	var stale bool
	for {
		line, err := in.ReadString('\n')
		if err != nil {
			os.Exit(0)
		}
		switch line {
		case "{\"op\":\"stale\"}\n":
			stale = true
			io.WriteString(os.Stdout, "ok\n")
		case "\x00\n":
			if stale {
				io.WriteString(os.Stdout, "{\"old\":true}\n")
			} else {
				io.WriteString(os.Stdout, "\x00released\n")
			}
			next, err := in.ReadBytes('\n')
			if err != nil || json.Unmarshal(next, &args) != nil || len(args) != 3 ||
				args[2] != "hybrid" || filepath.Base(args[0]) != args[1]+".rls" {
				os.Exit(4)
			}
			io.WriteString(os.Stdout, "ready "+args[1]+"\n")
		case "{\"op\":\"exit\"}\n":
			os.Exit(3)
		case "{\"op\":\"bulk\"}\n":
			io.WriteString(os.Stdout, strings.Repeat("x", 132<<10)+"\n")
		default:
			io.WriteString(os.Stdout, line)
		}
	}
}

func TestRelay(t *testing.T) {
	for _, end := range []string{"cancel", "disconnect", "child exit", "blocked write", "long command", "handoff", "stale reply"} {
		t.Run(end, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 8*time.Second)
			defer cancel()
			w := worker{data: t.TempDir()}
			library := filepath.Join(w.data, "research", "library")
			if err := os.MkdirAll(library, 0700); err != nil {
				t.Fatal(err)
			}
			id := strings.Repeat("e", 64)
			if err := os.WriteFile(filepath.Join(library, id+".rls"), []byte("synthetic"), 0600); err != nil {
				t.Fatal(err)
			}
			host, peer := net.Pipe()
			defer peer.Close()
			deadline, _ := ctx.Deadline()
			peer.SetDeadline(deadline)
			stop := context.AfterFunc(ctx, func() { host.Close() })
			defer stop()
			cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestEchoReader$")
			cmd.Env = append(os.Environ(), "P01_READER_CHILD=echo")
			joined := make(chan struct{})
			go func() {
				defer close(joined)
				defer host.Close()
				defer cancel()
				input := bufio.NewReaderSize(host, maxCommand)
				w.relay(ctx, cancel, cmd, input, host)
			}()
			read := bufio.NewReader(peer)
			receive := func(want string) {
				t.Helper()
				got, err := read.ReadString('\n')
				if err != nil || got != want {
					t.Fatalf("unexpected reply, size %d: %v", len(got), err)
				}
			}
			send := func(line string) {
				t.Helper()
				if _, err := io.WriteString(peer, line); err != nil {
					t.Fatal(err)
				}
			}
			send("hybrid " + id + "\n")
			receive("ready\n")
			send("{\"op\":\"bulk\"}\n")
			receive(strings.Repeat("x", 132<<10) + "\n")
			send("{\"op\":\"next\"}\n")
			receive("{\"op\":\"next\"}\n")
			switch end {
			case "handoff", "stale reply":
				other := strings.Repeat("d", 64)
				if err := os.WriteFile(filepath.Join(library, other+".rls"), []byte("second"), 0600); err != nil {
					t.Fatal(err)
				}
				if end == "stale reply" {
					send("{\"op\":\"stale\"}\n")
					receive("ok\n")
					send("hybrid " + other + "\n")
					if _, err := read.ReadByte(); err != io.EOF {
						t.Fatalf("late data crossed a lease: %v", err)
					}
					break
				}
				for _, next := range []string{other, id} {
					send("hybrid " + next + "\n")
					receive("ready " + next + "\n")
					send("{\"op\":\"state\"}\n")
					receive("{\"op\":\"state\"}\n")
				}
				peer.Close()
			case "cancel":
				cancel()
			case "disconnect":
				peer.Close()
			case "child exit":
				send("{\"op\":\"exit\"}\n")
			case "blocked write":
				send("{\"op\":\"bulk\"}\n")
				one := make([]byte, 1)
				if _, err := io.ReadFull(read, one); err != nil || one[0] != 'x' {
					t.Fatal("reply never started")
				}
				cancel()
			case "long command":
				send(strings.Repeat("a", maxCommand))
			}
			select {
			case <-joined:
				if cmd.ProcessState == nil {
					t.Error("command not reaped")
				}
				if time.Now().After(deadline) {
					t.Error("shutdown needed outer timeout")
				}
			case <-time.After(4 * time.Second):
				t.Fatal("blocked shutdown")
			}
		})
	}
}

func TestHybridReleaseReceipt(t *testing.T) {
	for _, receipt := range []string{"", "ready\n", "\x00released", "\x00released\n{}\n", "\x00released\n"} {
		var input strings.Builder
		ok := releaseHybrid(func() {}, &input, bufio.NewReader(strings.NewReader(receipt)))
		if ok != (receipt == "\x00released\n") || input.String() != "\x00\n" {
			t.Errorf("release receipt length %d accepted=%v", len(receipt), ok)
		}
	}
}

func TestStrategyFrames(t *testing.T) {
	w := worker{data: t.TempDir()}
	dir := filepath.Join(w.data, "research", "library")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	id := strings.Repeat("d", 64)
	name := filepath.Join(dir, id+".rls")
	if err := os.WriteFile(name, []byte("synthetic"), 0600); err != nil {
		t.Fatal(err)
	}
	frame := func(mode, line string) string { return string(w.frame(mode, []byte(line))) }
	open := "strategy " + id + "\n"
	expected, _ := json.Marshal([]string{pythonPath(name), id, "strategy"})
	if got := frame("strategy", open); got != "\x00"+string(expected)+"\n" {
		t.Fatalf("invalid rebind %q", got)
	}
	for _, line := range []string{
		"\x00[\"target\"]\n", "strategy x\n", "hybrid " + id + "\n", "strategy ../" + id + "\n",
		"strategy " + strings.Repeat("f", 64) + "\n", "[\"C:/other\",\"" + id + "\",\"strategy\"]\n",
	} {
		if frame("strategy", line) != "" {
			t.Errorf("accepted %q", line)
		}
	}
	if frame("hybrid", open) != "" {
		t.Error("hybrid changed mode")
	}
	for _, invalid := range []string{"\x00\n", "\x00released\n", "{\x00}\n", "hybrid ../" + id + "\n",
		"hybrid " + id + " --budget-bytes 1\n", "hybrid " + id + "\n{}\n", "hybrid " + strings.Repeat("f", 64) + "\n"} {
		if frame("hybrid", invalid) != "" {
			t.Errorf("accepted %q", invalid)
		}
	}
	for _, mode := range []string{"strategy", "hybrid"} {
		const query = "{\"op\":\"node\",\"path\":[]}\n"
		if frame(mode, query) != query {
			t.Fatal("changed ordinary query")
		}
	}
}
