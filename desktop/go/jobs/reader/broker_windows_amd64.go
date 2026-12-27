//go:build windows && amd64

// Package reader starts disposable policy readers for the desktop host.
// Node owns study admission and all writes. One private process holds at
// most one open strategy file, a separate process serves hybrid evaluation.
package reader

import (
	"bufio"
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
)

const protocol = "asksolver-reader/2"
const maxCommand = 16 << 10 // Core policy_view and policy_hybrid JSONL request limit.

// Start reserves two duplex streams (strategy and hybrid). transport must
// authenticate the runtime PID before sending any headers. The caller owns
// the workspace lock and Windows job and must call the returned stop function
// before releasing either. Stop may be called concurrently and joins workers.
func Start(ctx context.Context, transport http.RoundTripper, host, key, root, data string) func() {
	return serve(ctx, transport, host, key, worker{root: root, data: data})
}

func serve(parent context.Context, transport http.RoundTripper, host, key string, w worker) func() {
	ctx, cancel := context.WithCancel(parent)
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for ctx.Err() == nil {
				conn, err := connect(ctx, transport, host, key)
				if err != nil {
					// An older runtime has no extension. Never retry a rejected
					// handshake or attempt to reach it via another transport.
					return
				}
				if !w.session(ctx, conn) {
					return
				}
			}
		}()
	}
	return func() {
		cancel()
		wg.Wait()
	}
}

func connect(ctx context.Context, transport http.RoundTripper, host, key string) (io.ReadWriteCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+host+"/_host/reader", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Connection", "Upgrade")
	req.Header.Set("Upgrade", protocol)
	req.Header.Set("X-Host-Internal", key)
	res, err := transport.RoundTrip(req)
	if err != nil {
		return nil, err
	}
	conn, ok := res.Body.(io.ReadWriteCloser)
	if !ok || res.StatusCode != http.StatusSwitchingProtocols ||
		!strings.EqualFold(res.Header.Get("Connection"), "Upgrade") || res.Header.Get("Upgrade") != protocol {
		res.Body.Close()
		return nil, errors.New("reader stream refused")
	}
	return conn, nil
}

// A dormant stream consumes no process. Only replenish a slot after an
// explicit request, never on an unsolicited disconnect or invalid handshake.
func (w worker) session(parent context.Context, conn io.ReadWriteCloser) bool {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	closeStream := sync.OnceFunc(func() { conn.Close() })
	defer closeStream()
	stop := context.AfterFunc(ctx, closeStream)
	defer stop()
	input := bufio.NewReaderSize(conn, maxCommand)
	line, err := input.ReadSlice('\n')
	if err != nil || string(line) != "prepare\n" {
		return false
	}
	w.relay(ctx, cancel, w.command(ctx), input, conn)
	return true
}
