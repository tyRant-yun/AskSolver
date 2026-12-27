import { useEffect, useRef, useState } from "react";
import { sceneError, tr, type SceneStep } from "./studio-scene";
import type { Side } from "./studio-pair";
import { charges, checkdownFee } from "./studio-costs";
import { openWorkspace, saveWorkspace } from "./studio-workspace";
import {
  addVersions,
  maxVersions,
  readVersions,
  renameVersion,
  versionBytes,
  versionName,
  versionPack,
  type Version,
} from "./studio-versions";
import { VersionComparison } from "./VersionComparison";
import { tableLabel, lineLabel } from "./RangeScenarioSettings";
import base from "./RangeScenarios.module.css";
import css from "./RangeVersions.module.css";

type Props = {
  step: SceneStep;
  side: Side;
  board: readonly string[];
  boardIssue: string;
  versions: Version[];
  remember: (versions: Version[]) => void;
  canSave: boolean;
  close: () => void;
  load: (step: SceneStep) => void;
  compare: (file: Version) => void;
  download: (data: unknown, name: string, limit?: number) => void;
};
function message(e: unknown) {
  switch (e instanceof Error ? e.message : "") {
    case "range-version-duplicate":
      return tr(
        "已有同名版本。请先改名，未覆盖任何记录。",
        "That name is in use. Rename it first. Nothing was replaced.",
      );
    case "range-version-name":
      return tr(
        "请输入 1–80 个字符的单行名称。",
        "Use a single line of 1–80 characters.",
      );
    case "range-version-full":
      return tr(
        "最多保留 8 个版本。可先导出版本包，再移除旧版本。",
        "Keep up to 8 versions. Export a pack before removing older versions.",
      );
    case "range-version-invalid":
      return tr(
        "文件格式、版本顺序或内容校验失败。未导入任何版本。",
        "File type, ordering or contents failed verification. Nothing was imported.",
      );
    case "range-version-size":
      return tr(
        "版本包不能超过 4 MiB。请分开导出模板。",
        "The pack exceeds 4 MiB. Export individual templates.",
      );
    default:
      return sceneError(e);
  }
}
function suggest(versions: Version[]) {
  let i = 1;
  while (versions.some((v) => v.name === "V" + i)) i++;
  return "V" + i;
}
const stack = (v: Version) =>
  (v.snapshot.startStackCbb ?? v.snapshot.stackCbb) / 100 + "bb.json";
