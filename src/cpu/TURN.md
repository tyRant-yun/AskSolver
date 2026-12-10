# HU turn chance reference

`turn::checkdown` is a small exact-enumeration CPU reference with f64 range weights. It does not solve turn betting. Condition on an observed public line by supplying each player's original hand weight multiplied by that player's reach along that line; the board and action observations then remove incompatible private deals before normalization.

There are 48 publicly possible rivers, but each legal private deal admits 44. A river's probability is compatible pair mass for that card divided by 44 times total legal pair mass. A blocked public candidate has probability zero and no equity. The weighted average of each river's equity equals root checkdown equity. For a pot P the zero-sum centered OOP payoff is P times (equity - 1/2).

Independent analytic and Fraction checks: AA versus KK on 2c 3d 7h 9s has two losing rivers and centered OOP EV 100*(42-2)/44 centibb with a 200 centibb pot. For weighted AA:1, QQ:2 versus KK:1, AcKs:1/2, Rust and the independent task-04 five-card oracle give -50/11 centibb. Ac conflicts with one AA combo, so its physical deal mass is excluded; card probabilities vary with the posterior private pair range.

Run `cargo test --release --offline --manifest-path src/cpu/Cargo.toml --target-dir src/cpu/target`. This reference currently enumerates all legal pairs and runouts. It is not intended as a full-range performance path or as proof of turn strategy convergence.

## Two-street betting topology

The public turn tree now expands checked-through and called branches onto independent river cards. A fold terminates immediately. Effective all-in deals the river but skips further betting. A called wager rolls the matched contributions into the river pot, subtracts them from stacks and uses the river menus and raise rules, with OOP first. Card edges distinguish 48 public candidates from 44 private-deal outcomes. Matching pot/stack topology can be reused; a strategy must still key by the whole action path and river card. The node limit counts the expanded public nodes conservatively and rejects rather than pruning. This is a structure and chance milestone, not a complete turn solve.

Next task: add a fixed-policy two-street evaluator then independent best response using an oracle fixture with a turn bet/call and a real conditional river menu. Verify zero-sum centered EV from the original turn pot, weight the opponent's posterior for each private combo before maximizing, and check all-in, blockers, no information leakage, reweighting, and a river action difference after distinct turn histories. Favor validating these before CFR iterations or measuring speed.

The fixed-policy evaluator is now in turn_policy.rs. A deterministic lookup exposes only public location, acting seat, own physical combo and legal actions. The evaluator applies the opponent's probabilities before summing child values, filters zero-compatible river branches, and selects one best action per observable information set. Verified analytic checkdown and bet/call then river bet/fold, plus an exact oracle where the proper IP BR is 75/11 and a clairvoyant BR improperly reaches 50 centibb. Independent fixture script: task 04 tests/oracle/turn_best_response.py.

Next: add the asymmetric mixed two-street acceptance fixture (weighted history, actual bets on both streets), then use the fixed-profile evaluator to independently check convergence of the turn CFR trainer.

## Bounded turn solving (2026-12-10)

The new `TurnTrainer` iterates from an empty profile across turn and river betting and all 44 legal rivers per private deal. It uses simultaneous regret matching+ with linearly weighted own-reach averaging. Both players' updates derive from the same frozen per-round profile, and regrets are clamped only after reducing all compatible private deals. It is deliberately a bounded exact-deal reference, not the production fast path. The separate Rust evaluator and independent Python Fraction/five-card oracle audit the learned average, not the trainer's last iteration. The policy key includes public turn history, river card, river node and acting physical combo; the shared river shape never implies shared policy.

Verification: 2c 3d 7h 9s, 2bb initial pot, 3bb effective, one 50% OOP size on both streets, weight AA:1/QQ:0.5 vs KK:1/AcKs:0.25, with Ac collision. 582 expanded public nodes, 582 policy rows. Half NashConv 34.74650350 to **0.173317619659 cbb (0.08666% of initial pot)** in 200 rounds. Both EV/BR pairs independently matched after re-opening the same TSV. Budget-rejection test refuses a one-pair-node cap rather than changing the tree.

```powershell
$dir = New-Item -ItemType Directory -Path "target/turn-reference-$([guid]::NewGuid().ToString('N'))"
$env:RIVERLINE_TURN_RECEIPT = Join-Path $dir.FullName 'weighted.tsv'
cargo +1.85.1 test --release --offline --locked --manifest-path src/cpu/Cargo.toml --test turn_policy -- --nocapture
python -B tests/oracle/turn_best_response.py $env:RIVERLINE_TURN_RECEIPT
```

The neutral artifact covers decision/chance/terminal topology and learned policies, with centered EV/BR checks. It does not yet include all production projection metadata (e.g. canonical action amount labels, invested amounts, per-combo view data), does not accept arbitrary inputs through the product, does not prove all-range performance or solve a real flop, and is not a portable product archive. Next verify the product data contract for this same turn result before expanding sizes and range.
