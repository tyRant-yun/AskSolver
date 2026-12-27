import { useState, useEffect, useRef } from "react";
import { callAnalysis, connectAnalysis } from "./client";
import { studyText } from "../../i18n/study-copy";
import type { RealTool } from "./real-domain";
import { restoreStudyDraft } from "./study-draft";
import { studyRecordSchema, type StudyCatalogPage } from "./study-library";
import {
  favoriteName,
  favoritePrefix,
} from "./studio-favorites";
import type { RangeSnapshot } from "./studio-snapshot";
import { openWorkspace } from "./studio-workspace";
import {
  sceneError,
  tr,
  importedStep,
  type SceneStep,
} from "./studio-scene";
import type { Side } from "./studio-pair";
import { RangeExchange } from "./RangeExchange";
import type { RangePresetSummary, RangePreset } from "./RangePresetControls";
import styles from "./RangeScenarios.module.css";

async function call<T>(tool: RealTool, input = {}) {
  return (await callAnalysis<T>(await connectAnalysis(), tool, input)).data;
}

import { draftFromScene, sceneFromDraft } from "./studio-handoff";

type LibraryPage = {
  page?: StudyCatalogPage;
  singles?: RangePresetSummary[];
  error?: string;
  restricted?: boolean;
};

function accessNotice(error: unknown) {
  const msg = error instanceof Error ? error.message : String(error);
  if (!/^INFORMATION_RESTRICTED(?: · |$)/.test(msg)) return;
  if (msg.includes("完成当前整手练习")) return studyText("navFinishEntirePracticeHand");
  if (msg.includes("独立作答")) return studyText("navFinishTheDecisionOrRecordYourUseOfAReferenceBeforeOpeningStudy");
  return tr("暂时无法访问研究库，请在恢复访问后重试。", "Study access is restricted. Retry when access is restored.");
}

// Publish both lists together. A restriction on either request hides all
// previous workspace names, while unrelated failures keep a usable list.
async function readLibrary(offset: number): Promise<LibraryPage> {
  const session = await connectAnalysis();
  const [pairs, singles] = await Promise.allSettled([
    callAnalysis<StudyCatalogPage>(session, "real_study_list", { offset, limit: 50 }),
    callAnalysis<RangePresetSummary[]>(session, "real_range_presets"),
  ]);
  const errors: string[] = [];
  for (const result of [pairs, singles]) {
    if (result.status === "rejected") {
      const error = accessNotice(result.reason);
      if (error) return { restricted: true, error };
      errors.push(sceneError(result.reason));
    }
  }
  return {
    page: pairs.status === "fulfilled" ? pairs.value.data : undefined,
    singles: singles.status === "fulfilled" ? singles.value.data : undefined,
    error: [...new Set(errors)].join(" · "),
  };
}

