package coach

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func encode(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return b
}
func id(n int) string { return fmt.Sprintf("00000000-0000-4000-8000-%012d", n) }
func fixture(n int) Turn {
	identity := object{"version": "asksolver-harness/1", "studyId": strings.Repeat("a", 64), "gameId": strings.Repeat("b", 64), "contextId": strings.Repeat("c", 64),
		"archiveKind": "legacy-valued", "scope": "complete-tree", "encoding": "test", "rootBoard": []string{"Jh", "9d", "2d"}, "path": []any{0, 0, "Ac"},
		"board": []string{"Jh", "9d", "2d", "Ac"}, "actor": 0, "seat": 0, "kind": "decision", "actions": []string{"check", "bet-to:66"}, "valueAvailability": "stored-deferred", "evaluatorSha256": nil}
	return Turn{Conversation: id(1), Turn: id(10 + n), Attempt: id(20 + n), Revision: id(30 + n), AuthorizationScopeSHA256: strings.Repeat("d", 64), Identity: encode(identity), Combo: "7d7h", Protocol: Chat}
}
func receipt(turn Turn, q Query) json.RawMessage {
	var i object
	json.Unmarshal(turn.Identity, &i)
	if q.IncludeValues {
		i["valueAvailability"] = "archived-ready"
	}
	node := object{"gameId": i["gameId"], "studyId": i["studyId"], "path": i["path"], "board": i["board"], "actor": 0, "actions": i["actions"], "harnessIdentity": i, "frequencies": []float64{0.8, 0.2}, "potBb": 2}
	if q.Operation == "node.inspect" {
		return encode(node)
	}
	row := object{"node": node, "seat": 0, "combo": turn.Combo, "jointMass": 1, "strategy": []float64{1, 0}, "ev": nil, "eq": nil, "actionEv": nil}
	if q.IncludeValues {
		row["ev"] = 0
		row["eq"] = 0.25
		row["actionEv"] = []any{0, nil}
	}
	return encode(row)
}
func args(turn Turn, combo bool) string {
	s, _ := freeze(turn)
	q := s.ref(combo)
	if combo {
		q["includeValues"] = true
	}
	return string(encode(q))
}
func chunk(delta object, finish any) string {
	return "data: " + string(encode(object{"choices": []object{{"index": 0, "delta": delta, "finish_reason": finish}}})) + "\r\n\r\n"
}

const done = "data: [DONE]\r\n\r\n"

func textSSE(answer string) string {
	return chunk(object{"reasoning_content": "PRIVATE_TEST"}, nil) + chunk(object{"content": answer}, nil) + chunk(object{}, "stop") + done
}
func tool(index int, id, name, arg string) object {
	d := object{"index": index, "function": object{"name": name, "arguments": arg}}
	if id != "" {
		d["id"] = id
		d["type"] = "function"
	}
	return d
}
func batch(turn Turn) string {
	a, b := args(turn, false), args(turn, true)
	return chunk(object{"tool_calls": []object{tool(1, "b", "combo_", b[:8]), tool(0, "a", "node_", a[:6])}}, nil) +
		chunk(object{"tool_calls": []object{tool(0, "", "inspect", a[6:]), tool(1, "", "inspect", b[8:])}}, "tool_calls") + done
}
func response(body string) *http.Response {
	r := &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}
	if strings.HasPrefix(body, "data:") {
		r.Header.Set("Content-Type", "text/event-stream")
	}
	return r
}
func scripted(turn Turn, body string) Ports {
	return Ports{Allowed: func(context.Context) bool { return true },
		Next: func(context.Context, []Reply, int) (*http.Response, error) { return response(body), nil },
		Read: func(_ context.Context, q Query) (json.RawMessage, error) { return receipt(turn, q), nil }}
}
func capture(t *testing.T, name string, b []byte) {
	t.Helper()
	if dir := os.Getenv("AS_COACH_WIRE"); dir != "" {
		if err := os.WriteFile(filepath.Join(dir, name), b, 0600); err != nil {
			t.Fatal(err)
		}
	}
}
func check(t *testing.T, w *httptest.ResponseRecorder, r Report, state string) {
	t.Helper()
	var a struct{ State string }
	if json.Unmarshal(r.Attempt, &a) != nil || a.State != state {
		t.Fatalf("state %s wanted %s: %s", a.State, state, w.Body.String())
	}
	if bytes.Contains(w.Body.Bytes(), []byte("PRIVATE_TEST")) {
		t.Fatal("reasoning leaked")
	}
	if state != "interrupted" && (strings.Count(w.Body.String(), `"type":"attempt"`) != 2 || strings.Count(w.Body.String(), `"type":"done"`)+strings.Count(w.Body.String(), `"type":"error"`) != 1) {
		t.Fatal("missing or duplicate terminal")
	}
}

