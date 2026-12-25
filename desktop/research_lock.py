"""Reconstruct one complete, budgeted postflop window from an authenticated Study."""
from hashlib import sha256
import json
from math import fsum, isclose
import os
from pathlib import Path
import re

import numpy as np

from study import locks, reports, store
from study.capacity import Budget
from study.cards import showdown
from study.evaluate import reports as evaluate
from study.model import Game, Node, at
from study.solve import solve


UNITS = dict(amount="cbb", ev="display-bb", quality="centred-bb",
             frequency="fraction", equity="fraction")


MIB = 1 << 20
OS_RESERVE = 768 * MIB
READER_BASE = 256 * MIB


class LockMemoryError(ValueError):
    """Estimated admission refusal, not a process memory-limit guarantee."""


def _available():
    if os.name == "nt":
        import ctypes
        class Status(ctypes.Structure):
            _fields_ = [("length", ctypes.c_uint32), ("load", ctypes.c_uint32)] + [
                (name, ctypes.c_uint64) for name in
                ("total", "available", "page_total", "page_available", "virtual",
                 "virtual_available", "extended")]
        status = Status()
        status.length = ctypes.sizeof(Status)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
            return status.available
    elif os.path.isfile("/proc/meminfo"):
        with open("/proc/meminfo") as fp:
            for line in fp:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) * 1024
    else:
        try:
            return os.sysconf("SC_AVPHYS_PAGES") * os.sysconf("SC_PAGE_SIZE")
        except (OSError, ValueError):
            pass
    raise LockMemoryError("无法确认系统可用内存")


def _guard(memory_bytes, required, *, live=False):
    if (type(memory_bytes) is not int or not 0 < memory_bytes <= 2 << 30
            or required > memory_bytes or (live and _available() < OS_RESERVE + required)):
        raise LockMemoryError("约束窗口内存预算不足，请缩小观察范围或释放内存")


def reader_reservation(archive, source_nodes, memory_bytes):
    # Bound archive-open expenses separately: Python/NumPy, decoder/row cache,
    # JSON directory expansion and the source's regenerated public template.
    _guard(memory_bytes, READER_BASE, live=True)
    if type(source_nodes) is not int or not 0 < source_nodes <= (1 << 31):
        raise LockMemoryError("缺少有效的参考研究节点预算")
    with open(archive, "rb") as fp:
        length = fp.seek(0, 2)
        _check(length >= 16, "参考研究的目录无效")
        fp.seek(-16, 2)
        size = int.from_bytes(fp.read(8), "little")
        magic = fp.read(8)
    _check(magic in (b"RLSTUDY1", b"RLSTUDY3", b"RLSTREAM")
           and 0 < size <= min(64*MIB, length-16), "参考研究的目录无效")
    required = READER_BASE + size * 16 + source_nodes * 1024
    _guard(memory_bytes, required + MIB, live=True)
    return required


def _check(ok, reason):
    if not ok:
        raise ValueError(reason)


def _cbb(bb):
    value = round(bb * 100)
    _check(value >= 0 and abs(bb * 100 - value) < 1e-6, "底池金额必须是 0.01 bb 的整数倍")
    return value


