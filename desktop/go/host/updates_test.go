package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestUpdateSessionBoundary(t *testing.T) {
	const host = "127.0.0.1:41882"
	const path = "/_host/updates"
	g := newGateway(t.Context(), host, "unused", nil)
	g.proxy = http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Fatal("unexpected update request at Node")
	})
	request := func(method, route string) *http.Request {
		r := httptest.NewRequest(method, route, nil)
		r.Host = host
		r.Header.Set("Origin", "http://"+host)
		r.Header.Set("X-Host-Session", g.token)
		r.Header.Set("Content-Type", "application/json")
		return r
	}
	check := func(r *http.Request, want int) {
		t.Helper()
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s got %d, want %d", r.Method, r.RequestURI, w.Code, want)
		}
	}
	g.claimed.Store(true)
	check(request("POST", path), 403) // unregistered in development
	g.updates = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) })
	g.claimed.Store(false)
	check(request("POST", path), 403)
	g.claimed.Store(true)
	for _, key := range []string{"Origin", "X-Host-Session", "Content-Type"} {
		r := request("POST", path)
		r.Header.Add(key, r.Header.Get(key))
		check(r, 403)
		r.Header.Del(key)
		check(r, 403)
	}
	for _, key := range []string{"Origin", "X-Host-Session", "Authorization", "X-Riverline-Session", "X-Host-Internal"} {
		r := request("POST", path)
		r.Header.Set(key, "other")
		check(r, 403)
	}
	r := request("POST", path)
	r.Host = "localhost:41882"
	check(r, 403)
	check(request("GET", path), 403)
	for _, route := range []string{path + "?", path + "?url=other", "/_host/%75pdates", path + "/"} {
		check(request("POST", route), 403)
	}
	check(request("POST", path), 204)
}
