//go:build windows && amd64 && policyintegration

package storage

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

// An explicit local integration test. Never run an uploaded executable or
// use a production library. The directory is a trusted, isolated fixture copy.
const readerDigest = "939dad1a4c903390ec05b7afc9c129947ee754135c4678c522f057399b88dfea"

var cpuFiles = map[string]string{
	"river": "4f77589ee527d12376ca697acfbe83ed25461385511999634e39672944a45271",
	"turn":  "dbe7faec618bc85018b17836d81795b42161e6834ceb62f6df4ac25d468d5ec5",
	"flop":  "fd87e1edc0ba8a72fb070abefe6af7c491f2e3ee006e22c926a9ba41b8ad1b7c",
}

func fixtureBytes(t *testing.T, root, name string) []byte {
	t.Helper()
	b, e := os.ReadFile(filepath.Join(root, name))
	must(t, e)
	return b
}
func readerRoot(t *testing.T) string {
	root := os.Getenv("AS_POLICY_FIXTURES")
	if !filepath.IsAbs(root) {
		t.Fatal("AS_POLICY_FIXTURES must name an isolated CPU fixture directory")
	}
	manifest := fixtureBytes(t, root, "manifest.json")
	if Digest(manifest) != readerDigest {
		t.Fatal("unexpected reader manifest")
	}
	var files struct {
		Files []struct{ Path, SHA256 string }
	}
	must(t, json.Unmarshal(manifest, &files))
	for _, f := range files.Files {
		if strings.HasPrefix(f.Path, "solver/") || strings.HasPrefix(f.Path, "python/") {
			if Digest(fixtureBytes(t, root, f.Path)) != f.SHA256 {
				t.Fatal("reader component mismatch")
			}
		}
	}
	return root
}

type observed struct {
	GameID, SourceKind, Scope, Mode, AnalysisProfile, MetricsState, StrategyEncoding string
	Provenance                                                                       struct {
		InputSHA256, ExeSHA256, PhysicalPolicySHA256, FrozenSourceSHA256, PolicySHA256 string
		Nodes                                                                          int64
	}
}

func policyReader(ctx context.Context, root, path, digest, commands string) (*json.Decoder, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	const entry = "import sys;sys.path.insert(0,sys.argv.pop(1));from study.policy_view import main;raise SystemExit(main())"
	cmd := exec.CommandContext(ctx, filepath.Join(root, "python", "python.exe"), "-I", "-B", "-c", entry, filepath.Join(root, "solver"), path, digest, "strategy")
	cmd.Dir = root
	cmd.Stdin = strings.NewReader(commands)
	out, e := cmd.Output()
	if e != nil {
		return nil, e
	}
	d := json.NewDecoder(bytes.NewReader(out))
	var ready struct {
		Ready         bool
		Profile, Mode string
	}
	if d.Decode(&ready) != nil || !ready.Ready || ready.Profile != "fixed-policy-lazy/1" || ready.Mode != "strategy" {
		return nil, ErrUnverified
	}
	return d, nil
}

func authoritative(root string) PolicyVerifier {
	return func(ctx context.Context, path, digest string) (PolicyVerification, error) {
		d, e := policyReader(ctx, root, path, digest, "{\"op\":\"meta\"}\n{\"op\":\"verify\"}\n")
		if e != nil {
			return PolicyVerification{}, e
		}
		var meta observed
		var status struct {
			Verified bool
			Error    string
		}
		if d.Decode(&meta) != nil || d.Decode(&status) != nil || !status.Verified || status.Error != "" ||
			meta.Scope != "complete-tree" || meta.Mode != "fixed-policy" || meta.AnalysisProfile != "fixed-policy-lazy/1" ||
			meta.SourceKind != "cpu-physical-average/2" || meta.MetricsState != "not-materialized" ||
			meta.StrategyEncoding != "raw-average-fp32" || meta.Provenance.PhysicalPolicySHA256 != meta.Provenance.PolicySHA256 {
			return PolicyVerification{}, fmt.Errorf("%w: verify=%q", ErrUnverified, status.Error)
		}
		p := meta.Provenance
		return PolicyVerification{PolicyFacts: PolicyFacts{InputSHA256: p.InputSHA256, EngineSHA256: p.ExeSHA256, ManifestSHA256: digest,
			GameID: meta.GameID, FrozenSourceSHA256: p.FrozenSourceSHA256, PhysicalPolicySHA256: p.PhysicalPolicySHA256, Nodes: p.Nodes},
			ReaderSHA256: readerDigest, Verified: true}, nil
	}
}

type queryResult struct {
	Seat int
	Node struct {
		GameID, Kind, ValueStatus string
		Path                      []any
		Board, Actions            []string
		Frequencies               []float64
		EV, EQ                    []*float64
	}
	Rows []struct {
		Combo            string
		Reach, JointMass float64
		Strategy         []float64
	}
}

