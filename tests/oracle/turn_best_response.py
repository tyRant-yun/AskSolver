"""Independent exact river-response fixture reached after turn check/check."""
from fractions import Fraction as F
from exact import DECK, deals, strength


def fixture():
    board = ("2c", "3d", "7h", "9s")
    pairs = tuple(deals(board, [{"AcAd": 1, "QcQd": 1}, {"KcKd": 1}]))
    normalizer = 44 * sum(w for _, _, w in pairs)
    honest = clairvoyant = F(0)
    for c in DECK:
        if c in board:
            continue
        rows = []
        for a, b, w in pairs:
            if c in a+b:
                continue
            x, y = strength(board+(c,)+b), strength(board+(c,)+a)
            rows.append((200*((x > y)-(x < y)), w))
        # One action after observing c, not a different action per opponent combo.
        honest += max(sum(p*w for p,w in rows), -100*sum(w for _,w in rows))
        clairvoyant += sum(max(p, -100)*w for p,w in rows)
    return honest / normalizer, clairvoyant / normalizer


if __name__ == "__main__":
    result = fixture()
    if result != (F(75, 11), F(50)):
        raise RuntimeError(f"unexpected exact result: {result}")
    print(f"IP BR = {result[0]}; illegal clairvoyant BR = {result[1]} centibb")
