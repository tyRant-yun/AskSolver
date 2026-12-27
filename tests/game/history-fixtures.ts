export const stars = `PokerStars Hand #2001122334: Hold'em No Limit ($0.50/$1.00 USD) - 2026/12/12 15:20:00 ET
Table 'Synthetic Only' 2-max Seat #2 is the button
Seat 1: Redacted A ($100 in chips)
Seat 2: Demo B ($100 in chips)
Demo B: posts small blind $0.50
Redacted A: posts big blind $1
*** HOLE CARDS ***
Dealt to Redacted A [7d 7h]
Demo B: raises $2 to $3
Redacted A: calls $2
*** FLOP *** [Jh 9d 2d]
Redacted A: checks
Demo B: bets $3
Redacted A: calls $3
*** TURN *** [Jh 9d 2d] [3c]
Redacted A: checks
Demo B: checks
*** RIVER *** [Jh 9d 2d 3c] [4s]
Redacted A: checks
Demo B: bets $12
Redacted A: folds
Uncalled bet ($12) returned to Demo B
Demo B collected $11.50 from pot
*** SUMMARY ***
Total pot $12 | Rake $0.50
Board [Jh 9d 2d 3c 4s]
Seat 1: Redacted A (big blind) folded on the River
Seat 2: Demo B (button) (small blind) collected ($11.50)`;
export const gg = `Poker Hand #RC100000001: Hold'em No Limit ($0.05/$0.10) - 2026/12/12 15:20:00
Table 'Demo' 6-max Seat #6 is the button
Seat 1: SBPlayer ($10 in chips)
Seat 2: Hero ($4 in chips)
Seat 3: UTGPlayer ($12 in chips)
Seat 4: MPPlayer ($12 in chips)
Seat 5: COPlayer ($12 in chips)
Seat 6: BTNPlayer ($10 in chips)
SBPlayer: posts small blind $0.05
Hero: posts big blind $0.10
*** HOLE CARDS ***
Dealt to SBPlayer
Dealt to Hero [Ah Ad]
Dealt to UTGPlayer
Dealt to MPPlayer
Dealt to COPlayer
Dealt to BTNPlayer
UTGPlayer: folds
MPPlayer: folds
COPlayer: folds
BTNPlayer: raises $0.20 to $0.30
SBPlayer: folds
Hero: calls $0.20
*** FLOP *** [Tc 4s 7d]
Hero: checks
BTNPlayer: bets $0.35
Hero: raises $3.35 to $3.70 and is all-in
BTNPlayer: calls $3.35
Hero: shows [Ah Ad]
BTNPlayer: shows [Kc Ks]
*** TURN *** [Tc 4s 7d] [Jh]
*** RIVER *** [Tc 4s 7d Jh] [8h]
*** SHOWDOWN ***
Hero collected $7.85 from pot
*** SUMMARY ***
Total pot $8.05 | Rake $0.20 | Jackpot $0 | Bingo $0
Board [Tc 4s 7d Jh 8h]
Seat 2: Hero (big blind) showed [Ah Ad] and won ($7.85)
Seat 6: BTNPlayer (button) showed [Kc Ks] and lost`;
export const manual = {
  hero: 0,
  heroCards: "7d 7h",
  opponentCards: "",
  board: "Jh 9d 2d 3c 4s",
  stacks: ["100", "100"],
  streets: ["3 C", "X 3 C", "X X", "X 12 F"],
  winner: "1",
  pot: "12",
  rake: "0.5",
} as const;
