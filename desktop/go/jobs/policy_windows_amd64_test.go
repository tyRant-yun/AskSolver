package jobs

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"testing"
	"time"
)

// Distinct reader builds: pin both identities and compare all projected values exactly.
const w1Evaluator = "a35c358e6453106d89b8e7a8c86bfd4741e6fa27106d63c7a786d3cfef9ac6eb"
const compactEvaluator = "f69fdbee9529a13be3439b0ccd264c51cfd53dd2008c71505dbd96f3c3e03f2a"

type reference struct {
	Queries []struct {
		Path             []any
		Seat             int
		Strategy, Values rangeReply
	}
}

func loadFixture(t *testing.T, root, street string) (string, PolicySource, reference) {
	t.Helper()
	load := func(name string, dest any) {
		b, e := os.ReadFile(filepath.Join(root, street, name))
		check(t, e)
		check(t, json.Unmarshal(b, dest))
	}
	var r struct {
		GameID, ManifestSHA256, PhysicalPolicySHA256 string
		FrozenSource                                 struct{ InputSHA256 string }
	}
	var ref reference
	load("policy.json", &r)
	load("queries.json", &ref)
	identity := request(1).Identity
	identity.Attempt = 2
	identity.InputSHA256 = r.FrozenSource.InputSHA256
	sha := "dbe7faec618bc85018b17836d81795b42161e6834ceb62f6df4ac25d468d5ec5"
	if street == "flop" {
		sha = "fd87e1edc0ba8a72fb070abefe6af7c491f2e3ee006e22c926a9ba41b8ad1b7c"
	}
	src := PolicySource{Identity: identity, EvaluatorSHA256: compactEvaluator, ManifestSHA256: r.ManifestSHA256, FileSHA256: sha, GameID: r.GameID, PhysicalPolicySHA256: r.PhysicalPolicySHA256}
	return filepath.Join(root, street, "policy.rls"), src, ref
}

