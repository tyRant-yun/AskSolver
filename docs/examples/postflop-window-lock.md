# Bounded postflop Node Lock

This implementation reconstructs the complete continuation of a selected, registered Study. It runs a **CPU window solve**, not a GPU lock and not a new solve of the original whole game. The branch above the observation root is held fixed. The UI offers decision ancestors on the selected street; an explicit service plan can place the root earlier only if the whole continuation passes the same admission and replay checks. The original Study is never edited.

* Consult `capabilities.get`, `node.inspect`, then `constraint.preview`. Unknown encodings, unavailable references, chance/terminal lock points, zero reach and forced actions are not lockable. A known quantized policy requires explicit decoded-reference opt-in. The exact target refers to that archived strategy, not its pre-quantization values.
* Replay both players’ incoming weights and all physical deal cards, preserving card removal, legal action order, effective payments, and the source game/path. A missing runout or inconsistent payment is a failure: no placeholder river value, altered size, host spill, or sampled board repairs the game.
* Aggregate locks use **reference joint reach**, not the newly solved reach. Constrained equilibrium lets both players adapt within constraints. Fixed-policy response freezes the other side and computes the responder’s best response. An aggregate frequency constraint is not a fixed policy.
* Admission considers nodes, pair cells, estimated bytes, depth and iteration work. Before fetching private rows, the minimum number of physical runouts already rules out many wide flop roots. Keep the existing maximums (20k nodes, 20M pair cells, 1 GiB estimated RAM/archive). These are bounds, not performance promises. For a rejected job use a narrower verified window or fewer rounds **explicitly**.
* `desktop/prepare-trial.ps1` checks the source adapter against both the compact manifest and installed adapter bytes. Matching the Core revision alone cannot identify Product-owned Python. Use a newly staged compact bundle when this adapter changes.

## Reproducible acceptance

1. `tests/solver/research_lock_test.py <pinned-study-source-root>` with compact Python `-I -B`. The fixture builder needs the complete pinned source or the distribution's `study-runtime`, not just the minimal `compact/solver` subset. Covers exact and decoded river regressions, weighted turn/flop windows, all ordered physical runouts, original/reference-frequency controls, turn/river bet-to accounting, corrupted sibling rejection and early rejection without private-row access.
2. Build the normal product with both front-end compact capability and the verified compact CPU pin, then run `node desktop/test-postflop-lock.mjs <payload> <fresh-qa-dir>`. The QA directory must contain its own independent config, not a user's library. This creates a tiny turn Study using the real solve service, opens the production workbench, clicks Node Lock, previews, submits, reads the result comparison, and opens the derived study. A matching zero-delta job uses the same window, solver, rounds and rule and compares with the original node. Saves PNGs and `acceptance.json` locally; no remote provider or GPU training.
3. Release gates: check the same workflow against the assembled signed bundle. Branch QA is not an installer/upgrade acceptance claim.

### Small turn acceptance (Windows)

Board 2c 7d Jh 9s, OOP AcAd/QcQd:50 vs IP KcKd/AcAh, pot 20bb, effective stack 20bb, original 8 rounds. Window: IP facing OOP's 20bb bet. Four-round aggregate treatment versus zero-point control. UI readback: fold 93.864% → 83.864%, call 6.136% → 16.136%; OOP EV +1.40999bb vs original. The control's fold difference was under 1e-8 pp and OOP EV changed −0.000816bb. This is a regression fixture, **not** strategic guidance for a broad range. Both derived digests differ from the source; the source node was read identically after both jobs.

## What remains

Wide flop and deep turn windows need a different execution adapter (direct verified pinned RLP input + lock worker admission/cancel/reopen + comparable no-lock control); do not increase the explicit CPU caps or label a narrowed tree a lock. No end-to-end GPU lock, wide-flop performance, arbitrary nodelock support in turn-only archives, installer upgrade, or convergence claim follows from these checks.

