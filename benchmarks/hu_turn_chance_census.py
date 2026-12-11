"""Count public river branch coverage from an audited turn-policy/2 export.

Only aggregate topology is printed. This does not evaluate strategy or time.
Usage: python benchmarks/hu_turn_chance_census.py <turn-candidate.tsv> [...]
"""
from collections import Counter, defaultdict
import json
from pathlib import Path
import sys


def census(path):
    tags, actions, deals = {}, defaultdict(list), defaultdict(list)
    format_ok = False
    with Path(path).open("rb") as stream:
        for line in stream:
            tag = line.partition(b"\t")[0]
            if tag not in {b"turn-policy", b"act", b"chance", b"show", b"fold", b"action", b"deal"}:
                continue
            _, *cols = line.split()
            if tag == b"turn-policy":
                format_ok = cols[0] == b"2"
                continue
            node = int(cols[0])
            if tag == b"action":
                actions[node].append(int(cols[1]))
            elif tag == b"deal":
                deals[node].append((int(cols[1]), int(cols[2])))
            else:
                assert node not in tags
                tags[node] = tag.decode("ascii")
    assert format_ok and sorted(tags) == list(range(len(tags)))
    seen = set()
    groups = []

    def visit(node, below=False):
        assert node not in seen
        seen.add(node)
        counts = Counter((tags[node],))
        next_id = node + 1
        if tags[node] == "act":
            children = actions.pop(node)
            assert children
        elif tags[node] == "chance":
            assert not below, "this tool only measures turn-to-river exports"
            cards, children = zip(*deals.pop(node))
            assert len(set(cards)) == len(cards) == 48
        else:
            children = []
        branch_counts = []
        for child in children:
            assert child == next_id, "siblings must occupy consecutive, disjoint DFS spans"
            branch, next_id = visit(child, below or tags[node] == "chance")
            branch_counts.append(branch)
            counts.update(branch)
        if tags[node] == "chance":
            groups.append(branch_counts)
        return counts, next_id

    total, end = visit(0)
    assert end == len(tags) == len(seen) and not actions and not deals
    below = sum((b for g in groups for b in g), Counter())
    return {
        "nodes": len(tags),
        "deal_positions": len(groups),
        "river_branch_size_histogram": dict(sorted(Counter(sum(b.values()) for g in groups for b in g).items())),
        "total": dict(total),
        "below_deal": dict(below),
        "coverage": round(sum(below.values()) / len(tags), 6),
        "contiguous_disjoint_dfs": True,
    }


if __name__ == "__main__":
    for case_number, source in enumerate(sys.argv[1:], 1):
        print(json.dumps({"case": case_number, **census(source)}, sort_keys=True))