export function RangeVersions({
  step,
  side,
  board,
  boardIssue,
  versions,
  remember,
  canSave,
  close,
  load,
  compare,
  download,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [name, title] = useState(() => suggest(versions));
  const [selected, choose] = useState(versions[0]?.identity);
  const [busy, block] = useState(false);
  const [remove, confirm] = useState(false);
  const [renaming, rename] = useState<string>();
  const [error, fail] = useState("");
  const [status, notify] = useState("");
  const active = versions.find((v) => v.identity === selected) ?? versions[0];
  const price = active && charges(active.snapshot.table, active.recipe?.costs);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function pick(id: string) {
    choose(id);
    confirm(false);
    rename(undefined);
    fail("");
    notify("");
  }
  async function run(job: () => Promise<void>) {
    if (busy) return;
    block(true);
    fail("");
    notify("");
    try {
      await job();
    } catch (e) {
      fail(message(e));
    } finally {
      block(false);
    }
  }
  function replace(next: Version[], id?: string) {
    remember(next);
    pick(id ?? next[0]?.identity);
    title(suggest(next));
  }
  async function save() {
    const file = await saveWorkspace(step, versionName(name));
    const next = addVersions(versions, [file]);
    replace(next, file.identity);
    notify(
      next.length > versions.length
        ? tr(
            "已在本页记录。离开前可导出模板或版本包。",
            "Recorded for this page. Export a template or pack before leaving.",
          )
        : tr("此版本已存在。", "This version is already listed."),
    );
  }
  async function importFiles(files: File[]) {
    if (!files.length) return;
    let next = versions;
    if (files.length > maxVersions) throw Error("range-version-full");
    if (files.reduce((n, f) => n + f.size, 0) > versionBytes)
      throw Error("range-version-size");
    for (const file of files)
      next = addVersions(
        next,
        await readVersions(await file.text(), suggest(next)),
      );
    replace(next, next[versions.length]?.identity ?? active?.identity);
    notify(
      tr("校验通过。新增版本 ", "Verified. New versions: ") +
        (next.length - versions.length),
    );
  }
  async function changeName() {
    if (!active || renaming === undefined) return;
    const item = await renameVersion(active, renaming);
    if (
      versions.some(
        (v) =>
          v !== active &&
          v.name.normalize("NFC") === item.name.normalize("NFC"),
      )
    )
      throw Error("range-version-duplicate");
    replace(
      versions.map((v) => (v === active ? item : v)),
      item.identity,
    );
  }
  async function saveAll() {
    const pack = await versionPack(versions);
    download(
      pack,
      "AskSolver-HU-versions-" +
        pack.identity.slice(0, 10) +
        "-" +
        stack(versions[0]),
      versionBytes,
    );
  }
  return (
    <dialog
      ref={ref}
      className={base.dialog + " " + css.dialog}
      aria-label={tr("版本与模板", "Versions & templates")}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!busy) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className={base.top}>
        <h2>{tr("版本与模板", "Versions & templates")}</h2>
        <span>
          {versions.length} / {maxVersions} ·{" "}
          {tr(
            "本页暂存，导出后可跨会话使用",
            "Session only. Export to reopen later.",
          )}
        </span>
        <div className={base.row}>
          <button disabled={busy} onClick={close}>
            {tr("返回场景", "Back to scene")}
          </button>
        </div>
      </header>
      <fieldset disabled={busy} className={css.body}>
        <aside className={css.sidebar}>
          <div className={css.entry}>
            <label>
              {tr("版本名称", "Version name")}
              <input
                aria-label={tr("版本名称", "Version name")}
                maxLength={80}
                value={name}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => title(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.nativeEvent.isComposing &&
                    canSave
                  ) {
                    e.preventDefault();
                    void run(save);
                  }
                }}
              />
            </label>
            <button
              className={base.primary}
              onClick={() => void run(save)}
              disabled={
                !canSave || !name.trim() || versions.length >= maxVersions
              }
            >
              {tr("记录当前版本", "Capture current")}
            </button>
            {!canSave && (
              <small>
                {tr(
                  "先补全场景或载入模板。",
                  "Complete the scene or load a template.",
                )}
              </small>
            )}
            <div className={css.actions}>
              <button onClick={() => picker.current?.click()}>
                {tr("导入版本", "Import")}
              </button>
              <button
                disabled={!versions.length}
                onClick={() => void run(saveAll)}
              >
                {tr("导出版本包", "Export pack")}
              </button>
            </div>
            <input
              hidden
              ref={picker}
              type="file"
              accept=".json"
              multiple
              aria-label={tr("导入版本或模板", "Import versions or template")}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                void run(() => importFiles(files));
              }}
            />
          </div>
          <strong>{tr("选择比较基准", "Comparison baseline")}</strong>
          <div className={css.list}>
            {versions.map((v) => (
              <button
                key={v.identity}
                aria-label={tr("选择版本 ", "Select version ") + v.name}
                onClick={() => pick(v.identity)}
                aria-pressed={active === v}
              >
                <b title={v.name}>{v.name}</b>
                <small>
                  {tableLabel(v.snapshot.table)} ·{" "}
                  {lineLabel(v.recipe?.line ?? v.snapshot.line)} ·{" "}
                  {v.snapshot.seats.oop}/{v.snapshot.seats.ip}
                </small>
              </button>
            ))}
            {!versions.length && (
              <p>
                {tr(
                  "记录当前，修改后再记录一次。也可导入编辑文件、快照或版本包。",
                  "Capture now, edit and capture again. Or import an editable file, snapshot or pack.",
                )}
              </p>
            )}
          </div>
          {active && (
            <div className={css.detail}>
              <strong title={active.name}>{active.name}</strong>
              <small>
                {active.recipe
                  ? tr("含场景配方", "Scene recipe")
                  : active.line
                    ? tr("含行动线", "Action line")
                    : tr("最终范围", "Final ranges")}{" "}
                · {tr("覆写", "Edits")}{" "}
                {active.snapshot.overrides.ip.length +
                  active.snapshot.overrides.oop.length}
              </small>
              <small>
                {tr("底池", "Pot")} {active.snapshot.potCbb / 100} bb ·{" "}
                {tr("后手", "Behind")} {active.snapshot.stackCbb / 100} bb
              </small>
              {price && (
                <small>
                  {tr("每人前注", "Ante")} {price.anteCbb / 100} bb ·{" "}
                  {tr("过牌到底抽水", "Fee")}{" "}
                  {checkdownFee(price, active.snapshot.potCbb) / 100} bb
                  <br />
                  {tr(
                    "按当前毛底池估算，导入研究需确认无抽水副本。",
                    "At current gross pot. Studies require an explicit unraked copy.",
                  )}
                </small>
              )}
              <small
                title={active.snapshot.source.label}
                className={css.source}
              >
                {active.snapshot.source.label}
              </small>
              <div className={css.actions}>
                <button
                  className={base.primary}
                  onClick={() =>
                    void run(async () => {
                      const next = await openWorkspace(JSON.stringify(active));
                      load(next);
                      close();
                    })
                  }
                >
                  {tr("载入模板", "Load template")}
                </button>
                <button
                  onClick={() => {
                    compare(active);
                    close();
                  }}
                >
                  {tr("用作对比", "Compare")}
                </button>
                <button
                  onClick={() =>
                    void run(async () =>
                      download(
                        active,
                        "AskSolver-HU-workspace-" +
                          active.identity.slice(0, 10) +
                          "-" +
                          stack(active),
                      ),
                    )
                  }
                >
                  {tr("导出模板", "Export template")}
                </button>
                <button
                  onClick={() => {
                    confirm(false);
                    rename(renaming === undefined ? active.name : undefined);
                  }}
                >
                  {renaming === undefined
                    ? tr("改名", "Rename")
                    : tr("取消改名", "Cancel")}
                </button>
              </div>
              {renaming !== undefined && (
                <div className={css.rename}>
                  <input
                    aria-label={tr("改为", "Rename to")}
                    value={renaming}
                    maxLength={80}
                    onChange={(e) => rename(e.target.value)}
                  />
                  <button onClick={() => void run(changeName)}>
                    {tr("确定改名", "Save name")}
                  </button>
                </div>
              )}
              <button
                className={css.remove}
                onClick={() => {
                  if (remove) replace(versions.filter((v) => v !== active));
                  else confirm(true);
                }}
              >
                {remove
                  ? tr("确认从本页移除", "Confirm removal")
                  : tr("移除版本", "Remove version")}
              </button>
              {remove && (
                <button onClick={() => confirm(false)}>
                  {tr("取消移除", "Keep version")}
                </button>
              )}
            </div>
          )}
        </aside>
        <VersionComparison
          current={step}
          versions={versions}
          active={active}
          side={side}
          board={board}
          boardIssue={boardIssue}
        />
      </fieldset>
      <footer className={css.foot}>
        {error ? (
          <p className={base.error} role="alert">
            {error}
          </p>
        ) : (
          <p role="status">
            {busy
              ? tr("正在校验…", "Verifying…")
              : status ||
                tr(
                  "模板保留原始权重与可用的历史，不含公牌。载入可撤销，移除不影响已保存的研究。",
                  "Templates retain raw weights and available history without the board. Loading can be undone. Removal leaves saved studies intact.",
                )}
          </p>
        )}
      </footer>
    </dialog>
  );
}
