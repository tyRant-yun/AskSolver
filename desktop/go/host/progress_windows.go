//go:build windows && amd64 && nativecef && product

package main

import (
	"context"

	"asksolver.local/launcher/startup"
)

func starting(cancel context.CancelFunc) (func(), func()) {
	w := startup.Show(cancel, false, startup.StartingService)
	return func() { w.Stage(startup.OpeningEditor) }, w.Finish
}

func saving() func() {
	return startup.Show(nil, false, startup.Saving).Finish
}
