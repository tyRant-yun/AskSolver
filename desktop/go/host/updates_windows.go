//go:build windows && amd64 && nativecef && product

package main

import "asksolver.local/launcher/updates"

func (g *gateway) openUpdates(root string) func() {
	service := updates.New(root)
	g.updates = service
	return service.Close
}