func TestJourney(t *testing.T) {
	for n, name := range []string{"complete", "broken"} {
		t.Run(name, func(t *testing.T) {
			turn := fixture(n)
			turn.RequireValues = true
			first := batch(turn)
			final := textSSE("当前手已核实，单手 EV 为零。")
			if n == 1 {
				final = strings.TrimSuffix(final, done)
			}
			capture(t, "tools.sse", []byte(first))
			capture(t, name+".sse", []byte(final))
			var requests atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "POST" {
					t.Error("unexpected provider method")
				}
				w.Header().Set("Content-Type", "text/event-stream")
				b := first
				if requests.Add(1) > 1 {
					b = final
				}
				for _, x := range []byte(b) {
					w.Write([]byte{x})
					w.(http.Flusher).Flush()
				}
			}))
			defer server.Close()
			p := scripted(turn, "")
			p.Next = func(ctx context.Context, replies []Reply, _ int) (*http.Response, error) {
				if len(replies) > 0 {
					if len(replies) != 2 || replies[0].CallID != "a" || replies[1].CallID != "b" {
						t.Fatal("order")
					}
					if !bytes.Contains(replies[1].Data, []byte(`"ev":0`)) || !bytes.Contains(replies[0].Data, []byte(`"ev":null`)) {
						t.Fatal("missing vs zero")
					}
				}
				req, _ := http.NewRequestWithContext(ctx, "POST", server.URL, nil)
				return server.Client().Do(req)
			}
			var calls []string
			p.Read = func(_ context.Context, q Query) (json.RawMessage, error) {
				calls = append(calls, q.CallID)
				data := receipt(turn, q)
				capture(t, q.CallID+".receipt.json", data)
				return data, nil
			}
			w := httptest.NewRecorder()
			report, err := new(Session).Run(t.Context(), w, turn, p)
			if requests.Load() != 2 || strings.Join(calls, ",") != "a,b" || len(report.VerifiedQueries) != 2 {
				t.Fatalf("requests %d tools %v err %v %s", requests.Load(), calls, err, w.Body)
			}
			if n == 0 {
				if err != nil || !strings.Contains(w.Body.String(), "当前手已核实") {
					t.Fatal(err)
				}
				check(t, w, report, "complete")
			} else {
				if !errors.Is(err, errIncomplete) || !strings.Contains(string(report.Attempt), "provider-network-unknown-spend") {
					t.Fatal(err)
				}
				check(t, w, report, "partial")
			}
			capture(t, name+".ndjson", w.Body.Bytes())
			t.Logf("provider=%d calls=%v refs=%d wire=%d bytes", requests.Load(), calls, len(report.VerifiedQueries), w.Body.Len())
		})
	}
}

func wait(t *testing.T, c <-chan struct{}) {
	t.Helper()
	select {
	case <-c:
	case <-time.After(4 * time.Second):
		t.Fatal("transition stuck")
	}
}

type observed struct {
	*httptest.ResponseRecorder
	first chan struct{}
}

