//go:build windows && amd64

package trust

import (
	"io/fs"
	"path/filepath"
	"regexp"
	"strings"
)

const (
	MaxExpanded int64 = 4 << 30
	MaxName           = 220
	MaxEntries        = 30000
)

var (
	reservedName = regexp.MustCompile("(?i)^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]) *(\\.|$)")
	safePart     = regexp.MustCompile("^[A-Za-z0-9_ .+@()-]+$")
)

// LocalName limits both extraction and file reuse to the immutable desktop tree.
func LocalName(name string) bool {
	if !fs.ValidPath(name) || !filepath.IsLocal(name) || len(name) > MaxName {
		return false
	}
	for _, p := range strings.Split(name, "/") {
		if reservedName.MatchString(p) || !safePart.MatchString(p) || strings.TrimRight(p, ". ") != p || strings.HasPrefix(p, ".") || strings.Contains(strings.ToLower(p), "webview2") {
			return false
		}
		switch strings.ToLower(p) {
		case "dev-workspace", "data", "__pycache__", "node_modules", "run.cmd", "desktop.ini":
			return false
		}
	}
	return true
}