type Props = {
  step: SceneStep;
  side: Side;
  canSave: boolean;
  board:string[];
  exportFile?: (name:string)=>Promise<void>;
  unrakedCopy: boolean;
  load: (next: SceneStep) => void;
  compare: (snapshot: RangeSnapshot, name: string) => void;
  notify: (message: string) => void;
  run: (job: () => Promise<void>) => void;
};
export function RangeScenarioLibrary({
  step,
  side,
  board,
  canSave,
  exportFile,
  unrakedCopy,
  load,
  compare,
  notify,
  run,
}: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [catalog, setCatalog] = useState<LibraryPage>();
  const [offset, setOffset] = useState(0),
    [revision, setRevision] = useState(0);
  const { page, singles = [], error: listError } = catalog ?? {};
  const { snapshot: s } = step;
  useEffect(() => {
    let live = true;
    setCatalog(undefined);
    void readLibrary(offset).then(
      (result) => { if (live) setCatalog(result); },
      (error) => { if (live) setCatalog({ error: sceneError(error) }); },
    );
    return () => { live = false; };
  }, [offset, revision]);

  const withAccess = (job: () => Promise<void>) =>
    run(async () => {
      if (!catalog || catalog.restricted) return;
      try {
        await job();
      } catch (e) {
        const error = accessNotice(e);
        if (!error) throw e;
        setCatalog({ restricted: true, error });
      }
    });
  const items = page?.items.filter((item) =>
    item.name.startsWith(favoritePrefix),
  );
  const save = () =>
    withAccess(async () => {
      const title = favoriteName(name);
      const draft = await draftFromScene(step,false,unrakedCopy);
      const record = studyRecordSchema.parse(
        await call("real_study_save", {
          name: title,
          input: {
            draft: {
              ...draft,
              name: title,
              streetMenus: JSON.stringify(draft.streetMenus),
            },
          },
        }),
      );
      await sceneFromDraft(restoreStudyDraft(record.input.draft));
      setOffset(0);
      setRevision((v) => v + 1);
      notify(tr("已收藏到研究库 · ", "Saved to studies · ") + name.trim());
    });
  const read = (studyId: string, comparison: boolean) =>
    withAccess(async () => {
      const record = studyRecordSchema.parse(
        await call("real_study_get", { studyId }),
      );
      if (record.id !== studyId || !record.name.startsWith(favoritePrefix))
        throw Error("range-favorite-modified");
      const { step: loaded } = await sceneFromDraft(
        restoreStudyDraft(record.input.draft),
      );
      if (comparison) compare(loaded.snapshot, record.name);
      else load(loaded);
    });

  return (
    <>
      <strong>{tr("双方收藏", "Saved pairs")}</strong>
      <p>
        {tr(
          "新建带星标的研究草稿，保留双方原始权重和翻前来源。",
          "Creates a starred study draft with both raw ranges and the preflop source.",
        )}
      </p>
      <input
        aria-label={tr("收藏名称", "Favorite name")}
        placeholder={tr("为此场景命名", "Name this scene")}
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
      />
      <button
        className={styles.mainButton}
        type="button"
        disabled={!name.trim() || !canSave || !catalog || catalog.restricted}
        onClick={save}
      >
        {tr("收藏到研究库", "Save to studies")}
      </button>
      <button type="button" disabled={!exportFile} onClick={()=>exportFile && run(()=>exportFile(name))}>
        {tr("导出编辑文件","Export editable file")}
      </button>
      <p>{tr("编辑文件保留翻前行动、条件、目标、锁定和手调，不含公牌。仅在本页打开。","Editable files retain history, terms, targets, locks and edits. No board. Open here only.")}</p>
      <div className={styles.list}>
        {!catalog && <p role="status">{tr("正在读取收藏…", "Reading favorites…")}</p>}
        {listError && (
          <p role="status">
            {listError}{" "}
            <button type="button" onClick={() => setRevision((v) => v + 1)}>
              {tr("重试", "Retry")}
            </button>
          </p>
        )}
        {items?.length === 0 && (
          <p>{tr("本页还没有双方收藏。", "No saved pairs on this page.")}</p>
        )}
        {items?.map((item) => {
          const title = item.name.slice(favoritePrefix.length);
          return (
            <div className={styles.row} key={item.id}>
              <button
                type="button"
                aria-label={tr("打开收藏 ", "Open favorite ") + title}
                title={item.name + " · " + item.updated}
                onClick={() => read(item.id, false)}
              >
                {title}
              </button>
              <button
                type="button"
                aria-label={tr("对比收藏 ", "Compare favorite ") + title}
                onClick={() => read(item.id, true)}
              >
                {tr("对比", "Compare")}
              </button>
            </div>
          );
        })}
        {page && (offset > 0 || page.nextOffset !== null) && (
          <div className={styles.row}>
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - 50))}
            >
              {tr("前一页", "Previous")}
            </button>
            <button
              type="button"
              disabled={page.nextOffset === null}
              onClick={() => setOffset(page.nextOffset ?? offset)}
            >
              {tr("后一页", "Next")}
            </button>
          </div>
        )}
      </div>
      <section>
        <strong>{tr("从编辑文件或快照恢复双方", "Restore a file or snapshot")}</strong>
        <button type="button" onClick={() => picker.current?.click()}>
          {tr("打开快照 JSON", "Open snapshot JSON")}
        </button>
        <input
          type="file"
          hidden
          ref={picker}
          accept=".json,application/json"
          aria-label={tr("快照文件", "Snapshot file")}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file)
              run(async () => {
                if (file.size > 512 * 1024) throw Error("range-snapshot-size");
                load(await openWorkspace(await file.text()));
              });
          }}
        />
      </section>
      <section>
        <strong>
          {tr("替换单席", "Replace one seat")} · {side.toUpperCase()}{" "}
          {s.seats[side]}
        </strong>
        {singles.length > 0 && (
          <select
            aria-label={tr("工作区单席预设", "Workspace range")}
            value=""
            onChange={(e) => {
              const name = e.target.value;
              if (name)
                withAccess(async () => {
                  const preset = await call<RangePreset>(
                    "real_range_preset_get",
                    { name },
                  );
                  if (preset.name !== name)
                    throw Error("range-favorite-modified");
                  load(importedStep(step, side, preset.weights, "workspace"));
                });
            }}
          >
            <option value="">
              {tr("选择工作区预设", "Choose a named range")}
            </option>
            {singles.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        <RangeExchange seat={side} label={side.toUpperCase()+tr(" 范围文本"," range text")}
          weights={s[side]} board={board} action={tr("导入到 ","Import into ")+side.toUpperCase()}
          apply={(weights,unit,operation)=>run(async()=>load(importedStep(step,side,weights,unit,operation)))}
        />
      </section>
    </>
  );
}
