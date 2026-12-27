//go:build windows && amd64 && !pack

package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"

	"asksolver.local/launcher/internal/entry"
	"asksolver.local/launcher/startup"
)

type progress = startup.Window

func desktopMain(self, local string, args []string) error {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	root := filepath.Join(local, "AskSolver", "DesktopV1")
	p := startup.Show(cancel, filepath.Dir(self) != root, startup.Checking)
	defer p.Finish()
	return run(ctx, p, self, local, args, func(path string, ready func() error) error {
		p.Finish()
		if ctx.Err() != nil {
			return canceled
		}
		return launch(context.Background(), path, func() error {
			if err := ready(); err != nil {
				return err
			}
			if p.Shortcut() {
				if e := entry.Desktop(root); e != nil && !errors.Is(e, os.ErrExist) {
					message("桌面快捷方式未创建，可在更新与恢复中重试。\nShortcut unavailable. Retry in Updates and recovery.")
				}
			}
			return nil
		})
	}, func() {
		p.Finish()
		message("本次更新未应用，将尝试上次可用的版本。数据保留。\nTrying the last working version. Your data is retained.")
	})
}
