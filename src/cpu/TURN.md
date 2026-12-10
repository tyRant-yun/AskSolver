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
