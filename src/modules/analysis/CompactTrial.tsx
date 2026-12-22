import { useEffect, useState, useRef } from "react";
import { connectAnalysis } from "./client";
import { StudyDrawer } from "./StudyDrawer";
import { effectiveStudyRanges } from "./range-text";
import { centibb } from "./river-tree-draft";
import type { StudyDraft } from "./study-templates";
import "./compact-trial.css";

export const trial =
  (import.meta as ImportMeta & { env?: Record<string, string> }).env
    ?.VITE_COMPACT_TRIAL === "1";
function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 2 ** 20) return (bytes / 1024).toFixed(1) + " KiB";
  if (bytes < 2 ** 30) return (bytes / 2 ** 20).toFixed(1) + " MiB";
  return (bytes / 2 ** 30).toFixed(2) + " GiB";
}
const url = (key: string) =>
  "/solver/real?offlineProfile=solutions&offlineStudy=study-" + key;
export async function call(
  action: string,
  args: Record<string, unknown> = {},
  file?: File,
) {
  const { token } = await connectAnalysis();
  const res = await fetch(
    file
      ? "/api/compact/import?" +
          new URLSearchParams(args as Record<string, string>)
      : "/api/compact",
    {
      method: "POST",
      headers: { "x-riverline-session": token },
      body: file ?? JSON.stringify({ action, ...args }),
    },
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.message ?? "CPU 服务不可用");
  return data;
}