def _validate(db, q):
    meta = db.meta
    digest = getattr(db, "_digest", None) or getattr(getattr(db, "_blocks", None), "digest", None)
    _check(digest and digest == q["studyId"], "研究档摘要与锁定请求不一致")
    _check(meta["currency"] == "bb" and meta["units"] == UNITS, "不支持该研究档的金额或频率单位")
    _check(meta["scope"] in ("complete-subtree", "complete-tree"), "需要完整研究树或子树")
    encoding = meta.get("strategyEncoding")
    if "referencePolicy" in q:
        _check(q["referencePolicy"] == "decoded", "参考策略选项仅支持 decoded")
        _check(encoding in ("river-positive-simplex/1", "river-positive-simplex/2"),
               "只有已知的量化河牌策略可以指定解码参考")
        reference = dict(referencePolicy="decoded", referenceEncoding=encoding)
    else:
        if meta["scope"] == "complete-tree" or "strategyEncoding" in meta:
            _check(encoding == "raw-average-fp32",
                   "河牌策略已量化或编码未知。请使用原始策略档，或对已知量化格式明确选择解码参考")
        reference = dict(referencePolicy="exact", referenceEncoding=encoding or "explicit")
    _check(q["action"] in ("preview", "solve") and q["mode"] in ("equilibrium", "response"),
           "不支持该锁定模式")
    _check(type(q["rounds"]) is int and 1 <= q["rounds"] <= 1000, "轮数范围为 1 至 1000")
    root, path = q["root"], q["path"]
    _check(isinstance(root, list) and isinstance(path, list) and len(path) <= 96
           and all(type(s) in (str, int) for s in root + path)
           and path[:len(root)] == root, "观察根必须位于锁定节点的路径上")
    for key in (root, path):
        node = db.summary(key)
        _check(3 <= len(node["board"]) <= 5 and node["kind"] == "decision", "观察根和锁点必须是翻后决策节点")
        _check(node["absoluteReach"] > 0, "观察根或锁定节点不可达")
    _check(len(node["actions"]) >= 2, "强制行动节点不能锁定")
    _check(q["mode"] != "response" or q["rule"]["kind"] != "aggregate",
           "聚合频率约束只支持受限均衡")
    return reference


def _cost(count, widths, depth, rounds, memory_bytes):
    # Same explicit window limits as study.rlp, plus work and storage bounds
    # before allocating pairwise payoffs or starting a constrained run.
    pairs = widths[0] * widths[1]
    cells = count * pairs
    rows = count * sum(widths)
    # Budget the solver/reference planes, live recursion, Python tree and
    # policy metadata, and writer index instead of just raw payoffs.
    memory = 2*MIB + cells * 16 + (depth + 4) * pairs * 64 + rows * 1024 + count * 4096
    archive = (1 << 20) + count * 2048 + rows * 512
    _check(count <= 20_000 and cells <= 20_000_000 and depth <= 96
           and memory <= 1 << 30 and archive <= 1 << 30,
           "完整多街窗口超出节点或内存预算，请缩小观察范围")
    _check(cells * rounds <= 4_000_000_000 and count * rounds <= 1_000_000,
           "计算量超出预算，请减少轮数或缩小观察范围")
    _guard(memory_bytes, memory)
    return dict(nodes=count, pairCells=cells, estimatedBytes=memory,
                estimatedArchiveBytes=archive, rounds=rounds)


