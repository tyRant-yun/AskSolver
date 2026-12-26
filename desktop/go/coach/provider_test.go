package coach

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRejectBeforeDispatch(t *testing.T) {
	turn := fixture(7)
	turn.RequireValues = true
	first := batch(turn)
	bad := map[string]string{
		"missing-done":   strings.TrimSuffix(first, done),
		"duplicate-id":   strings.Replace(first, `"id":"b"`, `"id":"a"`, 1),
		"wrong-hand":     strings.Replace(first, "7d7h", "7c7h", 1),
		"write":          strings.Replace(first, "combo_", "job_", 1),
		"bad-utf8":       chunk(object{"content": "bad"}, nil) + "data: \xff\n\n" + done,
		"oversize":       "data: " + strings.Repeat("x", maxFrame) + "\n\n",
		"overwire":       strings.Repeat("data: "+strings.Repeat(" ", 16384)+`{"choices":[]}`+"\n\n", 513),
		"truncated-json": `{"choices":[`,
		"max-tokens":     strings.Replace(first, `"finish_reason":"tool_calls"`, `"finish_reason":"length"`, 1),
		"unapproved":     first,
	}
	bad["conflicting-id"] = chunk(object{"tool_calls": []object{tool(0, "wrong", "", "")}}, nil) + first
	bad["job-cancel"] = chunk(object{"tool_calls": []object{tool(0, "cancel", "job_cancel", `{"jobId":"00000000-0000-4000-8000-000000000010"}`)}}, "tool_calls") + done
	bad["duplicate-field"] = chunk(object{"tool_calls": []object{tool(0, "n", "node_inspect", strings.Replace(args(turn, false), "{", `{"path":[],`, 1))}}, "tool_calls") + done
	for name, body := range bad {
		t.Run(name, func(t *testing.T) {
			current := turn
			if name == "unapproved" {
				current.RequireValues = false
			}
			p := scripted(current, body)
			p.Read = func(context.Context, Query) (json.RawMessage, error) { t.Fatal("untrusted dispatch"); return nil, nil }
			w := httptest.NewRecorder()
			report, err := new(Session).Run(t.Context(), w, current, p)
			if err == nil {
				t.Fatal("accepted")
			}
			check(t, w, report, "partial")
		})
	}
}
func TestMissingOrWrongReceipt(t *testing.T) {
	turn := fixture(8)
	turn.RequireValues = true
	for _, which := range []string{"null", "seat", "source", "deferred"} {
		t.Run(which, func(t *testing.T) {
			p := scripted(turn, batch(turn))
			p.Read = func(_ context.Context, q Query) (json.RawMessage, error) {
				raw := receipt(turn, q)
				if !q.IncludeValues {
					return raw, nil
				}
				var row object
				json.Unmarshal(raw, &row)
				identity := row["node"].(object)["harnessIdentity"].(object)
				switch which {
				case "null":
					row["eq"] = nil
				case "seat":
					row["seat"] = 1
				case "source":
					identity["contextId"] = strings.Repeat("f", 64)
				case "deferred":
					identity["valueAvailability"] = "stored-deferred"
				}
				return encode(row), nil
			}
			w := httptest.NewRecorder()
			r, err := new(Session).Run(t.Context(), w, turn, p)
			check(t, w, r, "partial")
			if which == "null" {
				if err != errMissing || len(r.VerifiedQueries) != 2 {
					t.Fatal("lost partial value provenance")
				}
				capture(t, "missing.ndjson", w.Body.Bytes())
			} else if err != errMismatch || len(r.VerifiedQueries) != 1 {
				t.Fatal("wrong receipt accepted")
			}
		})
	}
}
func TestResponses(t *testing.T) {
	turn := fixture(9)
	turn.Protocol = Responses
	raw := `{"status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"本轮结论"}]}],"usage":{"input_tokens":8,"output_tokens":3}}`
	delta := `data: {"type":"response.output_text.delta","delta":"本轮"}` + "\n\n"
	final := delta + `data: {"type":"response.completed","response":` + raw + "}\n\n"
	for _, body := range []string{final, raw} {
		w := httptest.NewRecorder()
		r, err := new(Session).Run(t.Context(), w, turn, scripted(turn, body))
		if err != nil || !strings.Contains(w.Body.String(), "本轮结论") {
			t.Fatal(err)
		}
		check(t, w, r, "complete")
		if body == final {
			capture(t, "responses.sse", []byte(body))
			capture(t, "responses.ndjson", w.Body.Bytes())
		}
	}
	if _, err := decode(t.Context(), response(delta+done), Responses, func(string) error { return nil }); err == nil {
		t.Fatal("delta became final")
	}
}
func TestReplayIDAndDeadline(t *testing.T) {
	turn := fixture(8)
	turn.RequireValues = true
	p := scripted(turn, batch(turn))
	w := httptest.NewRecorder()
	r, err := new(Session).Run(t.Context(), w, turn, p)
	if err != errProtocol || len(r.VerifiedQueries) != 2 {
		t.Fatal("ID replay not stopped", err)
	}
	ctx, cancel := context.WithCancelCause(t.Context())
	defer cancel(nil)
	p.Next = func(context.Context, []Reply, int) (*http.Response, error) {
		cancel(context.DeadlineExceeded)
		return nil, context.DeadlineExceeded
	}
	w = httptest.NewRecorder()
	r, err = new(Session).Run(ctx, w, turn, p)
	if err != context.DeadlineExceeded || !strings.Contains(string(r.Attempt), "TIME_LIMIT") {
		t.Fatal("deadline not recorded")
	}
}