func (w *observed) Flush() {
	w.ResponseRecorder.Flush()
	if strings.Contains(w.Body.String(), "首段") && w.first != nil {
		close(w.first)
		w.first = nil
	}
}
func TestStopAndRetry(t *testing.T) {
	s := new(Session)
	turn := fixture(3)
	first, closed := make(chan struct{}), make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, chunk(object{"content": "首段"}, nil))
		w.(http.Flusher).Flush()
		<-r.Context().Done()
		close(closed)
	}))
	defer server.CloseClientConnections()
	t.Cleanup(server.Close)
	p := scripted(turn, "")
	p.Next = func(ctx context.Context, _ []Reply, _ int) (*http.Response, error) {
		req, _ := http.NewRequestWithContext(ctx, "POST", server.URL, nil)
		return server.Client().Do(req)
	}
	w := &observed{httptest.NewRecorder(), first}
	finished := make(chan struct{})
	var report Report
	go func() { defer close(finished); report, _ = s.Run(t.Context(), w, turn, p) }()
	wait(t, first)
	if s.Cancel(turn.Turn, id(999)) || !s.Cancel(turn.Turn, turn.Attempt) {
		t.Fatal("stop identity")
	}
	retry := fixture(4)
	raw := `{"choices":[{"finish_reason":"stop","message":{"content":"重试成功"}}],"usage":{"prompt_tokens":9,"completion_tokens":2}}`
	w2 := httptest.NewRecorder()
	result, err := s.Run(t.Context(), w2, retry, scripted(retry, raw))
	if err != nil {
		t.Fatal(err)
	}
	wait(t, closed)
	wait(t, finished)
	check(t, w.ResponseRecorder, report, "cancelled")
	check(t, w2, result, "complete")
	if strings.Contains(w.Body.String(), `"type":"done"`) {
		t.Fatal("cancelled published")
	}
	capture(t, "stop.ndjson", w.Body.Bytes())
	capture(t, "retry.ndjson", w2.Body.Bytes())
	capture(t, "retry.json", []byte(raw))
	t.Log("first draft flushed while upstream open; upstream context cancelled; retry complete")
}

func TestLateTool(t *testing.T) {
	for _, mode := range []string{"switch", "disconnect", "revoke"} {
		t.Run(mode, func(t *testing.T) {
			s := new(Session)
			turn := fixture(5)
			turn.RequireValues = true
			p := scripted(turn, batch(turn))
			started, release, finished := make(chan struct{}), make(chan struct{}), make(chan struct{})
			var revoked atomic.Bool
			p.Allowed = func(context.Context) bool { return !revoked.Load() }
			var calls int
			p.Read = func(ctx context.Context, q Query) (json.RawMessage, error) {
				calls++
				close(started)
				<-release
				if mode != "revoke" && ctx.Err() == nil {
					t.Error("tool context live")
				}
				return receipt(turn, q), nil
			}
			w := httptest.NewRecorder()
			var report Report
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			go func() { defer close(finished); report, _ = s.Run(ctx, w, turn, p) }()
			wait(t, started)
			state := "failed"
			switch mode {
			case "switch":
				retry := fixture(6)
				retry.Combo = "AdKs"
				next := httptest.NewRecorder()
				result, err := s.Run(ctx, next, retry, scripted(retry, textSSE("新手牌")))
				if err != nil {
					t.Fatal(err)
				}
				check(t, next, result, "complete")
			case "disconnect":
				cancel()
				state = "interrupted"
			case "revoke":
				revoked.Store(true)
			}
			close(release)
			wait(t, finished)
			check(t, w, report, state)
			if calls != 1 || len(report.VerifiedQueries) > 0 || strings.Contains(w.Body.String(), `"type":"done"`) {
				t.Fatal("late reply accepted")
			}
			if mode == "switch" {
				capture(t, "switch.ndjson", w.Body.Bytes())
			}
		})
	}
}

func TestDelayedAuthorization(t *testing.T) {
	s := new(Session)
	early, next := fixture(12), fixture(13)
	entered, release, finished := make(chan struct{}), make(chan struct{}), make(chan struct{})
	p := scripted(early, textSSE("过期"))
	p.Allowed = func(context.Context) bool { close(entered); <-release; return true }
	old := httptest.NewRecorder()
	var prior error
	go func() { defer close(finished); _, prior = s.Run(t.Context(), old, early, p) }()
	wait(t, entered)
	w := httptest.NewRecorder()
	r, err := s.Run(t.Context(), w, next, scripted(next, textSSE("新提问")))
	close(release)
	wait(t, finished)
	if err != nil || prior != errStale || old.Body.Len() != 0 {
		t.Fatal(err, prior, old.Body.Len())
	}
	check(t, w, r, "complete")
	// Re-delivery of an accepted turn cannot trigger a second paid request.
	duplicate := httptest.NewRecorder()
	if _, err = s.Run(t.Context(), duplicate, next, scripted(next, "")); err != ErrBusy || duplicate.Body.Len() != 0 {
		t.Fatal("replayed", err)
	}
}
