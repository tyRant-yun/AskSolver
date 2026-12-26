package coach

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// W1 is public synthetic CPU data. Default to the minimized recording.
// AS_COACH_W1 enables full canonical Product receipts from separate opens.
type sample struct {
	Archive string
	Focus   struct {
		Combo string
		Seat  int
	}
	Identity, Strategy, Values json.RawMessage
}

func recorded(t *testing.T, name string) sample {
	t.Helper()
	path := "testdata/w1-river.json"
	if dir := os.Getenv("AS_COACH_W1"); dir != "" {
		path = filepath.Join(dir, name+".json")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var x sample
	if err = json.Unmarshal(b, &x); err != nil {
		t.Fatal(err)
	}
	return x
}
func (x sample) request(n int) StudyTurn {
	var v struct {
		Node struct {
			Evaluation struct{ EvaluatorSha256 string }
		}
	}
	if err := json.Unmarshal(x.Values, &v); err != nil {
		panic(err)
	}
	tr := fixture(n)
	tr.Identity = x.Identity
	tr.Combo = x.Focus.Combo
	tr.RequireValues = true
	return StudyTurn{Turn: tr, Panel: "strategy", WorkspaceID: "public-W1", ArchiveSHA256: x.Archive, EvaluatorSHA256: v.Node.Evaluation.EvaluatorSha256,
		IntentSHA256: digest([]byte("synthetic same hand EV and EQ")), Selection: &Selection{Seat: x.Focus.Seat, Combo: x.Focus.Combo}}
}
func adapter(t *testing.T, dir string) *Adapter {
	t.Helper()
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { root.Close() })
	return &Adapter{Journal: Directory{root}}
}
func (x sample) ports(t *testing.T, req StudyTurn, finish string) *Ports {
	t.Helper()
	p := scripted(req.Turn, "")
	p.Read = func(ctx context.Context, q Query) (json.RawMessage, error) {
		if ctx.Err() != nil || q.Operation != "combo.inspect" {
			t.Fatal("bad dispatch")
		}
		if q.IncludeValues {
			return x.Values, nil
		}
		return x.Strategy, nil
	}
	p.Next = func(ctx context.Context, replies []Reply, _ int) (*http.Response, error) {
		if len(replies) == 0 {
			if req.ParentAttempt != "" {
				t.Fatal("continued without fresh values")
			}
			raw := args(req.Turn, true)
			return response(chunk(object{"tool_calls": []object{tool(0, "selected", "combo_inspect", raw)}}, "tool_calls") + done), nil
		}
		if len(replies) != 1 || (req.ParentAttempt != "") != (replies[0].CallID == "") ||
			!bytes.Contains(replies[0].Data, []byte(digest(x.Values))) || !bytes.Contains(replies[0].Data, []byte("tiny action EV")) {
			t.Fatal("wrong source or old call")
		}
		return response(finish), nil
	}
	return &p
}
func TestPolicyReopen(t *testing.T) {
	dir := t.TempDir()
	x := recorded(t, "river0")
	req := x.request(41)
	capture(t, "w1-strategy.json", x.Strategy)
	capture(t, "w1-values.json", x.Values)
	raw, _ := os.ReadFile("testdata/w1-river.json")
	var minimal sample
	if err := json.Unmarshal(raw, &minimal); err != nil {
		t.Fatal(err)
	}
	// Compare the trimmed local sample against the independently read full
	// Product response, including all unrounded supplied numeric fields.
	for _, records := range [][2]json.RawMessage{{minimal.Values, x.Values}, {minimal.Strategy, x.Strategy}} {
		var compact, full object
		if json.Unmarshal(records[0], &compact) != nil || json.Unmarshal(records[1], &full) != nil {
			t.Fatal("bad recording")
		}
		for k, v := range compact {
			if k == "node" {
				for key, want := range v.(object) {
					if !bytes.Equal(encode(want), encode(full[k].(object)[key])) {
						t.Fatal("changed node", key)
					}
				}
			} else if !bytes.Equal(encode(v), encode(full[k])) {
				t.Fatal("changed field", k)
			}
		}
	}
	p := x.ports(t, req, strings.TrimSuffix(textSSE("尚未完成的草稿"), done))
	w := httptest.NewRecorder()
	report, err := adapter(t, dir).Run(t.Context(), w, req, *p)
	if err != errIncomplete || report.CheckpointError != nil || !bytes.Contains(report.Attempt, []byte("explicit-continue")) {
		t.Fatal(err, report.CheckpointError, w.Body)
	}
	check(t, w, report, "partial")
	capture(t, "w1-broken.ndjson", w.Body.Bytes())
	// A new OS process opens the same journal, with different view revision,
	// turn and attempt. It must not inherit any in-memory results.
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(t.Context(), exe, "-test.run=^TestPolicyReopenChild$", "-test.v")
	cmd.Env = append(os.Environ(), "AS_COACH_CHILD="+dir)
	b, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatal(string(b), err)
	}
	if !bytes.Contains(b, []byte("fresh continuation verified")) {
		t.Fatal(string(b))
	}
	t.Log(string(b))
	// The first process must see consumption by the other process.
	again := x.request(43)
	again.ParentAttempt = req.Attempt
	retry := httptest.NewRecorder()
	if _, err = adapter(t, dir).Run(t.Context(), retry, again, *p); !errors.Is(err, ErrBusy) || retry.Body.Len() != 0 {
		t.Fatal("duplicate paid retry", err)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		raw, err := os.ReadFile(filepath.Join(dir, entry.Name()))
		if err != nil {
			t.Fatal(err)
		}
		if !hexID.MatchString(entry.Name()) || len(raw) > 192 {
			t.Fatal("unbounded journal")
		}
		for _, v := range []string{req.WorkspaceID, req.Combo, req.IntentSHA256, req.Turn.Turn, req.AuthorizationScopeSHA256, req.ArchiveSHA256, "PRIVATE_TEST", "草稿", "actionEv"} {
			if bytes.Contains(raw, []byte(v)) {
				t.Fatal("raw source in journal")
			}
		}
	}
}

