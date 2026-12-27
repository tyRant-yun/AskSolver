import { canonical, cardHtml, fmt, handText, label, money, pct, ribbon, slotStatus, summarize } from "./strategy.82b60df5d0040bbf.js";

const english = document.documentElement.lang === "en";
const t = (zh, en) => english ? en : zh;
const params = new URLSearchParams(location.search);
const id = params.get("case") ?? "bb77";
const key = params.get("node") ?? "root";
const status = document.querySelector("#notice");
const result = document.querySelector("#result");
const files = new URL("./samples/", import.meta.url);
const lang = document.querySelector("#language");
lang.search = location.search;
lang.hash = location.hash;

function link(changes) {
  const p = new URLSearchParams(params);
  p.set("case", id);
  for (const [name, value] of Object.entries(changes)) {
    if (value == null) p.delete(name);
    else p.set(name, value);
  }
  return "?" + p.toString().replaceAll("&", "&amp;");
}
async function read(name) {
  const response = await fetch(new URL(name, files));
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
const headings = (items) => items.map(x => `<th scope="col">${x}</th>`).join("");
const cells = (items) => items.map(x => `<td>${x}</td>`).join("");
const table = (headers, rows) => `<p class="swipe-hint" hidden>${t("左右滑动查看全部列；键盘可聚焦表格后按方向键。","Swipe sideways for all columns, or focus the table and use the arrow keys.")} ↔</p><div class="table-scroll" tabindex="0" role="region" aria-label="${headers.join(" · ")}"><table><thead><tr>${headings(headers)}</tr></thead><tbody>${rows.map(([name,...rest])=>`<tr><th scope="row">${name}</th>${cells(rest)}</tr>`).join("")}</tbody></table></div>`;
const note = (zh, en) => `<p class="note">${t(zh,en)}</p>`;
const action = a => label(a,t);
const seat = n => id === "bb77" ? ["BB","BTN"][n] : ["OOP","IP"][n];
const reason = code => ({
  blocked:t("被公共牌阻断","Blocked by the board"), outside:t("不在该席位输入范围","Outside this seat’s input range"),
  zero:t("策略到达权重为零","Zero reach on this line"), incompatible:t("没有相容的对手组合到达","No compatible opponent reaches this node")
})[code];

function navigation(frame, paths) {
  const lookup = path => Object.keys(paths).find(k => JSON.stringify(paths[k].path) === JSON.stringify(path));
  const trail = frame.history.map((step,i) => {
    const name = step.kind === "deal" ? handText(step.card) : seat(step.actor) + " " + action(step.action);
    const node = lookup(frame.path.slice(0,i+1));
    return node ? `<a href="${link({node})}">${name}</a>` : `<span>${name}</span>`;
  });
  const child = step => lookup([...frame.path, step]);
  return {trail:`<nav class="trail" aria-label="${t("行动路径","Action path")}"><a href="${link({node:"root"})}">${t("起点","Root")}</a>${trail.map(x=>" › "+x).join("")}</nav>`, child};
}

function continuation(frame, child) {
  const moves = frame.actions.map((a,i) => {
    const next = child(i);
    if (next) return `<a href="${link({node:next})}">${action(a)} →</a>`;
    const terminal = a === "fold" || (a === "call" && (frame.board.length === 5 || frame.moves[i].allIn)) ||
      (a === "check" && frame.board.length === 5 && frame.actor === 1);
    return `<span>${action(a)} · ${terminal?t("终局","Terminal"):t("后续未导出","Continuation outside sample")}</span>`;
  });
  return `<h3>${t("下一步行动","Follow an action")}</h3><div class="tabs actions">${moves.join("")}</div>`;
}

function chance(frame, child) {
  const names = frame.cards[0].actions;
  const rows = frame.cards.map(c => {
    const next = child(c.card);
    const name = next ? `<a href="${link({node:next})}">${handText(c.card)} →</a>` : handText(c.card);
    return [name,pct(c.probability,2),...names.map(a => pct(c.frequencies[c.actions.indexOf(a)],2)),
      next?t("可进入","Available"):t("仅报告","Report only")];
  });
  return `<h2>${t("发牌报告","Runout report")} · ${rows.length}</h2>` +
    note("未锁定底牌，按双方相容到达权重统计。此报告未导出逐牌 EV 或权益。","No hole cards are fixed. Deal weights account for both ranges’ compatible reach. Per-card EV and equity were not exported in this report.") +
    table([t("公共牌","Card"),t("发牌概率","Deal weight"),...names.map(action),t("后续节点","Next node")],rows);
}

function breakdown(frame) {
  if (!frame.breakdown) return "";
  return `<details><summary>${t("按终局拆分 EV","EV by outcome")}</summary>`+frame.breakdown.map(view =>
    `<h3>${view.combo?handText(view.combo):seat(frame.actor)+" "+t("全范围","range")} · ${fmt(view.totalEv,5)} bb</h3>`+
    table([t("行动","Action"),t("结果","Outcome"),t("概率","Probability"),t("EV 贡献","Contribution")],
      view.parts.map(p=>[action(frame.actions[p.action]),({fold:t("弃牌","Fold"),showdown:t("摊牌","Showdown"),win:t("赢","Win"),loss:t("输","Loss"),tie:t("平","Tie")})[p.outcome]??p.outcome,pct(p.probability),money(p.ev)]))).join("")+"</details>";
}

function comboControl(name, value, rows, hands) {
  const codes = new Set([...rows.map(r=>r[0]), value].filter(Boolean));
  return `<label>${name==="combo"?t("组合","Combo"):t("对照组合","Compare with")}<select name="${name}">
  ${name==="compare"?`<option value="">${t("无","None")}</option>`:""}
  ${[...codes].filter(c=>hands.has(c)).sort().map(c=>`<option value="${c}" ${c===value?"selected":""}>${handText(c)}</option>`).join("")}</select></label>`;
}

function decision(frame, study, catalog, child) {
  const locked = params.get("view") === "locked" && frame.locked;
  const data = locked ? frame.locked : frame.original;
  const rows = data.rows[frame.actor];
  const defaultCombo = id === "bb77" ? "7s7h" : rows.find(r=>r[2]>0)?.[0];
  const combo = canonical(params.get("combo") ?? defaultCombo);
  const compare = canonical(params.get("compare"));
  const hands = new Set(Object.values(catalog.hands).flat());
  const msg = (!combo || (params.get("compare") && !compare)) ? note("组合代码无效，请重新选择。","Invalid combo code. Choose another hand.") : "";
  const controls = `<form class="combo-controls" method="get"><input type="hidden" name="case" value="${id}"><input type="hidden" name="node" value="${key}">${locked?'<input type="hidden" name="view" value="locked">':""}
    ${comboControl("combo",combo,rows,hands)}${comboControl("compare",compare,rows,hands)}<button>${t("比较","Compare")}</button></form>`;
  const summaries = [[seat(frame.actor)+" "+t("全范围","range"),summarize(rows,frame.actions.length)]];
  let missing = "";
  for (const c of new Set([combo,compare].filter(Boolean))) {
    const row = rows.find(r=>r[0]===c);
    const state = slotStatus(c,frame.board,row);
    if (state==="live") summaries.push([handText(c),summarize([row],frame.actions.length)]);
    else missing += `<p>${handText(c)} · ${reason(state)}</p>`;
  }
  const lines = summaries.filter(([,s])=>s).map(([name,s])=>[name,...frame.order.map(i=>`${pct(s.frequencies[i],2)}<small>${fmt(s.actionEv[i],5)} bb</small>`),pct(s.eq,2),fmt(s.ev,5)+" bb"]);
  const matrix = catalog.matrix.map(group=>{
    const subset = rows.filter(r=>catalog.hands[group].includes(r[0]) && r[2]>0);
    if (!subset.length) return `<span>${group}</span>`;
    const mix = summarize(subset,frame.actions.length);
    return `<a href="${link({combo:subset[0][0]})}" title="${group} · ${subset.length}">${group}${ribbon(frame.actions,frame.order,mix.frequencies)}</a>`;
  }).join("");
  return `<h2>${seat(frame.actor)} · ${t("轮到行动","to act")}</h2>${controls}${msg}${missing}
  <p class="caption">${t("每格上行为行动频率，下行为固定后续策略的行动 EV。范围按双方相容到达权重汇总。","Each action shows frequency above fixed-continuation EV. The range is weighted by compatible joint reach.")}</p>
  ${table([t("手牌","Hand"),...frame.order.map(i=>action(frame.actions[i])),t("权益","Equity"),"EV"],lines)}
  ${continuation(frame,child)}${breakdown(frame)}
  <details><summary>${t("按牌类浏览范围","Browse the range by hand class")}</summary><p>${t("选取牌类进入其中第一个可达组合。灰格无可达组合。","Select a class to inspect its first reachable combo. Grey cells have no reachable combos.")}</p><div class="matrix">${matrix}</div></details>`;
}

function comparison(frame, study) {
  if (!frame.locked) return "";
  const a = frame.original, b = frame.locked, target = study.lock.target;
  return `<section><h2>${t("锁点前后","Before and after the lock")}</h2>
  <p>${t("面对 15 bb，IP 的弃牌率按原解权重上调 10 个百分点。原解、原权重目标、重算实际值依次为","Facing 15 bb, IP folds ten percentage points more on original weights. Baseline, target and realized frequency are")} ${[target.reference,target.onReference,target.achieved].map(x=>pct(x,3)).join(" → ")}.</p>
  ${table([seat(frame.actor),t("原解","Original"),t("锁定后","Locked")], [...frame.order.map(i=>[action(frame.actions[i]),pct(a.frequencies[i],3),pct(b.frequencies[i],3)]),["OOP EV",fmt(a.ev[0],6)+" bb",fmt(b.ev[0],6)+" bb"]])}
  <p>${t("当前组合和矩阵显示","Combo and matrix view")} · <b>${params.get("view")==="locked"?t("锁定后","Locked"):t("原解","Original")}</b></p>
  <div class="tabs"><a href="${link({view:null})}">${t("查看原解","Inspect original")}</a><a href="${link({view:"locked"})}">${t("查看锁定解","Inspect locked")}</a></div>
  <details id="paired"><summary>${t("独立配对实验 · 9 个 AJo 全弃","Separate paired experiment · fold all nine AJo")}</summary><div id="pair"></div></details></section>`;
}

async function showPair() {
  const box = document.querySelector("#pair");
  box.textContent = t("读取中…","Loading…");
  try {
    const p = await read("pair.json");
    box.innerHTML = `<p>${t("IP 面对 15 bb 全弃 9 个 AJo。两次配对求解各","IP folds all nine AJo facing 15 bb. Each paired solve ran")} ${p.baseline.rounds} ${t("轮，均达标。以下 EV 以均分已匹配底池为零点。","rounds and met target. EV is centered at half the matched pot.")}</p>` +
      table(["OOP",t("配对基准","Matched control"),t("配对锁定","Matched lock")],[["EV",...["baseline","locked"].map(k=>fmt(p.views[0][k].evBb[0],6)+" bb")],[t("首注","Opening bet"),...["baseline","locked"].map(k=>pct(p.views[0][k].frequencies[1],3))]])+
      `<p>Δ EV +${fmt(p.deltaBb,6)} bb · [${p.deltaBoundsBb.map(x=>fmt(x,6)).join(", ")}] bb</p>`;
  } catch { box.innerHTML=retry(); }
}
const retry = () => `<p role="alert">${t("样本读取失败。请检查连接后重试。","Sample could not load. Check the connection and try again.")} <a href="">${t("重新加载","Reload")}</a></p>`;
async function openStudy() {
  const catalog = await read("index.json");
  if (!Object.hasOwn(catalog.cases,id) || !Object.hasOwn(catalog.cases[id].paths,key)) {
    result.textContent = t("此案例或节点不在公开样本内。请选择上方案例返回起点。","This study or node is outside the public sample. Choose a study above to return to its root.");
    return;
  }
  const study = catalog.cases[id];
  const frame = await read(id+"-"+key+".json");
  const {trail, child} = navigation(frame,study.paths);
  document.querySelector(`a[href="?case=${id}"]`).setAttribute("aria-current","page");
  const unavailable=params.get("view")==="locked"&&!frame.locked;
  if(unavailable) {result.textContent=t("该节点没有配对锁定解，不能比较。","No paired locked solution at this node. Comparison is unavailable.");return;}
  result.innerHTML = `${trail}<div class="board">${frame.board.map(cardHtml).join("")}</div>
  <p>${t("底池","Pot")} <b>${money(frame.potBb)}</b> · ${t("后手","Stacks")} ${frame.remainingStacksBb.map(money).join(" / ")}${frame.callCostBb==null?"":" · "+t("跟注","To call")+" "+money(frame.callCostBb)}</p>
  ${frame.kind==="chance"?chance(frame,child):decision(frame,study,catalog,child)}
  ${comparison(frame,study)}
  <details><summary>${t("来源与求解参数","Source and solve settings")}</summary>
  <p>CPU · ${study.algorithm} · ${study.rounds} ${t("轮，训练指标达标","rounds, training target met")} (${fmt(study.halfCbb,5)} / ${study.targetCbb} cbb) · 100 cbb = 1 bb</p>
  <p>Product ${catalog.product} · Core ${catalog.core}</p><p>SHA-256 · ${study.archiveSha256}</p>
  <p><a href="${study.source}">${t("原始案例","Original study")}</a> · <a href="${new URL(id+".input.json",files)}">${t("公开输入","Public input")}</a> · <a href="${new URL(id+"-"+key+".json",files)}">${t("节点快照","Node snapshot")}</a></p></details>`;
  document.querySelector("#paired")?.addEventListener("toggle",e=>{if(e.currentTarget.open&&!document.querySelector("#pair").textContent) showPair();});
}
openStudy().then(()=>{status.textContent=t("已读取样本目录","Sample catalog loaded");},()=>{result.innerHTML=retry();status.textContent="";}).finally(()=>result.setAttribute("aria-busy","false"));

const fitTables=()=>document.querySelectorAll(".table-scroll").forEach(el=>{const hint=el.previousElementSibling;if(hint?.matches(".swipe-hint"))hint.hidden=el.scrollWidth<=el.clientWidth+2;});
new MutationObserver(fitTables).observe(result,{childList:true,subtree:true});
window.addEventListener("resize",fitTables);
document.addEventListener("toggle",fitTables,true);
