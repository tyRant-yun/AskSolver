"""Reach-aware screening and held-out scoring. No reference access in select()."""
from math import fsum, isfinite
from game import CFG, SEATS, WIDTHS, compatible, joint, masses, require


def weighted(values, weights):
    return fsum(x*w for x,w in zip(values,weights,strict=True))/fsum(weights)


def pct(test, weights):
    return 100*weighted(test,weights)


def quantile(values, weights, q):
    threshold = q*fsum(weights)
    acc = 0.
    for val,w in sorted(zip(values,weights,strict=True)):
        if w>0:
            acc += w
            if acc >= threshold:
                return val
    return max(values)


def support(game, weights, ranks):
    return [[c if r else 0. for c,r in zip(compatible(game.masks[s],game.masks[1-s],weights[1-s]),
                                            ranks[s],strict=True)] for s in SEATS]


def assess(values, w, mass):
    ev, br = values
    fixed, best = [[fsum(x*z for x,z in zip(w[s],rows[s],strict=True))/mass for s in SEATS]
                   for rows in (ev,br)]
    require(all(isfinite(v) for v in fixed+best), "invalid root")
    return {"residual_cbb":abs(fsum(fixed)), "half_cbb":fsum(best)/2,
            "gain0_cbb":best[0]-fixed[0], "gain1_cbb":best[1]-fixed[1]}


def rollup(game, results):
    # Each two-hand pair permits 44 of the 48 board-legal rivers. Dead CFVs
    # are already zero. Never average normalized EVs uniformly across boards.
    out = {}
    for chance,trail in game.chances.items():
        if trail[-1] == 9000:
            continue
        cards = [a["card"] for a in game.nodes[chance]["actions"]]
        require(len(set(cards))==48,"missing runout")
        out[chance] = [[fsum(row)/44 for row in zip(*(results[chance,c][0][s] for c in cards),strict=True)]
                       for s in SEATS]
    return out


def select(game, frozen):
    """Rank subgames by BR exposure at near decisions, never by teacher error."""
    leaves = rollup(game,frozen)
    result,scores = set(),{}
    for root in game.roots:
        q = game.backup(root,leaves)
        parent = game.weights[root]
        actor = game.nodes[root]["actor"]
        opp = 1-actor
        total = joint(game.masks,parent)
        by_hand = []
        for row in zip(*q,strict=True):
            by_hand.append([abs(val-max(row[:a]+row[a+1:])) for a,val in enumerate(row)])
        items = []
        for i,card,_ in game.cases:
            if game.chances[i][0] != game.nodes[0]["actions"][game.parents[root][1]]["toCbb"]:
                continue
            # Own play after the trial decision attenuates exposure. The
            # trial choice itself must not suppress the value of a deviation.
            node,move = game.parents[i]
            path_own = [1.]*WIDTHS[actor]
            while node!=root:
                if game.nodes[node]["actor"]==actor:
                    path_own = [x*f for x,f in zip(path_own,game.turn_policy[node][move],strict=True)]
                node,move = game.parents[node]
            w = game.block(game.weights[i],card)
            comp = support(game,w,game.board_ranks[card])
            mass = joint(game.masks,w)
            value = frozen[i,card]
            gains = assess(value,w,mass)
            op_gain = max(0.,gains[f"gain{opp}_cbb"])
            score = 0.
            for h,m in enumerate(comp[actor]):
                if m<=0:
                    continue
                risk = max(0.,value[1][actor][h]-value[0][actor][h])/m + op_gain
                gap = by_hand[h][move]
                if gap <= CFG["near_bb"] + risk/100:
                    score += (parent[actor][h]*path_own[h]*m*risk/(100*44*total)
                              / (1+gap/CFG["near_bb"]))
            items.append((score,i,card))
            scores[i,card]=score
        limit = int(len(items)*CFG["refresh_limit"])
        result.update((i,c) for score,i,c in sorted(items,reverse=True)[:limit]
                      if score>=CFG["min_score_bb"])
    require(len(scores)==len(frozen), "selection coverage")
    return result,scores


def error_metrics(err,weights):
    return dict(mae_bb=weighted(err,weights),p95_bb=quantile(err,weights,.95),
                p99_bb=quantile(err,weights,.99),max_bb=max(err),
                ev_gt_050_pct=pct((e>CFG["tail_bb"] for e in err),weights))