func TestPolicyReopenChild(t *testing.T) {
	dir := os.Getenv("AS_COACH_CHILD")
	if dir == "" {
		t.Skip("started by TestPolicyReopen")
	}
	x := recorded(t, "river1")
	parent := x.request(41)
	req := x.request(42)
	req.ParentAttempt = parent.Attempt
	a := adapter(t, dir)
	p := x.ports(t, req, textSSE("当前选择的权益为零。单靠 EV 微差不能判为失误。"))
	paid, values, strategy := 0, 0, 0
	next, read := p.Next, p.Read
	p.Next = func(c context.Context, r []Reply, m int) (*http.Response, error) { paid++; return next(c, r, m) }
	p.Read = func(c context.Context, q Query) (json.RawMessage, error) {
		if q.IncludeValues {
			values++
		} else {
			strategy++
		}
		return read(c, q)
	}
	// Same original request after restart cannot contact the provider again.
	if _, err := a.Run(t.Context(), httptest.NewRecorder(), parent, *p); !errors.Is(err, ErrBusy) {
		t.Fatal(err)
	}
	for name, change := range map[string]func(*StudyTurn){
		"panel":      func(r *StudyTurn) { r.Panel = "ev" },
		"workspace":  func(r *StudyTurn) { r.WorkspaceID += "x" },
		"archive":    func(r *StudyTurn) { r.ArchiveSHA256 = digest([]byte("replaced")) },
		"evaluator":  func(r *StudyTurn) { r.EvaluatorSHA256 = digest([]byte("other reader")) },
		"selection":  func(r *StudyTurn) { r.Selection = nil },
		"combo":      func(r *StudyTurn) { r.Combo = "QsAs"; r.Selection = &Selection{Seat: 1, Combo: r.Combo} },
		"permission": func(r *StudyTurn) { r.AuthorizationScopeSHA256 = digest([]byte("other")) },
		"narrowed":   func(r *StudyTurn) { r.RequireValues = false },
		"intent":     func(r *StudyTurn) { r.IntentSHA256 = digest([]byte("new intent")) },
		"path": func(r *StudyTurn) {
			r.Identity = bytes.Replace(r.Identity, []byte(`"path":[0]`), []byte(`"path":[1]`), 1)
		},
	} {
		changed := req
		change(&changed)
		if _, err := a.Reopen(t.Context(), changed, *p); err == nil {
			t.Fatal("accepted", name)
		}
	}
	if os.Getenv("AS_COACH_W1") != "" {
		other := recorded(t, "flop0").request(42)
		other.ParentAttempt = parent.Attempt
		if _, err := a.Reopen(t.Context(), other, *p); err == nil {
			t.Fatal("accepted other W1 archive")
		}
	}
	denied := *p
	denied.Allowed = func(context.Context) bool { return false }
	if _, err := a.Reopen(t.Context(), req, denied); err == nil || paid+strategy+values != 0 {
		t.Fatal("unauthorized read")
	}
	// Even a previously authentic result from the same hand is not a
	// strategy-only receipt. Never expose its historical ready state.
	stale := *p
	stale.Read = func(context.Context, Query) (json.RawMessage, error) { return x.Values, nil }
	if _, err := a.Reopen(t.Context(), req, stale); err != errMismatch {
		t.Fatal("accepted old ready receipt", err)
	}
	late := *p
	late.Read = func(ctx context.Context, q Query) (json.RawMessage, error) {
		a.Invalidate()
		if ctx.Err() == nil {
			t.Fatal("preview not cancelled")
		}
		return x.Strategy, nil
	}
	if _, err := a.Reopen(t.Context(), req, late); err == nil {
		t.Fatal("late preview accepted")
	}
	preview, err := a.Reopen(t.Context(), req, *p)
	if err != nil || paid != 0 || strategy != 1 || values != 0 || !bytes.Contains(preview.Data, []byte(`"eq":null`)) {
		t.Fatal("reopen", err)
	}
	capture(t, "w1-preview.json", preview.Data)
	w := httptest.NewRecorder()
	report, err := a.Run(t.Context(), w, req, *p)
	if err != nil || report.CheckpointError != nil || paid != 1 || values != 1 {
		t.Fatal("continue", err, report.CheckpointError, w.Body)
	}
	check(t, w, report, "complete")
	capture(t, "w1-resumed.ndjson", w.Body.Bytes())
	// Completed explanations may be inspected offline, not paid again.
	follow := x.request(44)
	follow.ParentAttempt = req.Attempt
	if _, err := a.Reopen(t.Context(), follow, *p); err != nil {
		t.Fatal(err)
	}
	if _, err := a.Run(t.Context(), httptest.NewRecorder(), follow, *p); err == nil || paid != 1 {
		t.Fatal("completed attempt paid again")
	}
	t.Log("fresh continuation verified: 11 stale/denied contexts blocked, strategy-only reopen, 1 live value query, 1 explicit provider request")
}

