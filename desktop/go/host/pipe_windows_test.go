//go:build windows && amd64

package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// Exercise actual anonymous Windows pipes. A premature child exit while the
// parent is sending more than one pipe buffer must not leave a blocked writer.
func TestServiceChild(t *testing.T) {
	mode := os.Getenv("ASKSOLVER_TEST_HANDSHAKE")
	if mode == "" {
		return
	}
	if mode == "broken" {
		os.Exit(8)
	}
	if mode == "blocked" {
		fmt.Fprint(os.Stderr, "blocked")
		time.Sleep(time.Minute)
		os.Exit(9)
	}
	r := bufio.NewReader(os.Stdin)
	line, err := r.ReadBytes('\n')
	var init map[string]string
	if err != nil || json.Unmarshal(line, &init) != nil || len(init["pipe"]) != 64 || len(init["key"]) != 64 || init["host"] != "127.0.0.1:12345" {
		os.Exit(10)
	}
	if mode == "product" && (init["httpsProxy"] != "http://127.0.0.1:8989" || !strings.Contains(init["noProxy"], "test.invalid") || os.Getenv("HTTPS_PROXY") != "") {
		os.Exit(12)
	}
	value, ok := init["dataDirectory"]
	if (mode == "product") != ok || ok && value != os.Getenv("EXPECTED_DIRECTORY") {
		os.Exit(11)
	}
	switch mode {
	case "bad":
		fmt.Print("unexpected\n")
	case "timeout": // accept the configuration, wait for host EOF without ready
	default:
		fmt.Print("ready\n")
	}
	io.Copy(io.Discard, r)
	os.Exit(0)
}

type cancelOnWrite struct{ cancel context.CancelFunc }

func (c cancelOnWrite) Write(b []byte) (int, error) { c.cancel(); return len(b), nil }

func TestServiceOwnership(t *testing.T) {
	for _, mode := range []string{"product", "dev", "broken", "blocked", "bad", "timeout"} {
		t.Run(mode, func(t *testing.T) {
			if mode == "product" {
				t.Setenv("HTTPS_PROXY", "http://127.0.0.1:8989")
				t.Setenv("NO_PROXY", "test.invalid")
			}
			p := paths{explicit: mode == "product", data: t.TempDir() + "\\合成"}
			cmd := exec.Command(os.Args[0], "-test.run=^TestServiceChild$")
			cmd.Env = []string{"SystemRoot=" + os.Getenv("SystemRoot"), "ASKSOLVER_TEST_HANDSHAKE=" + mode, "EXPECTED_DIRECTORY=" + p.data}
			if mode == "broken" || mode == "blocked" {
				p.explicit = true
				p.data = strings.Repeat("x", 1<<20)
			}
			limit := 10 * time.Second
			if mode == "timeout" {
				limit = time.Second
			}
			ctx, cancel := context.WithTimeout(t.Context(), limit)
			defer cancel()
			if mode == "blocked" {
				cmd.Stderr = cancelOnWrite{cancel}
			}
			b, err := handshake(ctx, cmd, "127.0.0.1:12345", p)
			if b != nil {
				if err := b.drain(); err != nil {
					t.Fatal(err)
				}
			}
			if cmd.ProcessState == nil {
				t.Fatal("returned without waiting for the child")
			}
			switch mode {
			case "product", "dev":
				if err != nil || b == nil {
					t.Fatalf("ready: %v", err)
				}
			case "blocked":
				if !errors.Is(err, context.Canceled) {
					t.Fatalf("cancel: %v", err)
				}
			case "timeout":
				if !errors.Is(err, context.DeadlineExceeded) || !cmd.ProcessState.Success() {
					t.Fatalf("timeout: %v", err)
				}
			case "broken":
				if err == nil || !strings.HasPrefix(err.Error(), "send service configuration") {
					t.Fatalf("write: %v", err)
				}
			default:
				if err == nil || !cmd.ProcessState.Success() {
					t.Fatalf("malformed handshake: %v", err)
				}
			}
		})
	}
}