def decisions(game,root,q,ref,comparison):
    s=game.nodes[root]["actor"]
    weights=masses(game.masks,game.weights[root],s)
    rows=list(zip(*q,strict=True))
    refs=list(zip(*ref,strict=True))
    unstable=list(zip(*comparison,strict=True))
    policy=list(zip(*game.turn_policy[root],strict=True))
    def best(row):
        return max(range(len(row)),key=row.__getitem__)
    actions = game.nodes[root]["actions"]
    ordinary = [i for i,e in enumerate(actions) if e["action"]=="Raise" and e["toCbb"]<9000]
    selected, correct = list(map(best,rows)),list(map(best,refs))
    loss = [max(t)-t[a] for t,a in zip(refs,selected)]
    changed = [a!=b for a,b in zip(selected,correct)]
    stable = [a==best(t) for a,t in zip(correct,unstable)]
    gap = [abs(t[1]-max(t[a] for a in ordinary)) for t in refs]
    near = [d<=CFG["near_bb"] and max(t)-t[1]<=CFG["near_bb"] for d,t in zip(gap,refs)]
    weights_near = [w if n else 0. for w,n in zip(weights,near)]
    err = [abs(fsum(f*(z-v) for f,z,v in zip(m,x,y,strict=True))) for m,x,y in zip(policy,rows,refs)]
    callerr = [abs(x[1]-y[1]) for x,y in zip(rows,refs)]
    chosen_raise = [max(ordinary,key=t.__getitem__) for t in rows]
    raiseerr = [abs(max(x[a] for a in ordinary)-max(y[a] for a in ordinary)) for x,y in zip(rows,refs)]
    crloss = [max(t[1],max(t[a] for a in ordinary))-t[1 if x[1]>=x[a] else a]
              for x,t,a in zip(rows,refs,chosen_raise)]
    summary = dict(turn_node=root,actor=s,action_count=len(actions),hands=len(rows),
                   reach_pct_qh=100*fsum(weights)/game.turn_mass,
                   **error_metrics(err,weights),call_mae_bb=weighted(callerr,weights),
                   best_ordinary_raise_mae_bb=weighted(raiseerr,weights),
                   flip_pct=pct(changed,weights),mean_loss_bb=weighted(loss,weights),
                   loss_p95_bb=quantile(loss,weights,.95),loss_p99_bb=quantile(loss,weights,.99),
                   worst_loss_bb=max(loss),danger_pct=pct((e>CFG["danger_bb"] for e in loss),weights),
                   severe_pct=pct((e>CFG["tail_bb"] for e in loss),weights),
                   stable_danger_pct=pct((e>CFG["danger_bb"] and b for e,b in zip(loss,stable)),weights),
                   near_hands=sum(near),near_pct=pct(near,weights),near_loss_bb=None,
                   near_danger_pct=None,near_call_vs_ordinary_loss_bb=None)
    if fsum(weights_near)>0:
        summary.update(near_loss_bb=weighted(loss,weights_near),
                       near_danger_pct=pct((e>CFG["danger_bb"] for e in loss),weights_near),
                       near_call_vs_ordinary_loss_bb=weighted(crloss,weights_near))
    return summary


def boundary_metrics(game, chance, values, reference):
    out=[]
    for s in SEATS:
        weights=masses(game.masks,game.weights[chance],s)
        comp=compatible(game.masks[s],game.masks[1-s],game.weights[chance][1-s])
        err=[abs(a-b)/c/100 for a,b,c in zip(values[chance][s],reference[chance][s],comp,strict=True)]
        out.append(dict(seat=s,**error_metrics(err,weights)))
    return out


def evaluate(game,tables,selected,scores,records):
    backed = {name:rollup(game,values) for name,values in tables.items()}
    backed["showdown"] = {i:[[x*(2000+2*game.chances[i][-1])/20000 for x in game.allin(i,s)]
                             for s in SEATS] for i in backed["replay"]}
    ref = backed["reference"]
    decision_rows=[]
    for root in game.roots:
        target=game.backup(root,ref)
        earlier=game.backup(root,backed["earlier"])
        for name,b in backed.items():
            if name=="reference":
                continue
            summary=decisions(game,root,game.backup(root,b),target,earlier)
            decision_rows.append(dict(method=name,**summary))
    boundary_rows=[]
    for i in ref:
        trail=game.chances[i]
        pot=2000+2*trail[-1]
        points=[(i,c) for c in game.deal_mass]
        chosen=[k for k in points if k in selected]
        weights=[records[k]["joint"] for k in points]
        require(abs(fsum(weights)/44/joint(game.masks,game.weights[i])-1)<1e-10,"mass rollup")
        for name,b in backed.items():
            if name=="reference":
                continue
            for res in boundary_metrics(game,i,b,ref):
                boundary_rows.append(dict(chance=i,trail_bb="/".join(f"{x/100:g}" for x in trail),
                                          pot_bb=pot/100,spr=(20000-pot)/(2*pot),
                                          reach_pct_qh=100*fsum(weights)/44/game.turn_mass,
                                          refreshed=len(chosen) if name=="refresh" else 0,
                                          refreshed_mass_pct=(100*fsum(records[k]["joint"] for k in chosen)
                                                              /fsum(weights) if name=="refresh" else 0),
                                          method=name,**res))
    rivers=[]
    for k,r in records.items():
        rivers.append(dict(chance=k[0],river=k[1],selected=int(k in selected),
                           risk_score_bb=scores[k],reach_pct_qh=100*r["joint"]/44/game.turn_mass,
                           **{a:v for a,v in r.items() if a!="joint"}))
    total=fsum(r["joint"] for r in records.values())
    by_method={m:[r for r in decision_rows if r["method"]==m] for m in ("refresh","replay")}
    gate=CFG["screen"]
    def ok(r):
        return (r["mean_loss_bb"]<=gate["mean_loss_bb"] and r["danger_pct"]<=gate["danger_mass_pct"]
                and r["ev_gt_050_pct"]<=gate["ev_tail_mass_pct"])
    ratio=1-gate["required_loss_reduction"]
    quality=all(ok(n) and (ok(b) or n["mean_loss_bb"]<=ratio*b["mean_loss_bb"])
                for b,n in zip(by_method["replay"],by_method["refresh"],strict=True))
    failed=[r for r in records.values() if r["reference_half_pct"]>gate["reference_half_pct"]]
    summary = dict(selected=len(selected),cases=len(records),
                   refreshed_pct=100*len(selected)/len(records),
                   refreshed_mass_pct=100*fsum(records[k]["joint"] for k in selected)/total,
                   covered_mass_pct_qh=100*total/44/game.turn_mass,
                   reference_fail_count=len(failed),
                   reference_fail_mass_pct=100*fsum(r["joint"] for r in failed)/total,
                   reference_max_half_pct=max(r["reference_half_pct"] for r in records.values()),
                   screen_pass=not failed and quality)
    return summary,decision_rows,boundary_rows,rivers