func TestPolicyBoundaries(t *testing.T) {
	x := recorded(t, "river0")
	req := x.request(50)
	for _, mode := range []string{"length", "missing", "evaluator", "switch", "stop"} {
		t.Run(mode, func(t *testing.T) {
			a := adapter(t, t.TempDir())
			p := x.ports(t, req, chunk(object{"content": "草稿"}, "length")+done)
			paid := 0
			next, read := p.Next, p.Read
			p.Next = func(c context.Context, r []Reply, m int) (*http.Response, error) { paid++; return next(c, r, m) }
			p.Read = func(c context.Context, q Query) (json.RawMessage, error) {
				if mode == "missing" {
					return x.Strategy, nil
				}
				if mode == "evaluator" {
					return bytes.ReplaceAll(x.Values, []byte(req.EvaluatorSHA256), []byte(strings.Repeat("f", 64))), nil
				}
				// A legitimate read started before cancellation; its reply is late.
				data, err := read(c, q)
				if mode == "switch" {
					a.Invalidate()
				}
				if mode == "stop" {
					if !a.Cancel(req.Turn.Turn, req.Attempt) {
						t.Fatal("not stopped")
					}
				}
				if (mode == "switch" || mode == "stop") && c.Err() == nil {
					t.Fatal("tool context not cancelled")
				}
				return data, err
			}
			w := httptest.NewRecorder()
			report, err := a.Run(t.Context(), w, req, *p)
			if err == nil || report.CheckpointError != nil {
				t.Fatal("expected incomplete", err)
			}
			if mode == "length" {
				if paid != 2 || !bytes.Contains(report.Attempt, []byte("provider-length")) {
					t.Fatal("extra generation")
				}
			} else if paid != 1 {
				t.Fatal("hidden provider retry")
			}
			if mode == "switch" || mode == "stop" {
				if len(report.VerifiedQueries) > 0 || bytes.Contains(w.Body.Bytes(), []byte(`"type":"done"`)) {
					t.Fatal("late result")
				}
			}
			if mode == "evaluator" && err != errMismatch || mode == "missing" && err != errMissing {
				t.Fatal(err)
			}
			capture(t, "w1-"+mode+".ndjson", w.Body.Bytes())
		})
	}
}