func TestW1(t *testing.T) {
	root := readerRoot(t)
	for i, name := range []string{"river", "turn", "flop"} {
		t.Run(name, func(t *testing.T) {
			data := fixtureBytes(t, root, name+"/policy.rls")
			if Digest(data) != cpuFiles[name] {
				t.Fatal("wrong fixture")
			}
			var proof struct {
				PolicyFacts
				ArchiveBytes int64
				Provenance   struct{ InputSHA256, ExeSHA256 string }
			}
			must(t, json.Unmarshal(fixtureBytes(t, root, name+"/policy.json"), &proof))
			proof.InputSHA256 = proof.Provenance.InputSHA256
			proof.EngineSHA256 = proof.Provenance.ExeSHA256
			spec := PolicySpec{WorkspaceID: "local", JobID: fmt.Sprintf("09ec77e8-379e-4c30-9186-afa45ecebb7%d", i), Attempt: 1, FileSHA256: cpuFiles[name], ArchiveBytes: proof.ArchiveBytes, PolicyFacts: proof.PolicyFacts}
			s, dir := workspace(t)
			p, e := s.Policies(readerDigest, authoritative(root))
			must(t, e)
			reopen := func() {
				must(t, s.Close())
				s, e = Open(ctx, dir, "local")
				must(t, e)
				p, e = s.Policies(readerDigest, authoritative(root))
				must(t, e)
			}
			defer func() { must(t, s.Close()) }()
			var ref PolicyRef
			if name == "turn" {
				ref, e = p.Stage(ctx, spec, bytes.NewReader(data[:4096]))
				if e == nil {
					t.Fatal("short transfer accepted")
				}
				reopen()
				item, e := p.Pending(ctx, "", 1)
				must(t, e)
				if len(item) != 1 || item[0].PolicyRef != ref || item[0].State != "writing" {
					t.Fatal("lost transfer")
				}
				off, e := p.Offset(ctx, ref)
				must(t, e)
				if off != 4096 {
					t.Fatal("bad resume offset", off)
				}
				must(t, p.Resume(ctx, ref, off, bytes.NewReader(data[off:])))
			} else {
				ref, e = p.Stage(ctx, spec, bytes.NewReader(data))
				must(t, e)
			}
			_, e = p.Publish(ctx, ref)
			checkErr(t, e, ErrUnverified)
			start := time.Now()
			must(t, p.Verify(ctx, ref))
			elapsed := time.Since(start)
			if name == "flop" {
				must(t, moveNew(ref.path(dir, false), ref.path(dir, true)))
				reopen()
				_, e = p.Find(ctx, spec)
				checkErr(t, e, ErrUnavailable)
			}
			rec, e := p.Publish(ctx, ref)
			must(t, e)
			reopen()
			restored, e := p.Find(ctx, spec)
			must(t, e)
			if restored != rec {
				t.Fatal("changed evidence")
			}
			var queries struct {
				Queries []struct {
					Seat     int
					Path     []any
					Strategy queryResult
				}
			}
			must(t, json.Unmarshal(fixtureBytes(t, root, name+"/queries.json"), &queries))
			start = time.Now()
			must(t, p.WithFile(ctx, restored.PolicyRef, func(c context.Context, path string, receipt PolicyReceipt) error {
				raw, e := os.ReadFile(path)
				must(t, e)
				if !bytes.Equal(data, raw) || receipt != rec {
					t.Fatal("file or receipt changed")
				}
				d, e := policyReader(c, root, path, receipt.ManifestSHA256, "{\"op\":\"range\",\"path\":[],\"seat\":0}\n{\"op\":\"range\",\"path\":[],\"seat\":1}\n")
				if e != nil {
					return e
				}
				counts := [2]int{}
				for seat := 0; seat < 2; seat++ {
					var got queryResult
					if e = d.Decode(&got); e != nil {
						return e
					}
					q := queries.Queries[seat]
					if q.Seat != seat || len(q.Path) != 0 || got.Node.ValueStatus != "deferred" || len(got.Rows) == 0 || got.Node.GameID != spec.GameID || !reflect.DeepEqual(got, q.Strategy) {
						t.Fatalf("root query mismatch for seat %d (%d rows, status %q)", seat, len(got.Rows), got.Node.ValueStatus)
					}
					counts[seat] = len(got.Rows)
				}
				t.Logf("%s bytes=%d nodes=%d verify=%v reopenReaderAndBothSeats=%v rows=%v", name, len(data), spec.Nodes, elapsed, time.Since(start), counts)
				return nil
			}))
		})
	}
}

func TestReaderRejectsDamage(t *testing.T) {
	root := readerRoot(t)
	data := fixtureBytes(t, root, "turn/policy.rls")
	if Digest(data) != cpuFiles["turn"] {
		t.Fatal("fixture")
	}
	data[16] ^= 1 // Changed body, intact original manifest and expected source.
	var proof struct {
		PolicyFacts
		ArchiveBytes int64
		Provenance   struct{ InputSHA256, ExeSHA256 string }
	}
	must(t, json.Unmarshal(fixtureBytes(t, root, "turn/policy.json"), &proof))
	proof.InputSHA256 = proof.Provenance.InputSHA256
	proof.EngineSHA256 = proof.Provenance.ExeSHA256
	spec := PolicySpec{WorkspaceID: "local", JobID: "09ec77e8-379e-4c30-9186-afa45ecebb71", Attempt: 1, FileSHA256: Digest(data), ArchiveBytes: proof.ArchiveBytes, PolicyFacts: proof.PolicyFacts}
	s, _ := workspace(t)
	called := false
	p, e := s.Policies(readerDigest, func(c context.Context, path, digest string) (PolicyVerification, error) {
		called = true
		return authoritative(root)(c, path, digest)
	})
	must(t, e)
	ref, e := p.Stage(ctx, spec, bytes.NewReader(data))
	must(t, e)
	if e = p.Verify(ctx, ref); e == nil || !called || !strings.Contains(e.Error(), `verify="corrupt policy chunk"`) {
		t.Fatal("missing reader corruption response", e)
	}
	t.Log("reader refused damaged archive", e)
	_, e = p.Publish(ctx, ref)
	checkErr(t, e, ErrUnverified)
	_, e = p.Find(ctx, spec)
	checkErr(t, e, ErrUnavailable)
	must(t, p.Discard(ctx, ref))
}
