import { useState, useEffect, useRef } from "react";
import { callAnalysis, connectAnalysis } from "./client";
import type { RealTool } from "./real-domain";
import { restoreStudyDraft } from "./study-draft";
import { studyRecordSchema, type StudyCatalogPage } from "./study-library";
import {
  favoriteDraft,
  favoriteName,
  favoritePrefix,
  readFavorite,
} from "./studio-favorites";
import { parseRangeSnapshot, type RangeSnapshot } from "./studio-snapshot";
import {
  sceneError,
  tr,
  importedStep,
  loadedStep,
  type SceneStep,
} from "./studio-scene";
import type { Side } from "./studio-pair";
import { parseRange } from "./range-text";
import { weightedCombos } from "./range-builder-model";
import { amount } from "./RangeBuilderControls";
import type { RangePresetSummary, RangePreset } from "./RangePresetControls";
import styles from "./RangeScenarios.module.css";

async function call<T>(tool: RealTool, input = {}) {
  return (await callAnalysis<T>(await connectAnalysis(), tool, input)).data;
}

type Props = {
  step: SceneStep;
  side: Side;
  canSave: boolean;
  load: (next: SceneStep) => void;
  compare: (snapshot: RangeSnapshot, name: string) => void;
  notify: (message: string) => void;
  run: (job: () => Promise<void>) => void;
};
export function RangeScenarioLibrary({
  step,
  side,
  canSave,
  load,
  compare,
  notify,
  run,
}: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [page, setPage] = useState<StudyCatalogPage>();
  const [offset, setOffset] = useState(0),
    [revision, setRevision] = useState(0);
  const [listError, setListError] = useState("");
  const [singles, setSingles] = useState<RangePresetSummary[]>([]);
  const [text, setText] = useState({ oop: "", ip: "" });
  const [unit, setUnit] = useState<"percent" | "fraction">("percent");
  const { snapshot: s, form } = step;
  useEffect(() => {
    let live = true;
    setListError("");
    setPage(undefined);
    void call<StudyCatalogPage>("real_study_list", { offset, limit: 50 })
      .then((p) => {
        if (live) setPage(p);
      })
      .catch((e) => {
        if (live) setListError(sceneError(e));
      });
    return () => {
      live = false;
    };
  }, [offset, revision]);
  useEffect(() => {
    let live = true;
    void call<RangePresetSummary[]>("real_range_presets")
      .then((p) => {
        if (live) setSingles(p);
      })
      .catch((e) => {
        if (live) setListError(sceneError(e));
      });
    return () => {
      live = false;
    };
  }, [revision]);
  const items = page?.items.filter((item) =>
    item.name.startsWith(favoritePrefix),
  );
  const save = () =>
    run(async () => {
      const title = favoriteName(name);
      const draft = await favoriteDraft(
        s,
        form.line === "custom" ? undefined : form,
      );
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
      await readFavorite(restoreStudyDraft(record.input.draft));
      setOffset(0);
      setRevision((v) => v + 1);
      notify(tr("已收藏到研究库 · ", "Saved to studies · ") + name.trim());
    });
  const read = (studyId: string, comparison: boolean) =>
    run(async () => {
      const record = studyRecordSchema.parse(
        await call("real_study_get", { studyId }),
      );
      if (record.id !== studyId || !record.name.startsWith(favoritePrefix))
        throw Error("range-favorite-modified");
      const { snapshot, recipe } = await readFavorite(
        restoreStudyDraft(record.input.draft),
      );
      if (comparison) compare(snapshot, record.name);
      else load(loadedStep(snapshot, recipe));
    });
  const currentText = text[side];
  let preview = "";
  if (currentText.trim()) {
    try {
      preview =
        amount(weightedCombos(parseRange(currentText, unit)), 3) +
        tr(" 加权组合", " weighted combos");
    } catch (e) {
      preview = sceneError(e);
    }
  }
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
        disabled={!name.trim() || !canSave}
        onClick={save}
      >
        {tr("收藏到研究库", "Save to studies")}
      </button>
      <div className={styles.list}>
        {listError && (
          <p>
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
        <strong>{tr("从快照恢复双方", "Restore a pair")}</strong>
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
                const snapshot = parseRangeSnapshot(await file.text());
                load(loadedStep(snapshot));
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
                run(async () => {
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
        <div className={styles.switcher}>
          <button
            type="button"
            aria-pressed={unit === "percent"}
            onClick={() => setUnit("percent")}
          >
            0–100%
          </button>
          <button
            type="button"
            aria-pressed={unit === "fraction"}
            onClick={() => setUnit("fraction")}
          >
            0–1
          </button>
        </div>
        <textarea
          aria-label={side.toUpperCase() + tr(" 范围文本", " range text")}
          maxLength={100000}
          value={currentText}
          onChange={(e) => setText({ ...text, [side]: e.target.value })}
          rows={3}
          placeholder={
            unit === "percent"
              ? "AA, A5s:37.125, KhKd:90"
              : "AA, A5s:0.37125, KhKd:0.9"
          }
        />
        {preview && <p>{preview}</p>}
        <button
          type="button"
          disabled={!currentText.trim()}
          onClick={() =>
            run(async () => {
              const weights = parseRange(currentText, unit);
              if (!weightedCombos(weights)) throw Error("range-preset-empty");
              load(importedStep(step, side, weights, unit));
            })
          }
        >
          {tr("导入到 ", "Import into ") + side.toUpperCase()}
        </button>
      </section>
    </>
  );
}
