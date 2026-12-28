import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ArchivedStudyView } from "../../../contracts/solver/offline-turn-source";
import { useProductLocale } from "../../i18n/product-locale";
import { readContribution } from "./agent-client";
import { prepareArchive, requestedCombos, type Check, type CheckName } from "./archive-readiness";
import type { ArchiveWork } from "./archive-work";
import { policyIssueText } from "./policy-metric-issue";
import "./archive-readiness.css";

export function ArchiveReadiness({
  view,
  work,
  line,
  selection,
}: {
  view: ArchivedStudyView;
  work: ArchiveWork;
  line: string[];
  selection?: string;
}) {
  const en = useProductLocale().locale === "en";
  const t = (zh: string, english: string) => (en ? english : zh);
  const [text, setText] = useState(selection ?? "");
  const combos = requestedCombos(text);
  const current = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState<Partial<Record<CheckName, Check>>>({});
  const [verified, setVerified] = useState<{ valid: () => boolean }>();
  useSyncExternalStore(work.subscribe, work.snapshot);
  useLayoutEffect(
    () => () => {
      current.current?.abort();
      current.current = null;
    },
    [],
  );
  const supported =
    view.actor === view.player && view.publicBoard.length >= 4 && view.study.scope === "complete-tree";
  const items: [CheckName, string][] = [
    ["root", t("起点双方范围", "Both root ranges")],
    ["target", t("目标行动线及双方范围", "Target line and both ranges")],
    ["oop", "OOP · EV / EQ"],
    ["ip", "IP · EV / EQ"],
    ["groups", t("成牌与顺听分组 EV / EQ", "Made hand and straight draw groups · EV / EQ")],
    ...(combos ?? []).map((combo, i): [CheckName, string] => [
      `combo-${i}`,
      combo + t(" · 行动 EV / EQ", " · action EV / EQ"),
    ]),
    ["breakdown", t("全范围 EV 构成表", "EV breakdown table")],
    ["parts", (combos?.[0] ?? "") + t(" · 分行动终局贡献", " · action and outcome contributions")],
  ];
  const labels = {
    verified: t("已验证", "Verified"),
    running: t("计算中", "Reading"),
    failed: t("失败", "Failed"),
    unsupported: t("不支持", "Unsupported"),
    idle: t("未请求", "Not requested"),
  };
  function clear() {
    setChecks({});
    setVerified(undefined);
  }
  function cancel() {
    current.current?.abort();
    current.current = null;
    clear();
    setBusy(false);
  }
  async function start() {
    if (!combos || current.current || !supported) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
    current.current = controller;
    clear();
    setBusy(true);
    try {
      const valid = await prepareArchive(
        work,
        view,
        combos,
        signal,
        (key, check) => {
          if (current.current === controller) setChecks((prev) => ({ ...prev, [key]: check }));
        },
        readContribution,
      );
      if (valid && current.current === controller) setVerified({ valid });
    } catch {
      if (current.current === controller && signal.aborted)
        setChecks((prev) =>
          Object.fromEntries(
            Object.entries(prev).map(([name, check]) => [
              name,
              check?.state === "running" ? { state: "failed", detail: "POLICY_VALUE_TIMEOUT" } : check,
            ]),
          ),
        );
    } finally {
      if (current.current === controller) {
        current.current = null;
        setBusy(false);
      }
    }
  }
  const stale = verified && !verified.valid();
  return (
    <section className="rl-archive-prep" data-archive-preparation>
      <h3>{t("提问前核对", "Prepare readings")}</h3>
      <p>
        {view.identity} · {view.study.provenance.nodes.toLocaleString()} {t("节点", "nodes")}
      </p>
      <p>
        {line.join(" → ")} · {view.publicBoard.join(" ")} · {view.player === 0 ? "OOP" : "IP"} · {view.potBb}{" "}
        bb
      </p>
      <p>
        {t("物理路径", "Physical path")} {JSON.stringify(view.study.path)}
        {view.stacksBb && " · " + t("后手", "Stacks") + " " + view.stacksBb.join(" / ") + " bb"}
      </p>
      {!supported ? (
        <p>
          {t(
            "请进入完整档的转牌或河牌决策节点，选择行动席。",
            "Select the acting seat at a turn or river decision in a complete study.",
          )}
        </p>
      ) : (
        <>
          <p>
            {t(
              "输入 1 至 8 个实体组合，空格分隔。首手核对 EV 构成。只核对当前节点可查组合，不代表解已收敛。",
              "Enter 1–8 exact hands separated by spaces. The first includes action contributions. Checks cover available hands, not convergence.",
            )}
          </p>
          <label>
            {t("实体组合", "Exact hands")}
            <input
              value={text}
              disabled={busy}
              maxLength={96}
              spellCheck={false}
              onChange={(e) => {
                clear();
                setText(e.target.value);
              }}
            />
          </label>
          {!!text && !combos && (
            <p role="alert">
              {t(
                "请用点数和花色输入两张不同的牌，组合不能重复。",
                "Use two different cards with suits. Do not repeat a combination.",
              )}
            </p>
          )}
          <ul>
            {items.map(([key, name]) => {
              const check = checks[key],
                state = stale ? "idle" : (check?.state ?? "idle");
              return (
                <li key={key} data-check={key} data-check-state={state}>
                  <span>{name}</span>
                  <b>{labels[state]}</b>
                  {!stale && check?.detail && (
                    <small>
                      {state !== "failed"
                        ? check.detail
                        : check.detail === "ARCHIVE_COMBO_UNAVAILABLE"
                          ? t(
                              "该组合不可达、未归档或读数不完整。",
                              "Hand unreachable, missing or incomplete.",
                            )
                          : check.detail.startsWith("POLICY_") ||
                              check.detail.startsWith("VALUE_") ||
                              check.detail === "BUSY"
                            ? policyIssueText(check.detail, en)
                            : t(
                                "未能核实来源或读数，请核对档案、行动线和读取权限后重试。",
                                "Could not verify the reading. Check study, path and access before retrying.",
                              )}
                    </small>
                  )}
                </li>
              );
            })}
          </ul>
          <div role="status" data-prepared={!!verified && !stale}>
            {verified &&
              (stale
                ? t("缓存已失效，请重新核对。", "Cache expired. Verify again.")
                : t(
                    "读数已验证。关闭详情后请复核实际画面。",
                    "Readings verified. Check the visible panels after closing.",
                  ))}
          </div>
          <button type="button" disabled={!busy && !combos} onClick={busy ? cancel : () => void start()}>
            {busy
              ? t("取消核对", "Cancel")
              : Object.keys(checks).length
                ? t("重新核对", "Verify again")
                : t("开始核对", "Verify readings")}
          </button>
        </>
      )}
    </section>
  );
}