def _window(db, q, rounds, memory_bytes):
    root = tuple(q["root"])
    initial = db.summary(root)
    board = tuple(initial["board"])
    source_widths = tuple(map(len, db.meta["game"]["hands"]))
    _cost(1, source_widths, 1, rounds, memory_bytes)
    if len(board) < 5:
        # A complete window must contain at least one showdown for every
        # ordered physical runout. Refuse clearly oversized windows before
        # paging any private-hand rows from a large archive.
        slots = (52-len(board)) * (48 if len(board) == 3 else 1)
        _cost(slots + 1, source_widths, 1, rounds, memory_bytes)
    _guard(memory_bytes, _cost(1, source_widths, 1, rounds, memory_bytes)["estimatedBytes"], live=True)
    rows = [list(reports._rows(db, root, s)) for s in (0, 1)]
    hands = tuple(tuple(r["combo"] for r in side) for side in rows)
    widths = tuple(map(len, hands))
    weights = tuple(np.array([r["reach"] for r in side], dtype=float) for side in rows)

    # At a facing root, folding refunds the opponent's unmatched amount.
    # Removing that excess gives the matched pot used for centred payoffs.
    pot = _cbb(initial["potBb"])
    paid = [0, 0]
    if "fold" in initial["actions"]:
        folded = db.summary(root + (initial["actions"].index("fold"),))
        matched = _cbb(folded["potBb"])
        _check(matched < pot, "无法核对待跟注额")
        paid[1 - initial["actor"]] = pot - matched
        pot = matched
    _check(pot > 0, "底池必须为正")
    policy = {}
    comparisons = {}
    count = depth = 0
    # Raise-to labels are relative to the start of the street. A selected
    # window may start partway through it, after earlier bets were matched.
    root_offset = None if max(paid) else 0

    def visit(path, current, commitments, board, street_base, folder=None):
        nonlocal count, depth, root_offset
        count += 1
        depth = max(depth, len(path))
        cost = _cost(count, widths, depth, rounds, memory_bytes)
        if count % 128 == 1:
            _guard(memory_bytes, cost["estimatedBytes"], live=True)
        _check(tuple(current["board"]) == board and current["gameId"] == db.meta["gameId"]
               and _cbb(current["potBb"]) == pot + sum(commitments), "窗口牌面、身份或支付金额不一致")
        node = Node(board, tuple(x / 100 for x in commitments))
        if current["kind"] == "terminal":
            _check(commitments[0] == commitments[1], "终局未退还未跟注额")
            half = current["potBb"] / 2
            if folder is not None:
                node.payoff = np.full(widths, -half if folder == 0 else half)
            else:
                _check(len(board) == 5, "非弃牌终局缺少完整公共牌，不支持估算价值")
                key = tuple(sorted(board))
                if key not in comparisons:
                    comparisons[key] = showdown(board, hands)
                node.payoff = comparisons[key] * half
            return node
        if current["kind"] == "chance":
            _check(folder is None and len(board) < 5 and commitments[0] == commitments[1],
                   "发牌节点存在未匹配下注或牌面无效")
            deck = [r+s for r in "23456789TJQKA" for s in "cdhs" if r+s not in board]
            # The evaluator applies hand-specific blockers. Missing or sampled
            # physical runouts must not silently become a different game.
            _cost(count + len(deck), widths, depth + 1, rounds, memory_bytes)
            for card in deck:
                child_path = path + (card,)
                child = db.summary(root + child_path)
                node.children[card] = visit(child_path, child, commitments, board + (card,), commitments[0])
            return node
        _check(current["kind"] == "decision" and folder is None, "窗口包含不支持的分支")
        actor = node.actor = current["actor"]
        node.actions = tuple(current["actions"])
        facing = commitments[actor] < commitments[1-actor]
        _check(commitments[actor] <= commitments[1-actor] and
               (not facing or ("fold" in node.actions and "call" in node.actions)),
               "无法核对行动方或待跟注额")
        side = rows[actor] if not path else reports._rows(db, root + path, actor)
        # Board-blocked rows carry zero reach. Only those rows may have
        # missing policy, as in the Solver's own RLP window importer.
        mix = []
        for expected, row in zip(hands[actor], side, strict=True):
            _check(expected == row["combo"], "档内组合排序不一致")
            values = row["strategy"]
            if values is None:
                combo = row["combo"]
                _check(combo[:2] in board or combo[2:] in board, "缺少可用组合的参考策略")
                values = [1 / len(node.actions)] * len(node.actions)
            mix.append(values)
        p = np.asarray(mix, dtype=float)
        policy[path] = p / p.sum(axis=1, keepdims=True)
        for i, label in enumerate(node.actions):
            child_path = path + (i,)
            child = db.summary(root + child_path)
            next_paid = list(commitments)
            if label == "fold" and facing:
                next_paid = [min(commitments)] * 2
            elif label == "call" and facing:
                next_paid = [max(commitments)] * 2
            elif label != "check" or facing:
                verb = "raise-to" if facing else "bet-to"
                _check(re.fullmatch(verb + r":[1-9][0-9]{0,9}", label), "无法还原下注尺度")
                amount = int(label.split(":")[1])
                target = _cbb(child["potBb"]) - pot - commitments[1-actor]
                if street_base is None:
                    if root_offset is None:
                        root_offset = amount - target
                    expected = amount - root_offset
                    _check(root_offset >= 0, "加注金额偏移无效")
                else:
                    expected = street_base + amount
                _check(target == expected and target > max(commitments),
                       "加注金额与研究档底池不一致")
                next_paid[actor] = target
            _check((child["kind"] == "terminal" and label in ("call", "fold", "check")) or
                   (child["kind"] == "chance" and label in ("call", "check")) or
                   (child["kind"] == "decision" and child["actor"] == 1-actor
                    and label not in ("call", "fold")), "节点后续行动不完整")
            node.children[i] = visit(child_path, child, next_paid, board, street_base, actor if label == "fold" else None)
        return node

    tree = visit((), initial, paid, board, None if max(paid) else 0)
    comparisons.clear()
    parent = db.meta["provenance"]
    source = dict(referenceStudyId=q["studyId"], referenceRoot=q["root"], referencePath=q["path"],
                  referenceGameId=db.meta["gameId"], manifestSha256=q["studyId"],
                  inputSha256=parent.get("inputSha256", db.meta["gameId"]),
                  prefix=parent.get("prefix", []) + list(root), nodes=count,
                  sourceBoard=parent.get("sourceBoard", db.meta["game"]["board"]),
                  absoluteReach=parent.get("absoluteReach", 1) * initial["absoluteReach"])
    return Game(tree, pot / 100, hands, weights, source), policy, _cost(count, widths, depth, rounds, memory_bytes)