function amounts(value: string, raise: boolean) {
  if (!value.trim()) return "-";
  return value
    .split(/[,，]/)
    .map((raw) => {
      const t = raw.trim().toLowerCase();
      if (raise && ["jam", "all-in", "a"].includes(t)) return "jam";
      const multiple = raise && t.endsWith("x");
      if (!(multiple ? /^\d+(\.\d{1,4})?x$/ : /^\d+(\.\d{1,2})?%$/).test(t))
        throw Error("请输入 33%,75% 一类底池比例，加注也可填 2.5x");
      const v = Math.round(Number(t.slice(0, -1)) * (multiple ? 10000 : 100));
      if (v < 1 || v > 100000 || (multiple && v <= 10000))
        throw Error("下注或加注尺度超出范围");
      return String(v) + (multiple ? "x" : "");
    })
    .join(",");
}
export function compactFrame(d: StudyDraft) {
  const { board, ranges } = effectiveStudyRanges(d.oop, d.ip, d.board);
  if (board.length < 3 || board.length > 5 || centibb(d.pot) < 1 || centibb(d.stack) < 1)
    throw Error("请填写 3 至 5 张公共牌、底池及后手");
  const remaining = (["flop", "turn", "river"] as const).slice(board.length - 3);
  const streets = remaining.map((st) => {
    const seats = d.streetMenus[st];
    const limits = seats.map((x) => x.raise.match(/^@([0-4]):/)?.[1]);
    if (limits[0] !== limits[1]) throw Error("请统一同街双方加注上限");
    const cap = Number(
      limits[0] ?? (seats.some((x) => x.raise.trim()) ? 1 : 0),
    );
    return [
      cap,
      ...seats.map((x) => amounts(x.bet, false)),
      ...seats.map((x) =>
        cap ? amounts(x.raise.replace(/^@[1-4]:/, ""), true) : "-",
      ),
    ].join("/");
  });
  const hands = ranges.map((r) =>
    Object.entries(r.weights)
      .map(([hand, w]) => hand + ":" + w / 10000)
      .sort()
      .join(","),
  );
  return [
    "riverline-current/2",
    board.join(","),
    centibb(d.pot),
    centibb(d.stack),
    1,
    ...hands,
    ...streets,
    "",
  ].join("\n");
}
type Entry = {
  path?: string;
  title: string;
  trash?: boolean;
  created: string;
  available: boolean;
  receipt: {
    board: string[];
    source: string;
    mode: string;
    manifestSha256: string;
    rounds: number;
    targetMet?: boolean;
    halfCbb?: number;
    pot: number;
    archiveBytes: number;
    nodes: number;
  };
};
type Catalog = { entries: Entry[]; home: string; cap: number; threads: number };
const modeNames: Record<string, string> = {
  standard: "标准",
  compact: "精简",
  full: "完整",
  s2: "S2",
  s1: "S1",
};
export function TrialLibrary() {
  const [book, set] = useState<Catalog>(),
    [filter, search] = useState(""),
    [trash, showTrash] = useState(false),
    [msg, note] = useState(""),
    [busy, wait] = useState(false),
    [editing, edit] = useState(""),
    [rename, type] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const exec = async (
    op: string,
    params: Record<string, unknown> = {},
    file?: File,
  ) => {
    wait(true);
    note(file ? "校验并导入中…" : "");
    try {
      const value = await call(op, params, file);
      if (op === "export") note("已导出至 " + value.path);
      else {
        set(value);
        if (file) {
          showTrash(false);
          search("");
          note("已校验并登记，相同研究只保留一份");
        }
      }
      edit("");
    } catch (e) {
      note(String(e));
    } finally {
      wait(false);
    }
  };
  useEffect(() => {
    void exec("list");
  }, []);
  const all = book?.entries ?? [];
  const rows = all.filter(
    (r) =>
      !!r.trash === trash &&
      (r.title + r.receipt.board.join(""))
        .toLowerCase()
        .replaceAll(" ", "")
        .includes(filter.toLowerCase().replaceAll(" ", "")),
  );
  const used = all.reduce((n, x) => n + x.receipt.archiveBytes, 0);
  return (
    <section className="compact-shelf">
      <div className="cs-row">
        <a href="/solver/real?new=1">＋ 新建研究</a>
        <button disabled={busy} onClick={() => input.current?.click()}>
          导入档案与回执
        </button>
        <input
          hidden
          ref={input}
          type="file"
          multiple
          accept=".rls,.json"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            const f = files.find((x) => x.name.toLowerCase().endsWith(".rls")),
              j = files.find((x) => x.name.toLowerCase().endsWith(".json"));
            if (!f || !j || files.length !== 2 || j.size > 1024 * 1024) {
              note("请同时选择一份 .rls 研究和它的 .json 可信回执");
              return;
            }
            try {
              const r = JSON.parse(await j.text());
              await exec(
                "import",
                {
                  digest: r.manifestSha256,
                  name: r.title || f.name.slice(0, -4),
                },
                f,
              );
            } catch {
              note("回执无法读取");
            }
          }}
        />
        <button
          onClick={() => {
            showTrash(!trash);
            edit("");
          }}
        >
          {trash
            ? "返回研究库"
            : "回收站 · " + all.filter((x) => x.trash).length}
        </button>
      </div>
      <div className="cs-row">
        <input
          type="search"
          value={filter}
          placeholder="研究名称或牌面"
          onChange={(e) => search(e.target.value)}
        />
        <span>
          {rows.length} 份 · {size(used)} / 50 GiB
        </span>
      </div>
      {msg && <p role="status">{msg}</p>}
      {book && !rows.length && (
        <p>
          {trash
            ? "回收站为空"
            : "暂无匹配的研究。翻牌计算完成后会自动保存到这里。"}
        </p>
      )}
      {rows.map((r) => {
        const a = r.receipt,
          k = a.manifestSha256;
        return (
          <article key={k}>
            <div className="cs-row">
              <strong>{r.title}</strong>
              <span>
                {a.source} · {modeNames[a.mode]} · {size(a.archiveBytes)}
              </span>
            </div>
            <div>
              {a.board.join(" ")}　{a.nodes.toLocaleString()} 节点　{a.rounds}{" "}
              轮{" "}
              {a.targetMet === false
                ? "· 未达目标"
                : a.targetMet
                  ? "· 已达目标"
                  : ""}{" "}
              {a.halfCbb != null && a.pot > 0
                ? " · 半 NashConv " +
                  ((100 * a.halfCbb) / a.pot).toFixed(3) +
                  "%"
                : ""}
            </div>
            <div className="cs-row">
              <small>{new Date(r.created).toLocaleString()}</small>
              {editing === k ? (
                <>
                  <input
                    aria-label="新名称"
                    maxLength={100}
                    value={rename}
                    onChange={(e) => type(e.target.value)}
                  />
                  <button
                    disabled={busy || !rename.trim()}
                    onClick={() =>
                      void exec("rename", { key: k, name: rename })
                    }
                  >
                    保存名称
                  </button>
                  <button onClick={() => edit("")}>取消</button>
                </>
              ) : trash ? (
                <button
                  disabled={busy}
                  onClick={() => void exec("restore", { key: k })}
                >
                  恢复
                </button>
              ) : (
                <>
                  {r.available ? (
                    <>
                      {r.path && (
                        <a href={url(k) + "&offlinePath=" + r.path}>继续上次</a>
                      )}
                      <a href={url(k)}>打开</a>
                    </>
                  ) : (
                    <span>档案缺失或大小不符</span>
                  )}
                  <button
                    onClick={() => {
                      edit(k);
                      type(r.title);
                    }}
                  >
                    重命名
                  </button>
                  <button
                    disabled={busy || !r.available}
                    onClick={() => void exec("export", { key: k })}
                  >
                    导出
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => void exec("trash", { key: k })}
                  >
                    移到回收站
                  </button>
                </>
              )}
            </div>
          </article>
        );
      })}
      {book && (
        <div className="cs-row">
          <small>{book.home}</small>
          <button onClick={() => void exec("folder")}>打开研究目录</button>
        </div>
      )}
    </section>
  );
}

