//go:build windows && amd64

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"

	"asksolver.local/launcher/outbound"
)

type localPipe struct{ *os.File }
type pipeAddr string

func (a pipeAddr) Network() string     { return "pipe" }
func (a pipeAddr) String() string      { return string(a) }
func (localPipe) LocalAddr() net.Addr  { return pipeAddr("host") }
func (localPipe) RemoteAddr() net.Addr { return pipeAddr("runtime") }

// Windows may briefly report all instances busy. Check the server PID before
// transmitting even the private request header; never retry over TCP.
func pipeTransport(id string, pid int) *http.Transport {
	name, _ := syscall.UTF16PtrFromString("\\\\.\\pipe\\asksolver-go-" + id)
	serverPID := syscall.NewLazyDLL("kernel32.dll").NewProc("GetNamedPipeServerProcessId")
	return &http.Transport{
		DisableCompression: true, MaxIdleConnsPerHost: 8, IdleConnTimeout: 10 * time.Second,
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
			defer cancel()
			for {
				const identification = 0x100000 | 0x10000 // SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION
				h, err := syscall.CreateFile(name, syscall.GENERIC_READ|syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_EXISTING, syscall.FILE_FLAG_OVERLAPPED|identification, 0)
				if err == syscall.Errno(231) { // ERROR_PIPE_BUSY
					select {
					case <-ctx.Done():
						return nil, ctx.Err()
					case <-time.After(5 * time.Millisecond):
						continue
					}
				}
				if err != nil {
					return nil, err
				}
				var owner uint32
				ok, _, _ := serverPID.Call(uintptr(h), uintptr(unsafe.Pointer(&owner)))
				if ok == 0 || owner != uint32(pid) {
					syscall.CloseHandle(h)
					return nil, errors.New("unexpected pipe owner")
				}
				return localPipe{os.NewFile(uintptr(h), "runtime")}, nil
			}
		},
	}
}

type backend struct {
	pid       int
	stdin     io.WriteCloser
	stopped   chan struct{}
	exit      error
	transport *http.Transport
	id, key   string
}

// exec.Cmd owns its stdout copy loop. Consume at most one fixed-size
// handshake and discard subsequent output, including malformed diagnostics.
type readyWriter struct {
	n     int
	ready chan bool
}

func (w *readyWriter) Write(p []byte) (int, error) {
	const want = "ready\n"
	for _, v := range p {
		if w.n == len(want) {
			break
		}
		if v != want[w.n] {
			w.n = len(want)
			w.ready <- false
			break
		}
		w.n++
		if w.n == len(want) {
			w.ready <- true
		}
	}
	return len(p), nil
}

func startBackend(ctx context.Context, root, host string, p paths) (*backend, error) {
	cmd := exec.Command(filepath.Join(root, "node.exe"), "--no-warnings", filepath.Join(root, "runtime.mjs"))
	cmd.Dir = root
	cmd.Env = []string{"SystemRoot=" + os.Getenv("SystemRoot"), "TEMP=" + p.data, "TMP=" + p.data, "LOCALAPPDATA=" + p.data, "APPDATA=" + p.data, "USERPROFILE=" + p.data}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	startup, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	return handshake(startup, cmd, host, p)
}

// Until ready the caller cannot dispatch any requests. Failed starts retain
// ownership of the child and join both the write and Wait before returning.
func handshake(ctx context.Context, cmd *exec.Cmd, host string, p paths) (*backend, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	b := &backend{stopped: make(chan struct{}), id: secret(), key: secret()}
	init := map[string]string{"pipe": b.id, "key": b.key, "host": host}
	if proxy := outbound.Current(); proxy.HTTP != "" || proxy.HTTPS != "" {
		init["httpProxy"], init["httpsProxy"], init["noProxy"] = proxy.HTTP, proxy.HTTPS, proxy.Bypass
	}
	if p.explicit {
		init["dataDirectory"] = p.data
		init["scheduler"] = schedulingProtocol
	}
	ready := make(chan bool, 1)
	cmd.Stdout = &readyWriter{ready: ready}
	cmd.WaitDelay = 2 * time.Second
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, fmt.Errorf("open startup pipe: %w", err)
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start service: %w", err)
	}
	b.pid, b.stdin = cmd.Process.Pid, stdin
	go func() { b.exit = cmd.Wait(); close(b.stopped) }()
	written := make(chan error, 1)
	go func() { written <- json.NewEncoder(stdin).Encode(init) }()
	select {
	case err = <-written:
		if err != nil {
			err = fmt.Errorf("send service configuration: %w", err)
		}
	case <-ctx.Done():
		// A non-reading child can block a long UTF-8 path in the stdin pipe.
		cmd.Process.Kill()
		<-written
		err = ctx.Err()
	}
	if err == nil {
		select {
		case ok := <-ready:
			if !ok {
				err = errors.New("invalid service handshake")
			}
		case <-b.stopped:
			err = errors.New("service exited before ready")
		case <-ctx.Done():
			err = ctx.Err()
		}
	}
	if err == nil {
		err = ctx.Err()
	}
	if err != nil {
		stdin.Close()
		select {
		case <-b.stopped:
		case <-time.After(2 * time.Second):
			cmd.Process.Kill()
			<-b.stopped
		}
		return nil, err
	}
	b.transport = pipeTransport(b.id, b.pid)
	return b, nil
}

func (b *backend) drain() error {
	b.transport.CloseIdleConnections()
	b.stdin.Close()
	select {
	case <-b.stopped:
	case <-time.After(3 * time.Second):
		hide := saving()
		<-b.stopped
		hide()
	}
	return b.exit
}
