//go:build windows && amd64

package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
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

func startBackend(ctx context.Context, root, host string) (*backend, error) {
	b := &backend{stopped: make(chan struct{}), id: secret(), key: secret()}
	cmd := exec.Command(filepath.Join(root, "node.exe"), "--no-warnings", filepath.Join(root, "runtime.mjs"))
	cmd.Dir = root
	data := filepath.Join(root, "dev-workspace")
	cmd.Env = []string{"SystemRoot=" + os.Getenv("SystemRoot"), "TEMP=" + data, "TMP=" + data, "LOCALAPPDATA=" + data, "APPDATA=" + data, "USERPROFILE=" + data}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	b.pid = cmd.Process.Pid
	b.stdin = stdin
	ready := make(chan bool, 1)
	go func() {
		line, e := bufio.NewReader(stdout).ReadString('\n')
		ready <- e == nil && line == "ready\n"
		io.Copy(io.Discard, stdout)
		b.exit = cmd.Wait()
		close(b.stopped)
	}()
	if err = json.NewEncoder(stdin).Encode(map[string]string{"pipe": b.id, "key": b.key, "host": host}); err != nil {
		return nil, err
	}
	select {
	case ok := <-ready:
		if !ok {
			return nil, errors.New("业务服务启动失败。请检查工作区写入权限和开发包完整性，缺失的组件请在新目录重新构建。")
		}
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-time.After(25 * time.Second):
		return nil, errors.New("业务服务启动超时，请检查本机策略")
	}
	b.transport = pipeTransport(b.id, b.pid)
	return b, nil
}

func (b *backend) drain() error {
	b.transport.CloseIdleConnections()
	b.stdin.Close()
	select {
	case <-b.stopped:
	case <-time.After(5 * time.Second):
		println("正在等待已接收的操作安全结束，请勿强制关闭。")
		<-b.stopped
	}
	return b.exit
}