const reasons: Record<string, string> = {
  "library byte limit": "研究库容量不足",
  "study, library or disk capacity exceeded during write":
    "写入时研究库或磁盘可用空间不足",
  memory: "可用内存不足，含独立复核",
  "memory-guard": "系统无法启用内存保护，请检查进程限制后重试",
  "thread-limit": "线程数超过当前 CPU 上限，请降低线程数后重新预检",
  arguments: "引擎拒绝计算参数，请检查轮次、时限和目标误差",
  "worker-pipe": "CPU 进程在接收局面时断开，请重新预检",
  worker: "CPU 进程异常退出，请检查可用资源后重试",
  protocol: "CPU 返回结果不完整，请检查引擎版本",
  capacity: "行动树超过引擎容量，请减少下注尺度或加注次数",
  topology: "行动树结构校验失败，请检查行动设置",
  numerical: "计算结果未通过数值复核，已停止保存",
  verification: "研究档案未通过独立复核，已停止保存",
  "storage-limit": "研究库或磁盘可用空间不足",
  "input-street": "请检查当前公共牌和剩余街的下注设置",
  format: "行动树超出当前研究格式的容量",
  index: "研究索引超出容量",
  disk: "临时磁盘空间不足",
  "insufficient free disk": "目标磁盘空间不足",
  "unsupported-template": "当前行动树超出完整存档支持范围",
  "input-or-unsupported": "请检查双方范围、下注尺度和加注规则",
  cancelled: "本次计算已取消",
};
const stages: Record<string, string> = {
  planning: "规划行动树",
  plan: "正在核对资源",
  running: "正在训练",
  iteration: "正在训练",
  quality: "检查误差",
  check: "独立复核",
  saving: "写入 S3 研究档",
  verifying: "校验研究档",
  saved: "已保存",
  planned: "预检完成",
  failed: "未完成",
};
type State = {
  stage: string;
  id: string;
  key?: string;
  name?: string;
  message?: string;
  roundsLimit?: number;
  done?: number;
  total?: number;
  data?: Record<string, string>;
  plan?: {
    nodes: number;
    estimate: number;
    ram: number;
    room: number;
    disk: number;
    blocked: string[];
  };
};
export function CompactControls({
  draft,
  boardSize,
  busy,
  onSave,
}: {
  draft: StudyDraft;
  boardSize: number;
  busy: boolean;
  onSave: () => void;
}) {
  const [mode, setMode] = useState("compact"),
    [bits, setBits] = useState(16),
    [threads, setThreads] = useState(0),
    [max, maxThreads] = useState(1),
    [s, set] = useState<State>(),
    [err, error] = useState(""),
    [checked, check] = useState(""),
    [open, show] = useState(false),
    [wait, lock] = useState(false);
  const street = boardSize === 5 ? "河牌" : boardSize === 4 ? "转牌" : "翻牌";
  const workers = boardSize === 5 ? 1 : threads;
  const signature = JSON.stringify([draft, mode, bits, workers]);
  const active =
    !!s && !["idle", "planned", "saved", "failed"].includes(s.stage);
  const disabled = busy || active || wait;
  useEffect(() => {
    let alive = true;
    void Promise.all([call("list"), call("status")])
      .then(([c, st]) => {
        if (!alive) return;
        maxThreads(c.threads);
        setThreads(c.threads);
        if (!["idle", "planned", "saved", "failed"].includes(st.stage)) {
          set(st);
          show(true);
        }
      })
      .catch((e) => error(String(e)));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    let live = true;
    const poll = async () => {
      try {
        const st = await call("status");
        if (!live) return;
        set(st);
        if (st.stage === "saved" && st.key) location.assign(url(st.key));
      } catch (e) {
        if (live) {
          error(String(e));
          set(undefined);
        }
      }
    };
    const t = setInterval(() => void poll(), 450);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [active, s?.id]);
  async function act(action: "plan" | "run") {
    lock(true);
    error("");
    set(undefined);
    try {
      const frame = compactFrame(draft);
      const st = await call(action, {
        frame,
        mode,
        bits,
        threads: workers,
        rounds: Math.min(1000, Number(draft.maxIterations)),
        ms: Number(draft.maxSeconds) * 1000,
        target: (Number(draft.targetQuality) * centibb(draft.pot)) / 100,
        name: draft.name.trim() || street + "研究",
      });
      check(signature);
      set(st);
      show(true);
    } catch (e) {
      error(String(e));
    } finally {
      lock(false);
    }
  }
  const p = s?.plan;
  const ok =
    checked === signature && s?.stage === "planned" && p && !p.blocked.length;
  const status =
    (s?.stage === "failed"
      ? reasons[s.message!] || s.message
      : stages[s?.stage ?? ""]) || "";
  return (
    <>
      <div className="cc-brief" role="status">
        {err ||
          (active
            ? status
            : ok
              ? "预检通过 · " + p.nodes.toLocaleString() + " 节点"
              : "Compact CPU · " + street)}
      </div>
      <button disabled={disabled} onClick={onSave}>
        保存研究草稿
      </button>
      <button disabled={busy || wait || !threads} onClick={() => show(true)}>
        {active ? "查看进度" : "CPU 计算"}
      </button>
      <StudyDrawer open={open} title="CPU 计算" onClose={() => show(false)}>
        <section className="compact-run">
          <strong>
            {active ? s?.name : draft.name}　{draft.board}
          </strong>
          <div className="cc-options">
            <label>
              存储模式
              <select
                disabled={disabled}
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="compact">精简</option>
                <option value="standard">标准</option>
                <option value="full">完整</option>
              </select>
            </label>
            <label>
              训练表
              <select
                disabled={disabled}
                value={bits}
                onChange={(e) => setBits(Number(e.target.value))}
              >
                <option value={16}>16 位</option>
                <option value={32}>32 位</option>
                <option value={8}>8 位 · 实验</option>
              </select>
            </label>
            <label>
              线程数
              <input
                type="number"
                min={1}
                max={boardSize === 5 ? 1 : max}
                disabled={disabled || boardSize === 5}
                value={workers}
                onChange={(e) => setThreads(Number(e.target.value))}
              />
            </label>
          </div>
          <small>
            最多 {Math.min(1000, Number(draft.maxIterations))} 轮 ·{" "}
            {draft.maxSeconds} 秒 · 半 NashConv 目标 {draft.targetQuality}% 底池
          </small>
          {bits === 8 && <p>8 位会使小概率行动舍入为零，可能影响收敛。</p>}
          {err && <p role="alert">{err}</p>}
          {checked === signature && p && (
            <dl>
              <dt>公共节点</dt>
              <dd>{p.nodes.toLocaleString()}</dd>
              <dt>峰值内存 / 可用</dt>
              <dd>
                {size(p.ram)} / {size(p.room)}
              </dd>
              <dt>预计档案大小</dt>
              <dd>{size(p.estimate)}</dd>
              <dt>临时磁盘峰值</dt>
              <dd>{size(p.disk)}</dd>
            </dl>
          )}
          {(active || checked === signature) && (
            <div role="status">
              <strong>{status}</strong>
              {active && s?.data?.iteration && (
                <span>
                  　{s.data.iteration} / {s.roundsLimit} 轮
                </span>
              )}
              {active && s?.data?.half_cbb && (
                <span>
                  　半 NashConv {Number(s.data.half_cbb).toFixed(3)} cbb
                </span>
              )}
              {active && (
                <progress
                  max={s?.stage === "saving" ? s.total : s?.roundsLimit}
                  value={
                    s?.stage === "saving"
                      ? s.done
                      : s?.stage === "iteration"
                        ? Number(s.data?.iteration)
                        : undefined
                  }
                />
              )}
              {p?.blocked.map((x) => (
                <p role="alert" key={x}>
                  {reasons[x] || x}
                </p>
              ))}
            </div>
          )}
          <div className="cs-row">
            {active ? (
              <button
                onClick={() =>
                  void call("cancel", { id: s?.id }).then(() =>
                    error("已请求取消，等待引擎退出"),
                  )
                }
              >
                取消计算
              </button>
            ) : (
              <>
                <button
                  disabled={disabled || workers < 1 || workers > max}
                  onClick={() => void act("plan")}
                >
                  预检资源
                </button>
                <button
                  className="cc-primary"
                  disabled={!ok || disabled}
                  onClick={() => void act("run")}
                >
                  开始分析并保存
                </button>
              </>
            )}
          </div>
        </section>
      </StudyDrawer>
    </>
  );
}