func compareW1(t *testing.T, ref reference, view PolicyView) {
	t.Helper()
	seats := 0
	for _, q := range ref.Queries {
		if pathKey(q.Path) != pathKey(view.Selection.Path) {
			continue
		}
		want := q.Strategy
		if view.EvaluatorSHA256 != "" {
			want = q.Values
			if want.Evaluation.ArchiveSHA256 != view.Selection.ManifestSHA256 || want.Evaluation.EvaluatorSHA256 != w1Evaluator || view.EvaluatorSHA256 != compactEvaluator {
				t.Fatal("evaluator mismatch")
			}
		}
		if !reflect.DeepEqual(view.Node, want.Node) || !reflect.DeepEqual(view.Rows[q.Seat], want.Rows) {
			t.Fatalf("W1 mismatch path=%s seat=%d phase=%s", pathKey(q.Path), q.Seat, view.Node.ValueStatus)
		}
		seats |= 1 << q.Seat
	}
	if seats != 3 {
		t.Fatal("missing reference")
	}
}
func TestPolicySession(t *testing.T) {
	root := os.Getenv("AS_JOBS_POLICY_ROOT")
	if root == "" {
		t.Skip("opt-in W1 policy copies")
	}
	for _, street := range []string{"turn", "flop"} {
		t.Run(street, func(t *testing.T) {
			archive, src, ref := loadFixture(t, root, street)
			ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
			defer cancel()
			start := time.Now()
			s, err := OpenPolicy(ctx, root, archive, src, 128<<20)
			check(t, err)
			defer s.Close()
			q := Selection{Identity: src.Identity, ManifestSHA256: src.ManifestSHA256, Revision: 1, Path: []any{}, Seat: 0, Hand: "7d7h"}
			c, err := s.Select(q)
			check(t, err)
			strategy, err := c.Strategy(ctx)
			check(t, err)
			t.Logf("open-to-first-strategy=%s actor=%d frequencies=%v rows=%d+%d", time.Since(start), *strategy.Node.Actor, strategy.Node.Frequencies, len(strategy.Rows[0]), len(strategy.Rows[1]))
			compareW1(t, ref, strategy)
			if s.hybrid != nil || strategy.Node.ValueStatus != "deferred" {
				t.Fatal("premature evaluator")
			}
			old := q
			old.Attempt--
			old.Revision++
			if _, err = s.Select(old); !errors.Is(err, ErrIdentity) || !c.Current() {
				t.Fatal("stale attempt replaced current")
			}
			old = q
			old.InputSHA256 = strings.Repeat("0", 64)
			old.Revision++
			if _, err = s.Select(old); !errors.Is(err, ErrIdentity) {
				t.Fatal("foreign input")
			}
			if _, err = s.Select(q); !errors.Is(err, ErrStale) {
				t.Fatal("revision replay")
			}
			async := func(c *Cursor) <-chan error {
				result := make(chan error, 1)
				go func() {
					v, e := c.Values(ctx)
					if e != nil && v.Node.ValueStatus != "" {
						e = errors.New("data on failed response")
					}
					result <- e
				}()
				return result
			}
			if street == "turn" {
				v, err := c.Values(ctx)
				check(t, err)
				t.Logf("open-to-values=%s evBb=%v eq=%v", time.Since(start), []float64{*v.Node.EV[0], *v.Node.EV[1]}, []float64{*v.Node.EQ[0], *v.Node.EQ[1]})
				compareW1(t, ref, v)
				repeat, err := c.Values(ctx)
				check(t, err)
				compareW1(t, ref, repeat)
				q.Revision++
				q.Path = []any{999}
				bad, err := s.Select(q)
				check(t, err)
				if _, err = bad.Strategy(ctx); !errors.Is(err, ErrPolicyQuery) {
					t.Fatal("invalid path", err)
				}
				q.Revision++
				q.Path = []any{}
				q.Hand = "4d4s"
				bad, err = s.Select(q)
				check(t, err)
				if _, err = bad.Strategy(ctx); !errors.Is(err, ErrPolicyQuery) {
					t.Fatal("absent combo", err)
				}
				q.Path = []any{0, 0, "2c"}
			} else {
				// Trigger a real pair of subscriptions. Switch without waiting for the root.
				pending := async(c)
				for !c.ValuesPending() {
					select {
					case e := <-pending:
						t.Fatal("no in-flight window", e)
					case <-ctx.Done():
						t.Fatal(ctx.Err())
					case <-time.After(time.Millisecond):
					}
				}
				switched := time.Now()
				q.Revision++
				q.Path = []any{0, 0, "2c", 0, 0, "2h"}
				q.Seat = 1
				q.Hand = "9hTd"
				next, err := s.Select(q)
				check(t, err)
				c.Cancel() // late UI cancellation of the previous cursor only
				v, err := next.Strategy(ctx)
				check(t, err)
				compareW1(t, ref, v)
				if err = <-pending; !errors.Is(err, ErrStale) {
					t.Fatal("late values escaped", err)
				}
				t.Logf("switch-to-strategy-and-stale-release=%s", time.Since(switched))
			}
			q.Revision++
			q.Seat = 1
			q.Hand = "9hTd"
			next, err := s.Select(q)
			check(t, err)
			c.Cancel()
			if _, err = c.Values(ctx); !errors.Is(err, ErrStale) {
				t.Fatal("stale read", err)
			}
			st, err := next.Strategy(ctx)
			check(t, err)
			compareW1(t, ref, st)
			v, err := next.Values(ctx)
			check(t, err)
			compareW1(t, ref, v)
			if !next.Current() {
				t.Fatal("late cancellation of next attempt")
			}
			check(t, s.Close())
			if _, err = s.Select(q); !errors.Is(err, ErrClosed) {
				t.Fatal("session reopened")
			}
			if next.Current() {
				t.Fatal("active after close")
			}
			for _, p := range []*policyPipe{s.strategy, s.hybrid} {
				select {
				case <-p.done:
				default:
					t.Fatal("live worker")
				}
			}
			got, _, err := archiveHash(ctx, archive)
			check(t, err)
			if got != src.FileSHA256 {
				t.Fatal("archive changed")
			}
		})
	}
}

// Exercise a live tree without invoking a real solve. C10 covers host crash;
// here the shutdown must drain the in-flight hybrid lane as well.
func TestPolicyStop(t *testing.T) {
	root := os.Getenv("AS_JOBS_POLICY_ROOT")
	if root == "" {
		t.Skip("opt-in W1 policy copies")
	}
	path, src, _ := loadFixture(t, root, "flop")
	ctx := within(t)
	bad := src
	bad.FileSHA256 = strings.Repeat("a", 64)
	if _, err := OpenPolicy(ctx, root, path, bad, 128<<20); !errors.Is(err, ErrIdentity) {
		t.Fatal("bad digest")
	}
	s, err := OpenPolicy(ctx, root, path, src, 128<<20)
	check(t, err)
	defer s.Close()
	// Opening for write must fail while the reader holds its source.
	if f, err := os.OpenFile(path, os.O_WRONLY, 0); err == nil {
		f.Close()
		t.Fatal("unguarded source")
	} else if !errors.Is(err, syscall.Errno(32)) {
		t.Fatal(err)
	}
	c, err := s.Select(Selection{Identity: src.Identity, ManifestSHA256: src.ManifestSHA256, Revision: 1, Path: []any{}, Seat: 0, Hand: "7d7h"})
	check(t, err)
	_, err = c.Strategy(ctx)
	check(t, err)
	done := make(chan error, 1)
	go func() { _, e := c.Values(ctx); done <- e }()
	for !c.ValuesPending() {
		select {
		case e := <-done:
			t.Fatal("not pending", e)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-time.After(time.Millisecond):
		}
	}
	start := time.Now()
	check(t, s.Close())
	if e := <-done; !errors.Is(e, ErrStale) {
		t.Fatal("stale shutdown", e)
	}
	t.Logf("in-flight-close=%s", time.Since(start))
}
