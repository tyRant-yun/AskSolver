# Policy-only river NodeLock Product integration (candidate, not shipped)

## Why and boundary

The new save policy must not make NodeLock disappear. A locked experiment is an
explicitly derived game/policy, not a request to restore archived hand values.
The physical source format (`policy-lossless-1`, raw FP32 accumulators) and
bounded explicit derived format (`policy-explicit-river-window/1`, normalized
FP64 rows) are different formats even though both expose the same lazy
fixed-policy analysis profile. The latter preserves exact constraint values.
Phase 1 Core d348a25 with evaluator budget companion a41c8b9 is the source
reference for this adapter. The official coordinated new Core SHA must include
both, and the actual stage must pin and seal their full module closure.

## How

* `desktop/stage-compact-trial.ps1` requires all four pinned window modules
  together, with matching reader/native source pin. `compactTrial` advertises
  `policyLockSource` only from the verified manifest plus the physical policy
  capability, prefers that verified packaged reader, and disables the old
  valued Lock writer in production policy-only mode. A legacy compatibility
  runtime can still use the explicitly selected old route.
* Digest-authenticated manifest routing distinguishes layouts; a window may not
  be interpreted as a native physical bank, an RLP, or S1. The window reader
  requires the verified capability, uses dedicated strategy/value subprocesses
  and evaluator method, budget and archive identity; it does not evaluate on
  strategy navigation. The archive registry labels both as strategy-only.
* UI and research inspect check actual managed archive, reference encoding,
  board/street and capability. Only exact physical complete strategy at river
  decisions is enabled; a derived window is readable but not recursively
  lockable. A user can preview a current river decision in the original
  archive, choose an earlier river observation root and submit exactly that
  plan. The dialog verifies the policy SHA and node identity from its own
  loaded strategy.
* Preview identity binds source pin, plan, derived reference game, reference
  logical policy SHA and exact reference report SHA. Submission must use the
  same review/intent keys. The worker rejects unsupported layouts, decoded
  references, nonriver roots or resource admissions. Before publication,
  independently open source and output, bind source/derived game/context,
  root/path, physical actor/menu, logical SHA, complete archive verification,
  requested manual rows or aggregate/EV target, constrained/unlocked quality,
  size and immutable filesystem identity. The durable catalog operation is
  the sole publication path. No S1 or RLP artifact is created.
* Derived comparisons use exact source reference plus relative descendant
  path, corresponding physical board/menus and Game/Context provenance. An
  explicit node comparison requests fixed-policy EV/EQ by default and can
  request frequency only. Normal navigation has deferred values; unknown is
  never represented by zero. AI evidence uses a distinct layout identity.
* The native fixed-window reader's value work is separately admitted and
  cancelable; a lower configured evaluator limit is respected, not silently
  ignored. No solver training occurs when opening a derived archive.

## Evidence and limits

Use the public frozen CPU-river fixture from Core
`python -B -m study.benchmark_policy_lock_fixture target/nodelock-policy-public`
and run:
    POLICY_WINDOW_CORE=/absolute/Core POLICY_WINDOW_FIXTURE=/absolute/fixture \
      POLICY_QA_PYTHON=/absolute/python node --import tsx --test \
      tests/solver/policy-window-product.test.ts tests/solver/research-jobs.test.ts \
      tests/mcp/research-client.test.ts

The first test executes the actual Core process and verifies the original
source bytes, exact 0.25/0.75 lock, 3-node, 2,943-byte derived policy and matching
independent Core bytes/EV/EQ. It also runs a second real 2-round aggregate
equilibrium with distinct root/target and tests a lower value budget,
unsupported recursive lock, immutable identity and duplicate suppression.
The transport test exercises actual Product research service, authorization,
CLI and MCP via an isolated loopback test mount; it is not the installed
Windows `startRuntime` handshake. No GPU training or actual user archive.
Browser/installed rendering and linked final release/native capability are
pending independent integration. Large flop source admission is deliberately
conservative; it must not be confused with the small selected window cost.
Flop/turn locks, GPU lock training and repeated derived locks are subsequent
research, not shipped functionality.
