//go:build windows && amd64 && !nativecef && !product

package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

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

var browser = flag.String("browser", "auto", "auto, chrome or edge")
var window = flag.Bool("window", false, "use an isolated native app window during -probe")

func selectShell(root string) (string, error) { return findBrowser(*browser) }
func reportError(err error)                   { fmt.Fprintln(os.Stderr, err) }
func startShell(life context.Context, executable, profile, host, ticket string) (*exec.Cmd, error) {
	args := []string{"--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-background-mode", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-proxy-server", "--disable-gpu", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"}
	if probe {
		if !*window {
			args = append(args, "--headless=new")
		}
		args = append(args, "--remote-debugging-port=0")
	}
	args = append(args, "--app=http://"+host+"/solver/real#"+ticket)
	cmd := exec.CommandContext(life, executable, args...)
	if err := cmd.Start(); err != nil {
		return nil, errors.New("浏览器应用窗口启动失败，请切换 Chrome 或 Edge。")
	}

	return cmd, nil
}