def _reference(db, game, policy, root, path):
    # Check the reconstructed game against the archive before binding any
    # constraint. The original CPU display planes can be single precision.
    def close(a, b):
        if a is None or b is None:
            return a is b
        if isinstance(a, list):
            return len(a) == len(b) and all(close(x, y) for x, y in zip(a, b))
        return isclose(a, b, rel_tol=2e-5, abs_tol=1e-6)

    base = db.summary(root)["absoluteReach"]
    selected = None
    for report in evaluate(game, policy):
        absolute = root + report["path"]
        original = db.summary(absolute)
        _check(close(report["absoluteReach"], original["absoluteReach"] / base)
               and close(report["ev"], original["ev"]) and close(report["frequencies"], original["frequencies"]),
               "研究档到达率、策略或支付与重算结果不一致")
        if report["path"] == path:
            selected = report
            for seat, side in enumerate(report["rows"]):
                for expected, saved in zip(side, reports._rows(db, absolute, seat), strict=True):
                    _check(expected["combo"] == saved["combo"]
                           and (expected["jointMass"] > 0) == (saved["jointMass"] > 0)
                           and all(close(expected[k], saved[k]) for k in ("reach", "jointMass", "actionEv")),
                           "锁点组合到达权重或行动 EV 与重算结果不一致")
    _check(selected and selected["frequencies"] is not None, "锁点不可达")
    return selected


def _request(report, rule):
    side = report["rows"][report["actor"]]
    live = {row["combo"]: row["jointMass"] for row in side if row["jointMass"] > 0}
    if rule["kind"] == "manual":
        request = locks.manual(report, rule["rows"])
        _check(request["rows"].keys() <= live.keys(), "不能锁定零到达组合")
        affected = request["rows"].keys()
    else:
        args = dict(action=rule["action"], delta_pp=rule["deltaPp"])
        if rule["kind"] == "ev":
            request = locks.plan(report, temperature=rule["temperature"], **args)
        elif rule["kind"] == "aggregate":
            request = locks.aggregate(report, **args)
        else:
            raise ValueError("不支持该锁定规则")
        affected = live.keys()
    return request, len(affected), fsum(live[h] for h in affected) / fsum(live.values())


