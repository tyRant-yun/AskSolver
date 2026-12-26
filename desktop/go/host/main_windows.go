//go:build windows && amd64

package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

// Put only this new host and its future children in a private job. The handle
// stays open for the process lifetime, even on the forced-exit path.
func containTree() error {
	dll := syscall.NewLazyDLL("kernel32.dll")
	job, _, err := dll.NewProc("CreateJobObjectW").Call(0, 0)
	if job == 0 {
		return err
	}
	// JOBOBJECT_EXTENDED_LIMIT_INFORMATION on Windows x64: two LARGE_INTEGERs,
	// LimitFlags, remaining basic limits, I/O counters and memory limits.
	limits := struct {
		Times [2]int64
		Flags uint32
		Rest  [124]byte
	}{Flags: 0x2000} // KILL_ON_JOB_CLOSE
	ok, _, err := dll.NewProc("SetInformationJobObject").Call(job, 9, uintptr(unsafe.Pointer(&limits)), unsafe.Sizeof(limits))
	if ok == 0 {
		return err
	}
	self, _ := syscall.GetCurrentProcess()
	ok, _, err = dll.NewProc("AssignProcessToJobObject").Call(job, uintptr(self))
	if ok == 0 {
		return err
	}
	return nil
}

func findBrowser(name string) (string, error) {
	for _, vendor := range []string{"chrome", "edge"} {
		if name != "auto" && name != vendor {
			continue
		}
		for _, base := range []string{"ProgramFiles", "ProgramFiles(x86)"} {
			dir := os.Getenv(base)
			if !filepath.IsAbs(dir) {
				continue
			}
			path := filepath.Join(dir, "Google", "Chrome", "Application", "chrome.exe")
			if vendor == "edge" {
				path = filepath.Join(dir, "Microsoft", "Edge", "Application", "msedge.exe")
			}
			if st, err := os.Stat(path); err == nil && !st.IsDir() {
				return path, nil
			}
		}
	}
	return "", errors.New("找不到所选浏览器。请使用已安装的桌面版 Chrome 或 Edge，或切换 -browser 选项。未启动服务，也未更改工作区。")
}

func workspace(root string) (func(), error) {
	dir := filepath.Join(root, "dev-workspace")
	err := os.Mkdir(dir, 0700)
	fresh := err == nil
	if !fresh && !os.IsExist(err) {
		return nil, err
	}
	st, err := os.Lstat(dir)
	if err != nil || !st.IsDir() || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return nil, errors.New("工作区必须是本地独立目录")
	}
	path := filepath.Join(dir, ".go-host-v1")
	if fresh {
		if err = os.WriteFile(path, []byte("asksolver.local/host\n"), 0600); err != nil {
			return nil, err
		}
	}
	name, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	h, err := syscall.CreateFile(name, syscall.GENERIC_READ, 0, nil, syscall.OPEN_EXISTING, syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return nil, errors.New("开发工作区已打开或标记缺失。请返回已有窗口，勿覆盖原目录。")
	}
	f := os.NewFile(uintptr(h), "workspace")
	var marker [32]byte
	n, err := f.Read(marker[:])
	if err != nil || string(marker[:n]) != "asksolver.local/host\n" {
		f.Close()
		return nil, errors.New("开发工作区标记错误")
	}
	return func() { f.Close() }, nil
}

func removeProfile(profile string) {
	for n := 0; n < 20; n++ {
		if os.RemoveAll(profile) == nil {
			return
		}
		time.Sleep(75 * time.Millisecond)
	}
	fmt.Fprintln(os.Stderr, "临时浏览器目录尚未完全释放。研究工作区已保留。")
}

func run() (result error) {
	browser := flag.String("browser", "auto", "auto, chrome or edge")
	probe := flag.Bool("probe", false, "isolated headless check only; enables a DevTools port")
	window := flag.Bool("window", false, "use an isolated native app window during -probe")
	flag.Parse()
	executable, err := findBrowser(*browser)
	if err != nil {
		return err
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	root := filepath.Dir(self)
	if err = containTree(); err != nil {
		return errors.New("无法隔离应用进程，请检查系统策略。")
	}
	unlock, err := workspace(root)
	if err != nil {
		return err
	}
	defer unlock()
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return errors.New("无法打开本机环回端口。")
	}
	defer l.Close()
	host := l.Addr().String()
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancel()
	if !*probe {
		fmt.Println("正在检查本地组件并启动研究服务，首次打开可能需要几秒。")
	}
	backend, err := startBackend(ctx, root, host)
	if err != nil {
		return err
	}
	defer func() {
		if err := backend.drain(); err != nil && result == nil {
			result = errors.New("业务服务退出异常，请重开检查研究记录。")
		}
	}()
	profile, err := os.MkdirTemp(root, ".browser-")
	if err != nil {
		return err
	}
	defer removeProfile(profile)
	life, stop := context.WithCancel(ctx)
	app := newGateway(life, host, backend.key, backend.transport)
	server := &http.Server{Handler: app, ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 15 * time.Second, MaxHeaderBytes: 16384}
	serve := make(chan error, 1)
	go func() { serve <- server.Serve(l) }()
	defer func() {
		stop()
		// Disconnect streams. Node owns already-dispatched operations and waits for them on EOF.
		server.Close()
	}()
	args := []string{"--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-background-mode", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-proxy-server", "--disable-gpu", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"}
	if *probe {
		if !*window {
			args = append(args, "--headless=new")
		}
		args = append(args, "--remote-debugging-port=0")
	}
	args = append(args, "--app=http://"+host+"/play#"+app.ticket)
	cmd := exec.CommandContext(life, executable, args...)
	if err = cmd.Start(); err != nil {
		return errors.New("浏览器应用窗口启动失败，请切换 Chrome 或 Edge。")
	}
	exit := make(chan struct{})
	var browserErr error
	go func() { browserErr = cmd.Wait(); close(exit) }()
	defer func() { stop(); <-exit }()
	if *probe {
		json.NewEncoder(os.Stdout).Encode(map[string]any{"host": host, "browser": cmd.Process.Pid, "node": backend.pid, "pipe": backend.id, "devtools": filepath.Join(profile, "DevToolsActivePort")})
	} else {
		fmt.Println("AskSolver 开发版 · 仅使用合成数据。关闭应用窗口或按 Ctrl+C 安全退出。")
	}
	select {
	case <-app.ready:
	case <-time.After(25 * time.Second):
		return errors.New("浏览器未接入，请检查应用窗口策略或切换浏览器。")
	case <-exit:
		return errors.New("浏览器在连接前退出。")
	case <-ctx.Done():
		return nil
	case <-backend.stopped:
		return errors.New("业务服务提前退出。")
	case <-serve:
		return errors.New("本机端口提前关闭。")
	}
	select {
	case <-ctx.Done():
		return nil
	case <-exit:
		if browserErr != nil && ctx.Err() == nil {
			return errors.New("应用窗口异常退出，正在保存工作区。")
		}
		return nil
	case <-app.closed:
		return nil
	case <-serve:
		return errors.New("本机端口异常关闭。")
	case <-backend.stopped:
		return errors.New("业务服务提前退出，请重开检查研究记录。")
	}
}

func main() {
	if err := run(); err != nil {
		if _, ok := err.(*os.PathError); ok {
			err = errors.New("无法访问开发包，请检查文件是否齐全、目录是否允许写入。")
		}
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
