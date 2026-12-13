"""Private input adapter, legal-action audit and counterfactual turn backup."""
from array import array
from functools import lru_cache
import hashlib
import json
from math import fsum, isfinite
from pathlib import Path
import struct
import sys

HERE = Path(__file__).resolve().parent
CFG = json.loads((HERE / "pilot.json").read_bytes())
SEATS = (0, 1)
DECK = [r + s for r in "23456789TJQKA" for s in "cdhs"]
WIDTHS = [636, 428]


def require(ok, label):
    if not ok:
        raise ValueError(label)


def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify_inputs(root):
    require(sys.byteorder == "little" and array("f").itemsize == 4, "FP32 ABI")
    src = root / "bridge-river" / "srcpin"
    for directory, mapping in [(root, CFG["files"]), (src, CFG["engine"])]:
        for name, expect in mapping.items():
            require(digest(directory / name) == expect, f"identity mismatch {name}")
    return src


def mask(name):
    a, b = DECK.index(name[:2]), DECK.index(name[2:])
    require(a != b, "identical cards")
    return (1 << a) | (1 << b)


def compatible(hero, villains, weights):
    by_card = [0.] * 52
    duplicate = {}
    for m, w in zip(villains, weights, strict=True):
        by_card[(m & -m).bit_length() - 1] += w
        by_card[m.bit_length() - 1] += w
        duplicate[m] = w
    total = fsum(weights)
    return [max(0., total - by_card[(m & -m).bit_length() - 1]
                - by_card[m.bit_length() - 1] + duplicate.get(m, 0.)) for m in hero]


def masses(masks, w, seat=0):
    v = 1-seat
    return [a*b for a, b in zip(w[seat], compatible(masks[seat], masks[v], w[v]), strict=True)]


def joint(masks, w):
    return fsum(masses(masks, w))


def normalize(flat, width, count):
    require(len(flat) == width*count and all(isfinite(x) and x >= 0 for x in flat), "policy rows")
    rows = [flat[a*width:(a+1)*width] for a in range(count)]
    total = list(map(fsum, zip(*rows, strict=True)))
    return [[v/t if t else 1/count for v, t in zip(row, total, strict=True)] for row in rows]


def flop(folder):
    lines = (folder/"open10.frame").read_text().splitlines()
    nav = json.loads((folder/"nav5.json").read_bytes())
    def f32(x):
        return struct.unpack("<f", struct.pack("<f", float(x)))[0]
    seats = [[(h, f32(w)) for h, w in (z.split(":") for z in line.split(","))]
             for line in lines[5:7]]
    masks = [[mask(h) for h, _ in seat] for seat in seats]
    w = [[v for _, v in seat] for seat in seats]
    start = joint(masks, w)
    p = "0"
    with (folder/"new-turn-only.f32le").open("rb") as fp:
        for actor in SEATS:
            n = nav["nav"][p]
            offset, width, count = nav["slots"][p]
            require(n["base"] == actor and width == len(w[actor]), "prefix actor or stride")
            i, edge = next((i, e) for i, e in enumerate(n["edges"]) if e["action"] == "Check")
            fp.seek(offset)
            q = normalize(array("f", fp.read(4*width*count)), width, count)[i]
            w[actor] = [v*f for v, f in zip(w[actor], q, strict=True)]
            p = str(edge["ch"])
    card = DECK.index("Qh")
    require(any(e["card"] == card for e in nav["nav"][p]["edges"]), "missing Qh")
    check = joint(masks, w)
    selected = [[(h, v) for (h, _), m, v in zip(seats[s], masks[s], w[s], strict=True)
                 if not (m & (1 << card))] for s in SEATS]
    return seats, selected, start, check