def _save(output, db, game, policy, q, request, diagnostics):
    # Preserve the existing S1 consumer's nonnegative quality contract for
    # a zero gap rounded a few ULP below zero by the best response audit.
    for key in ("restricted", "unlocked"):
        audit = diagnostics[key]
        _check(audit["halfNashConvBb"] >= -1e-10, "受限求解质量校验失败")
        if audit["halfNashConvBb"] < 0:
            audit.update(halfNashConvBb=0., halfNashConvPctPot=0.)
    quality = dict(solution=diagnostics)
    source = dict(game.source, algorithm=diagnostics["algorithm"], rounds=diagnostics["rounds"])
    game_id, context = db.meta["gameId"], db.meta["contextId"]
    if q["root"]:
        game_id = game.identity()
        line = [x if type(x) is int else "deal" for x in q["root"]]
        context = sha256(json.dumps([context, line], separators=(",", ":")).encode()).hexdigest()
    meta = dict(gameId=game_id, contextId=context, scope="complete-subtree",
                game=dict(board=game.root.board, potBb=game.pot, paidBb=game.root.paid,
                          hands=game.hands, weights=[side.tolist() for side in game.weights]),
                currency="bb", units=UNITS, analysis="riverline-policy-evaluation/1",
                mode=q["mode"], rounds=diagnostics["rounds"], quality=quality,
                provenance=source, referenceStudyId=q["studyId"], referenceRoot=q["root"],
                referencePath=q["path"], rules=[dict(q["rule"], path=request["path"])],
                constraints=[request], capabilities=["strategy", "eq", "ev", "actionEv", "reports"])
    if not q["root"] and "spec" in db.meta:
        meta["spec"] = dict(stack=db.meta["spec"]["stack"])
    rows = (dict(report, gameId=game_id) for report in evaluate(game, policy))
    digest = store.write(output, meta, rows)
    return dict(manifestSha256=digest, archiveBytes=output.stat().st_size, gameId=game_id,
                nodes=source["nodes"], quality=quality)


def handle(db, q, *, memory_bytes=None):
    """Preview or solve a LockPlan. The host owns the open Study and destination."""
    _guard(memory_bytes, 2*MIB, live=True)
    _check(type(q["rounds"]) is int and 1 <= q["rounds"] <= 1000,
           "训练轮数必须在 1 到 1000")
    rounds = 1 if q["mode"] == "response" else q["rounds"]
    widths = tuple(map(len, db.meta["game"]["hands"]))
    _check(len(widths) == 2 and all(0 < n <= 1326 for n in widths), "无效参考范围")
    first = _cost(1, widths, 1, rounds, memory_bytes)
    _guard(memory_bytes, first["estimatedBytes"], live=True)
    reference = _validate(db, q)
    root = q["root"]
    path = q["path"][len(root):]
    game, policy, cost = _window(db, q, rounds, memory_bytes)
    _guard(memory_bytes, cost["estimatedBytes"], live=True)
    # The pinned reader already decodes stored river policies. Opting in
    # changes the reference declaration only, never the reconstruction gate.
    game.source.update(reference)
    report = _reference(db, game, policy, root, path)
    request, count, mass = _request(report, q["rule"])
    actor = report["actor"]
    freeze = request["kind"] == "aggregate" or q["mode"] == "response"
    frozen = [root + path[:i] for i in range(len(path)) if freeze and at(game, path[:i]).actor == actor]
    result = dict(reference, referenceStudyId=q["studyId"], referenceRoot=root, referencePath=q["path"], path=path,
                  board=report["board"], actor=actor, actions=report["actions"], mode=q["mode"],
                  rounds=rounds, frequencies=report["frequencies"], target=request.get("target"),
                  affectedCombos=count, affectedMass=mass, frozenAncestors=frozen, cost=cost,
                  reportSha256=request["reportSha256"])
    if q["action"] == "solve":
        output = Path(q["output"])
        _check(output.is_absolute() and not output.exists(), "派生档必须写入新的绝对路径")
        plan = Budget().plan(output, "standard", cost["estimatedArchiveBytes"])
        _check(not plan["reasons"], "派生档磁盘空间或解库预算不足")
        _guard(memory_bytes, cost["estimatedBytes"], live=True)
        policy, diagnostics = solve(game, policy, [request], rounds=rounds, mode=q["mode"])
        _guard(memory_bytes, cost["estimatedBytes"], live=True)
        result.update(_save(output, db, game, policy, q, request, diagnostics))
    return result
