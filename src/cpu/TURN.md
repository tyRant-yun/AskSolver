# HU turn chance reference

`turn::checkdown` is a small exact-enumeration CPU reference with f64 range weights. It does not solve turn betting. Condition on an observed public line by supplying each player's original hand weight multiplied by that player's reach along that line; the board and action observations then remove incompatible private deals before normalization.

There are 48 publicly possible rivers, but each legal private deal admits 44. A river's probability is compatible pair mass for that card divided by 44 times total legal pair mass. A blocked public candidate has probability zero and no equity. The weighted average of each river's equity equals root checkdown equity. For a pot P the zero-sum centered OOP payoff is P times (equity - 1/2).

Independent analytic and Fraction checks: AA versus KK on 2c 3d 7h 9s has two losing rivers and centered OOP EV 100*(42-2)/44 centibb with a 200 centibb pot. For weighted AA:1, QQ:2 versus KK:1, AcKs:1/2, Rust and the independent task-04 five-card oracle give -50/11 centibb. Ac conflicts with one AA combo, so its physical deal mass is excluded; card probabilities vary with the posterior private pair range.

Run `cargo test --release --offline --manifest-path src/cpu/Cargo.toml --target-dir src/cpu/target`. This reference currently enumerates all legal pairs and runouts. It is not intended as a full-range performance path or as proof of turn strategy convergence.
