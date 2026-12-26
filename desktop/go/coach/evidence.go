package coach

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"
)

type object = map[string]any

var (
	errDenied   = errors.New("tool or scope denied")
	errMismatch = errors.New("evidence mismatch")
	errMissing  = errors.New("missing values")
	hexID       = regexp.MustCompile("^[0-9a-f]{64}$")
	uuid        = regexp.MustCompile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")
	card        = regexp.MustCompile("^[2-9TJQKA][cdhs]$")
	action      = regexp.MustCompile("^(fold|call|check|(bet|raise)-to:[1-9][0-9]{0,9})$")
)

func digest(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

// Turn is assembled by the trusted host, never deserialized from the provider.
// Identity is the authenticated HarnessNodeIdentity returned by view.current.
type Turn struct {
	Conversation, Turn, Attempt, Revision, AuthorizationScopeSHA256 string
	Identity                                                        json.RawMessage
	Combo                                                           string
	RequireValues                                                   bool // explicit request for both EV and EQ of this physical hand
	Protocol                                                        Protocol
}
type scope struct {
	Turn
	identity       object
	study          string
	path           []any
	seat           int
	board, actions []string
	evaluator      string
}

func freeze(t Turn) (scope, error) {
	var i struct {
		Version, StudyID, GameID, ContextID, Kind, ArchiveKind, ValueAvailability, Scope, Encoding string
		Path                                                                                       []any
		Seat, Actor                                                                                *int
		RootBoard, Board, Actions                                                                  []string
	}
	var raw object
	if !uuid.MatchString(t.Conversation) || !uuid.MatchString(t.Turn) || !uuid.MatchString(t.Attempt) || !uuid.MatchString(t.Revision) ||
		!hexID.MatchString(t.AuthorizationScopeSHA256) || t.Protocol != Chat && t.Protocol != Responses ||
		len(t.Identity) > 8192 || json.Unmarshal(t.Identity, &i) != nil || json.Unmarshal(t.Identity, &raw) != nil ||
		i.Version != "asksolver-harness/1" || !hexID.MatchString(i.StudyID) || !hexID.MatchString(i.GameID) || !hexID.MatchString(i.ContextID) ||
		i.Seat == nil || i.Actor == nil || *i.Seat != *i.Actor || *i.Seat < 0 || *i.Seat > 1 || i.Kind != "decision" ||
		len(i.Actions) == 0 || len(i.Actions) > 32 || i.Path == nil || len(i.Path) > 96 || len(i.RootBoard) < 3 || len(i.Board) > 5 ||
		len(t.Combo) != 4 || !card.MatchString(t.Combo[:2]) || !card.MatchString(t.Combo[2:]) {
		return scope{}, errMismatch
	}
	board := slices.Clone(i.RootBoard)
	for _, v := range i.Path {
		switch x := v.(type) {
		case float64:
			if x < 0 || x > 255 || x != float64(int(x)) {
				return scope{}, errMismatch
			}
		case string:
			board = append(board, x)
		default:
			return scope{}, errMismatch
		}
	}
	if !slices.Equal(board, i.Board) {
		return scope{}, errMismatch
	}
	seen := map[string]bool{}
	for _, v := range append(slices.Clone(board), t.Combo[:2], t.Combo[2:]) {
		if seen[v] || !card.MatchString(v) {
			return scope{}, errMismatch
		}
		seen[v] = true
	}
	for _, v := range i.Actions {
		if seen[v] || !action.MatchString(v) {
			return scope{}, errMismatch
		}
		seen[v] = true
	}
	return scope{Turn: t, identity: raw, study: i.StudyID, path: i.Path, seat: *i.Seat, board: board, actions: i.Actions}, nil
}
func (s scope) ref(combo bool) object {
	r := object{"studyId": s.study, "path": s.path}
	if combo {
		r["seat"] = s.seat
		r["combo"] = s.Combo
	}
	return r
}
func (s scope) sameHand(c string) bool { return c == s.Combo || c == s.Combo[2:]+s.Combo[:2] }

type Query struct {
	CallID, Operation string
	Input             json.RawMessage
	IncludeValues     bool
}
type Reply struct {
	Query
	Data json.RawMessage
}

// Reject duplicate keys, case aliases, nulls and unknown fields. Pass the
// canonical checked object to the reader instead of reparsing provider text.
func (s scope) query(c call) (Query, error) {
	combo := c.Name == "combo_inspect"
	if !combo && c.Name != "node_inspect" {
		return Query{}, errDenied
	}
	if c.ID == "" || len(c.ID) > 256 || len(c.Arguments) > 80000 {
		return Query{}, errProtocol
	}
	d := json.NewDecoder(strings.NewReader(c.Arguments))
	if t, err := d.Token(); err != nil || t != json.Delim('{') {
		return Query{}, errProtocol
	}
	args := object{}
	for d.More() {
		k, err := d.Token()
		key, ok := k.(string)
		if err != nil || !ok || args[key] != nil {
			return Query{}, errProtocol
		}
		var v any
		if d.Decode(&v) != nil || v == nil {
			return Query{}, errProtocol
		}
		switch key {
		case "studyId":
			if v != s.study {
				return Query{}, errDenied
			}
		case "path":
			if !reflect.DeepEqual(v, s.path) {
				return Query{}, errDenied
			}
		case "seat":
			if !combo || v != float64(s.seat) {
				return Query{}, errDenied
			}
		case "combo":
			hand, _ := v.(string)
			if !combo || !s.sameHand(hand) {
				return Query{}, errDenied
			}
		case "includeValues":
			b, ok := v.(bool)
			if !ok || b && (!combo || !s.RequireValues) {
				return Query{}, errDenied
			}
		default:
			return Query{}, errDenied
		}
		args[key] = v
	}
	if end, err := d.Token(); err != nil || end != json.Delim('}') {
		return Query{}, errProtocol
	}
	if _, err := d.Token(); err != io.EOF || args["studyId"] == nil || args["path"] == nil || combo && (args["seat"] == nil || args["combo"] == nil) {
		return Query{}, errProtocol
	}
	b, _ := json.Marshal(args)
	return Query{c.ID, strings.Replace(c.Name, "_", ".", 1), b, args["includeValues"] == true}, nil
}

func (s scope) sameNode(id object) bool {
	if len(id) != len(s.identity) {
		return false
	}
	for k, v := range s.identity {
		if k != "valueAvailability" && k != "evaluatorSha256" && !reflect.DeepEqual(id[k], v) {
			return false
		}
	}
	return true
}
func distribution(p []*float64, n int) bool {
	if len(p) != n {
		return false
	}
	sum := 0.0
	for _, x := range p {
		if x == nil || *x < 0 || *x > 1 {
			return false
		}
		sum += *x
	}
	return sum >= 0.99999 && sum <= 1.00001
}

type fact struct {
	visual, reference object
	ready             bool
}

// Decode only the public projection of an authenticated canonical TS receipt.
// Unknown or unrequested values stay null, including the zero-reach case.
func (s scope) verify(q Query, raw json.RawMessage) (fact, error) {
	if len(raw) > maxFrame || !utf8.Valid(raw) {
		return fact{}, errMismatch
	}
	combo := q.Operation == "combo.inspect"
	var row struct {
		Node      json.RawMessage
		Seat      *int
		Combo     string
		JointMass *float64
		Strategy  []*float64
		EV, EQ    *float64
		ActionEv  []*float64
	}
	data := raw
	if combo {
		if json.Unmarshal(raw, &row) != nil || row.Seat == nil || *row.Seat != s.seat || !s.sameHand(row.Combo) || row.JointMass == nil || *row.JointMass <= 0 {
			return fact{}, errMismatch
		}
		data = row.Node
	}
	var node struct {
		StudyID, GameID string
		Path            []any
		HarnessIdentity object
		Board, Actions  []string
		Actor           *int
		Frequencies     []*float64
		PotBb           *float64
		Evaluation      *struct{ Method, ArchiveSha256, EvaluatorSha256 string }
	}
	if json.Unmarshal(data, &node) != nil || node.StudyID != s.study || node.GameID != s.identity["gameId"] || !reflect.DeepEqual(node.Path, s.path) ||
		!s.sameNode(node.HarnessIdentity) || !slices.Equal(node.Board, s.board) || !slices.Equal(node.Actions, s.actions) ||
		node.Actor == nil || *node.Actor != s.seat || node.PotBb == nil || *node.PotBb < 0 {
		return fact{}, errMismatch
	}
	if !distribution(node.Frequencies, len(s.actions)) || combo && !distribution(row.Strategy, len(s.actions)) {
		return fact{}, errMismatch
	}
	id := node.HarnessIdentity
	if s.evaluator != "" && !q.IncludeValues && (id["valueAvailability"] != "deferred" || id["evaluatorSha256"] != nil || node.Evaluation != nil ||
		row.EV != nil || row.EQ != nil || row.ActionEv != nil) {
		return fact{}, errMismatch
	}
	v := s.ref(combo)
	v["kind"] = "strategy"
	v["seat"] = s.seat
	v["board"] = node.Board
	v["potBb"] = node.PotBb
	v["actions"] = node.Actions
	v["frequencies"] = node.Frequencies
	v["strategy"] = row.Strategy
	v["ev"] = nil
	v["eq"] = nil
	v["actionEv"] = nil
	ready := false
	if combo && q.IncludeValues {
		switch id["valueAvailability"] {
		case "archived-ready":
			if id["archiveKind"] != "legacy-valued" || id["evaluatorSha256"] != nil {
				return fact{}, errMismatch
			}
		case "fixed-policy-ready":
			e := node.Evaluation
			if id["archiveKind"] == "legacy-valued" || e == nil || e.Method != "fixed-subtree-native/1" || e.ArchiveSha256 != s.study || !hexID.MatchString(e.EvaluatorSha256) || e.EvaluatorSha256 != id["evaluatorSha256"] || (s.evaluator != "" && e.EvaluatorSha256 != s.evaluator) {
				return fact{}, errMismatch
			}
		default:
			if s.evaluator != "" && (id["valueAvailability"] != "deferred" || id["evaluatorSha256"] != nil || node.Evaluation != nil) {
				return fact{}, errMismatch
			}
			if row.EV != nil || row.EQ != nil || row.ActionEv != nil {
				return fact{}, errMismatch
			}
		}
		if row.EQ != nil && (*row.EQ < 0 || *row.EQ > 1) || row.ActionEv != nil && len(row.ActionEv) != len(s.actions) {
			return fact{}, errMismatch
		}
		v["ev"] = row.EV
		v["eq"] = row.EQ
		v["actionEv"] = row.ActionEv
		ready = row.EV != nil && row.EQ != nil
	}
	ref := object{"receiptSha256": digest(raw), "operation": q.Operation, "identity": id, "querySha256": digest(q.Input), "read": "authenticated"}
	return fact{v, ref, ready}, nil
}

func (f fact) reply(input Query) Reply {
	projected := object{"evidence": f.reference, "strategy": f.visual}
	if f.ready {
		projected["interpretation"] = "Fixed continuation policy. A tiny action EV difference alone does not establish a mistake, a recommendation, or convergence."
	}
	data, _ := json.Marshal(projected)
	return Reply{input, data}
}