def targets(pot, stack, high, last, raises):
    if high >= stack:
        return []
    matched = pot + 2*high
    result = {stack} if 2*(stack-high) <= 3*matched else set()
    pct = (20, 33, 50, 75, 100, 120) if not high else (50, 70) if raises < 2 else ()
    for size in pct:
        total = min(stack, high + (matched*size + 50)//100)
        if total == stack or total - high >= last:
            result.add(total)
    return sorted(result)


def check_tree(study):
    """Recreate the game from chip commitments, independently of archived edges."""
    seen = set()
    summary = dict(second=0, jam_after_second=0, turn_decisions=0, river_decisions=0)
    def visit(i):
        require(i not in seen, "cycle or duplicate path")
        seen.add(i)
        return study["nodes"][str(i)]
    def leaf(i, folder, payout):
        n = visit(i)
        require(n["kind"] == "terminal" and n["folder"] == folder
                and n["payoutCbb"] == payout, "payoff")
    def after(i, river, pot, stack):
        if river:
            return leaf(i, None, pot/2)
        n = visit(i)
        require(n["kind"] == "chance" and len(n["actions"]) == 48 and
                {a["card"] for a in n["actions"]} == set(DECK)-set(CFG["board"]), "river set")
        for a in n["actions"]:
            if stack:
                walk(a["child"], True, pot, stack)
            else:
                leaf(a["child"], None, pot/2)
    def walk(i, river, pot, stack, actor=0, own=0, high=0, last=100, raises=0):
        n = visit(i)
        require(n["actor"] == actor and n["handCount"] == WIDTHS[actor], "actor/stride")
        summary["river_decisions" if river else "turn_decisions"] += 1
        legal = [("Fold", None), ("Call", high)] if high else [("Check", None)]
        legal.extend(("Raise" if high else "Bet", v) for v in targets(pot, stack, high, last, raises))
        require([(a["action"], a["toCbb"]) for a in n["actions"]] == legal, f"menu {i}")
        for a in n["actions"]:
            j, op, to = a["child"], a["action"], a["toCbb"]
            if op == "Fold":
                leaf(j, actor, pot/2+own)
            elif op == "Call" or (op == "Check" and actor):
                after(j, river, pot+2*high, stack-high)
            elif op == "Check":
                walk(j, river, pot, stack, 1)
            else:
                ordinary = int(high > 0 and to < stack)
                summary["second"] += int(ordinary and raises == 1)
                summary["jam_after_second"] += int(to == stack and raises == 2)
                walk(j, river, pot, stack, 1-actor, high, to, to-high, raises+ordinary)
    walk(0, False, CFG["pot_cbb"], CFG["stack_cbb"])
    require(len(seen) == len(study["nodes"]) == 169437 and min(summary.values()) > 0, "tree")
    return summary


class Game:
    def __init__(self, root):
        src = verify_inputs(root)
        self.src = src
        folder = root/"six-two-product-export-01"
        x = json.loads((folder/"study.json").read_bytes())
        require(x["menu"] == CFG["menu"] and x["board"] == CFG["board"]
                and x["rounds"] == 448 and x["strategy"]["sha256"] ==
                CFG["files"]["six-two-product-export-01/strategies.f32le"], "source")
        self.tree = check_tree(x)
        self.archive = folder/"strategies.f32le"
        self.nodes = {int(i): n for i, n in x["nodes"].items()}
        before, old, j0, old_check = flop(root/"fo10-stream-04")
        entry, new, j1, check = flop(root/"fo10-expanded-flop50-01")
        require(entry == before and j0 == j1 and list(map(len, before)) == [671,451], "entry")
        require(old == [[(r["hand"], r["weight"]) for r in z] for z in x["ranges"]],
                "conditional study does not match its FP32 source")
        self.names = [[h for h, _ in z] for z in old]
        require(self.names == [[h for h, _ in z] for z in new], "no range truncation")
        self.masks = [array("Q", (mask(h) for h in z)) for z in self.names]
        self.old, self.new = ([[v for _, v in z] for z in item] for item in (old, new))
        require(all(isfinite(v) and v > 0 for z in self.new for v in z), "positive support")
        self.turn_mass = joint(self.masks, self.new)
        self.proof = dict(check_old=old_check/j0, check_new=check/j0,
                          qh_old=joint(self.masks, self.old)/(45*j0), qh_new=self.turn_mass/(45*j0),
                          range_tv=[fsum(abs(a/fsum(self.old[s])-b/fsum(self.new[s]))
                                         for a,b in zip(self.old[s],self.new[s]))/2 for s in SEATS])
        require(abs(self.proof["qh_old"] - .001041148781544729) < 1e-12, "old Qh reach")
        self.weights = {0:self.new}
        self.parents = {}
        self.turn_policy = {}
        self.chances = {}
        self.cases = []
        self.roots = []
        self.board_ranks = {}
        with self.archive.open("rb") as stream:
            self.walk(0, (), stream)
        require(len(self.cases) == 480 and len(self.roots) == 2, "pilot boundaries")
        self.deal_mass = {c: joint(self.masks, self.block(self.new, c))
                          for c in DECK if c not in CFG["board"]}
        require(abs(fsum(self.deal_mass.values())/44/self.turn_mass - 1.) < 1e-11, "chance mass")

    def walk(self, i, trail, stream):
        n = self.nodes[i]
        if n["kind"] == "chance":
            self.chances[i] = trail
            if trail[-1] != 9000:
                for a in n["actions"]:
                    self.cases.append((i, a["card"], a["child"]))
            return
        if n["kind"] == "terminal":
            return
        s, k = n["actor"], len(n["actions"])
        stream.seek(n["strategyOffsetBytes"])
        mix = normalize(array("f", stream.read(WIDTHS[s]*k*4)), WIDTHS[s], k)
        self.turn_policy[i] = mix
        for a,e in enumerate(n["actions"]):
            child, to = e["child"], e["toCbb"]
            if i == 0:
                if to not in CFG["turn_bet_cbb"]:
                    continue
                self.roots.append(child)
            w = self.weights[i].copy()
            w[s] = [x*y for x,y in zip(w[s], mix[a], strict=True)]
            self.weights[child] = w
            self.parents[child] = (i,a)
            self.walk(child, (*trail,to), stream)

    def block(self, weights, card):
        bit = 1 << DECK.index(card)
        return [[0. if h & bit else v for h,v in zip(m,w,strict=True)]
                for m,w in zip(self.masks, weights, strict=True)]

    def make_ranks(self):
        sys.path.insert(0, str(self.src/"tests/oracle"))
        from exact import strength
        for card in self.deal_mass:
            board = tuple(CFG["board"]+[card])
            ranks = [[strength(board+(h[:2],h[2:])) if card not in (h[:2], h[2:]) else None
                      for h in z] for z in self.names]
            lookup = {v:i+1 for i,v in enumerate(sorted(set(ranks[0]+ranks[1])-{None}))}
            self.board_ranks[card] = [array("i", (lookup.get(v,0) for v in z)) for z in ranks]

    @lru_cache(maxsize=None)
    def allin(self, i, s):
        # No decisions with chips exhausted. Direct paired runout integrated once.
        v = 1-s
        out = [0.]*WIDTHS[s]
        for ranks in self.board_ranks.values():
            buckets = [0.]*(sum(WIDTHS)+1)
            cards = [[] for _ in range(52)]
            for m,r,w in zip(self.masks[v], ranks[v], self.weights[i][v], strict=True):
                if r:
                    buckets[r] += w
                    cards[(m & -m).bit_length()-1].append((r,w))
                    cards[m.bit_length()-1].append((r,w))
            for j in range(1,len(buckets)):
                buckets[j] += buckets[j-1]
            for j,(m,r) in enumerate(zip(self.masks[s], ranks[s], strict=True)):
                if not r:
                    continue
                z = buckets[r-1] - (buckets[-1]-buckets[r])
                for c in ((m & -m).bit_length()-1, m.bit_length()-1):
                    z -= fsum(w if r>u else -w for u,w in cards[c] if r!=u)
                out[j] += z*10000/44
        return out

    def backup(self, root, leaves):
        """Raw CFVs, conditional on current hero action, no prior hero reach."""
        s = self.nodes[root]["actor"]
        def walk(i):
            n = self.nodes[i]
            if n["kind"] == "chance":
                if self.chances[i][-1] == 9000:
                    return self.allin(i, s)
                return leaves[i][s]
            if n["kind"] == "terminal":
                scale = n["payoutCbb"] * (-1 if n["folder"] == s else 1)
                return [scale*v for v in compatible(self.masks[s], self.masks[1-s], self.weights[i][1-s])]
            children = [walk(a["child"]) for a in n["actions"]]
            if n["actor"] == s:
                return [fsum(a*b for a,b in zip(row, mix, strict=True))
                        for row,mix in zip(zip(*children),zip(*self.turn_policy[i]),strict=True)]
            # Opponent probabilities are already in each child's raw reach.
            return list(map(fsum,zip(*children)))
        denom = compatible(self.masks[s],self.masks[1-s],self.weights[root][1-s])
        require(min(denom)>0, "unreachable hand")
        return [[x/d/100 for x,d in zip(walk(a["child"]),denom,strict=True)]
                for a in self.nodes[root]["actions"]]
