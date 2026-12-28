//go:build windows && amd64

// Package outbound configures external requests only. The desktop gateway,
// study tools and local models must never travel through a remote proxy.
package outbound

import (
	"errors"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"strings"
	"syscall"
	"unsafe"
)

// A snapshot for this process. Only pass these fields through the private
// service handshake. Proxy URLs can contain credentials.
type Settings struct {
	HTTP   string
	HTTPS  string
	Bypass string
}

func Current() Settings {
	server, bypass := windowsSettings()
	return resolve(os.Getenv, server, bypass)
}

func resolve(env func(string) string, server, bypass string) Settings {
	var s Settings
	for _, field := range strings.Fields(strings.ReplaceAll(server, ";", " ")) {
		name, address, qualified := strings.Cut(field, "=")
		if !qualified {
			s.HTTP, s.HTTPS = field, field
		} else {
			switch strings.ToLower(name) {
			case "http":
				s.HTTP = address
			case "https":
				s.HTTPS = address
			}
		}
	}
	all := strings.TrimSpace(env("ALL_PROXY"))
	choose := func(key, fallback string) string {
		for _, v := range []string{env(key), all, fallback} {
			v = strings.TrimSpace(v)
			if v == "" {
				continue
			}
			if !strings.Contains(v, "://") {
				v = "http://" + v
			}
			return v
		}
		return ""
	}
	s.HTTP = choose("HTTP_PROXY", s.HTTP)
	s.HTTPS = choose("HTTPS_PROXY", s.HTTPS)
	if explicit := strings.TrimSpace(env("NO_PROXY")); explicit != "" {
		bypass = explicit
	}
	fields := strings.Fields(strings.NewReplacer(";", " ", ",", " ").Replace(strings.ToLower(bypass)))
	s.Bypass = strings.Join(append(fields, "localhost", "127.0.0.1", "[::1]", "::1"), ",")
	return s
}

func (s Settings) Proxy(req *http.Request) (*url.URL, error) {
	raw := s.HTTPS
	if req.URL.Scheme == "http" {
		raw = s.HTTP
	}
	if raw == "" {
		return nil, nil
	}
	host := strings.ToLower(req.URL.Hostname())
	ip := net.ParseIP(host)
	if ip.IsLoopback() || host == "localhost" {
		return nil, nil
	}
	port := req.URL.Port()
	if port == "" {
		if req.URL.Scheme == "https" {
			port = "443"
		} else {
			port = "80"
		}
	}
	for _, item := range strings.Split(s.Bypass, ",") {
		if _, network, err := net.ParseCIDR(item); err == nil && network.Contains(ip) {
			return nil, nil
		}
		if name, only, err := net.SplitHostPort(item); err == nil {
			if port != only {
				continue
			}
			item = name
		}
		if item == "<local>" && ip == nil && !strings.Contains(host, ".") {
			return nil, nil
		}
		if matched, _ := path.Match(item, host); matched || strings.HasPrefix(item, ".") && strings.HasSuffix(host, item) {
			return nil, nil
		}
	}
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.RawQuery != "" || u.Fragment != "" || u.Path != "" && u.Path != "/" {
		return nil, errors.New("invalid proxy configuration")
	}
	switch u.Scheme {
	case "http", "https", "socks5", "socks5h":
		return u, nil
	}
	return nil, errors.New("unsupported proxy protocol")
}

// WINHTTP_CURRENT_USER_IE_PROXY_CONFIG owns three GlobalAlloc strings. Only
// read manual settings. Automatic configuration URLs are not proxy addresses.
func windowsSettings() (string, string) {
	var cfg struct {
		autoDetect              int32
		autoURL, server, bypass *uint16
	}
	dll := syscall.NewLazyDLL(os.Getenv("SystemRoot") + `\System32\winhttp.dll`)
	get := dll.NewProc("WinHttpGetIEProxyConfigForCurrentUser")
	if get.Find() != nil {
		return "", ""
	}
	ok, _, _ := get.Call(uintptr(unsafe.Pointer(&cfg)))
	if ok == 0 {
		return "", ""
	}
	free := syscall.NewLazyDLL("kernel32.dll").NewProc("GlobalFree")
	for _, p := range []*uint16{cfg.autoURL, cfg.server, cfg.bypass} {
		if p != nil {
			defer free.Call(uintptr(unsafe.Pointer(p)))
		}
	}
	read := func(p *uint16) string {
		if p == nil {
			return ""
		}
		n := 0
		for *(*uint16)(unsafe.Add(unsafe.Pointer(p), 2*n)) != 0 {
			n++
		}
		return syscall.UTF16ToString(unsafe.Slice(p, n))
	}
	return read(cfg.server), read(cfg.bypass)
}
