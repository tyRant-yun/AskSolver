//go:build windows && amd64

package outbound

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestProxySourcesAndExceptions(t *testing.T) {
	empty := func(string) string { return "" }
	manual := resolve(empty, "http=127.0.0.1:8101;https=127.0.0.1:8102", "<local>;*.office.invalid;192.168.*")
	env := map[string]string{"HTTPS_PROXY": "https://proxy.invalid:9000", "ALL_PROXY": "127.0.0.1:8200", "NO_PROXY": "example.invalid:443,.internal.invalid,10.0.0.0/8"}
	configured := resolve(func(k string) string { return env[k] }, "manual.invalid:9000", "*")
	for _, item := range []struct {
		config        Settings
		address, want string
	}{
		{resolve(empty, "", ""), "https://example.invalid", ""},
		{resolve(empty, "127.0.0.1:7890", ""), "https://example.invalid", "http://127.0.0.1:7890"},
		{manual, "https://api.github.com", "http://127.0.0.1:8102"},
		{manual, "http://example.invalid", "http://127.0.0.1:8101"},
		{manual, "https://shortname", ""},
		{manual, "https://docs.office.invalid", ""},
		{manual, "https://192.168.3.10", ""},
		{configured, "https://example.invalid:9000", "https://proxy.invalid:9000"},
		{configured, "https://example.invalid", ""},
		{configured, "http://outside.invalid", "http://127.0.0.1:8200"},
		{configured, "https://10.1.2.3", ""},
		{configured, "https://my.internal.invalid", ""},
		{configured, "https://localhost:3000", ""},
		{configured, "http://127.0.0.1:8000", ""},
		{configured, "http://[::1]:4000", ""},
	} {
		req := httptest.NewRequest("GET", item.address, nil)
		got, err := item.config.Proxy(req)
		if err != nil || got == nil && item.want != "" || got != nil && got.String() != item.want {
			t.Fatalf("unexpected route for %s", item.address)
		}
	}
	if _, err := (Settings{HTTPS: "http://%zz"}).Proxy(httptest.NewRequest("GET", "https://api.github.com", nil)); err == nil {
		t.Fatal("malformed proxy fell through")
	}
}
func TestProxyConnect(t *testing.T) {
	hits := make(chan string, 2)
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits <- r.Method + " " + r.Host
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer mock.Close()
	tr := &http.Transport{Proxy: Settings{HTTPS: mock.URL}.Proxy}
	defer tr.CloseIdleConnections()
	req, _ := http.NewRequestWithContext(t.Context(), "GET", "https://api.github.invalid/hello", nil)
	if _, err := tr.RoundTrip(req); err == nil {
		t.Fatal("expected proxy refusal")
	}
	select {
	case hit := <-hits:
		if hit != "CONNECT api.github.invalid:443" {
			t.Fatal(hit)
		}
	default:
		t.Fatal("proxy bypassed")
	}
}
