import { useEffect, useState } from "react";
import { practiceStreet } from "../../i18n/practice-messages";
import { PlayerBreakdown } from "./PlayerProfile";
import { playerProfileSchema, type PlayerProfile } from "./player-profile";
import { gameCall } from "./client";
import {
  practiceProgressSchema,
  type PracticeProgress,
} from "./practice-progress";
import { seatLabel, value } from "./PracticeDecision";
import s from "./PracticeReview.module.css";

export type Drill = { handId: string; decision: number };
export function PracticeFocus({
  en,
  onReview,
  onRepeat,
  locked,
  setLocked,
}: {
  en: boolean;
  onReview: (id: Drill) => void;
  onRepeat: (id: Drill) => void;
  locked: boolean;
  setLocked: (v: boolean) => void;
}) {
  const [progress, setProgress] = useState<PracticeProgress>(),
    [profile, setProfile] = useState<PlayerProfile>(),
    [error, setError] = useState(""),
    [confirm, setConfirm] = useState(false),
    [load, setLoad] = useState(0);
  const unknown = en ? "Could not read progress." : "读取进度失败。";
  useEffect(() => {
    let current = true;
    setError("");
    void Promise.all([
      gameCall("game_practice_progress"),
      gameCall("game_practice_profile"),
    ])
      .then(([result, rows]) => {
        if (current) {
          const parsed = practiceProgressSchema.parse(result);
          setProfile(playerProfileSchema.parse(rows));
          setProgress(parsed);
        }
      })
      .catch((e: unknown) => {
        if (current) setError(e instanceof Error ? e.message : unknown);
      });
    return () => {
      current = false;
    };
  }, [load, unknown]);
  async function reset() {
    setLocked(true);
    setError("");
    try {
      await gameCall("game_practice_reset", {
        confirmation: "reset-practice-progress/1",
      });
      setConfirm(false);
      setProgress(undefined);
      setProfile(undefined);
      setLoad((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : unknown);
    } finally {
      setLocked(false);
    }
  }
  return (
    <section
      className={s.focus}
      aria-label={en ? "Your local progress" : "本机练习进度"}
    >
      <h3>{en ? "Your local progress" : "本机练习进度"}</h3>
      <p>
        {en
          ? "Local reviews only. Grading requires a verified study. Guided retries, imports and duplicate decisions are excluded."
          : "仅记录本机新发且已复盘的本人决定。可靠原档才能评分，重复决定、提示重练和导入牌局不计入。"}
      </p>
      {error && (
        <p role="alert">
          {error}{" "}
          <button disabled={locked} onClick={() => setLoad((v) => v + 1)}>
            {en ? "Retry" : "重试"}
          </button>
        </p>
      )}
      {!progress && !error && (
        <p role="status">{en ? "Loading…" : "正在读取…"}</p>
      )}
      {progress && (
        <>
          {profile && (
            <PlayerBreakdown {...{ en, profile, onReview, onRepeat, locked }} />
          )}
          {progress.opportunities === 0 ? (
            <p className={s.result}>
              {en
                ? "No graded decisions yet. Review a completed study hand to get started."
                : "暂无可评分的决定。用达标的研究进行练习，完局后打开整手复盘。"}
            </p>
          ) : (
            <details className={s.contexts}>
              <summary>
                {en
                  ? "By street, position and action faced"
                  : "按街道、位置和面对的行动查看"}
              </summary>
              <p>
                <strong>
                  {en ? "Graded decisions " : "可评分决定 "}
                  {progress.opportunities} · {en ? "Mistakes " : "可确认失误 "}
                  {progress.errors}
                </strong>
              </p>
              <div className={s.scrollTable}>
                <table className={s.ev}>
                  <thead>
                    <tr>
                      <th>{en ? "Spot" : "场景"}</th>
                      <th>{en ? "Errors / samples" : "失误 / 样本"}</th>
                      <th>{en ? "Rate" : "失误率"}</th>
                      <th>{en ? "Mean loss per mistake" : "每错平均损失"}</th>
                      <th>{en ? "Highest loss" : "组内最大损失"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {progress.groups.map((group) => {
                      const key = [group.hero, group.street, group.facing].join(
                        "/",
                      );
                      const context = {
                        open: en ? "Unopened" : "未面对下注",
                        bet: en ? "Facing a bet" : "面对下注",
                        raise: en ? "Facing a raise" : "面对加注",
                      }[group.facing];
                      const target = group.focus;
                      return (
                        <tr key={key}>
                          <td>
                            {seatLabel(group.hero)} ·{" "}
                            {practiceStreet(group.street)} · {context}
                          </td>
                          <td>
                            {group.errors} / {group.opportunities}
                          </td>
                          <td>{(100 * group.errorRate).toFixed(1)}%</td>
                          <td>
                            {group.meanLossBb === null
                              ? "—"
                              : value(group.meanLossBb) + " bb"}
                          </td>
                          <td>
                            {target ? (
                              <>
                                <button
                                  disabled={locked}
                                  onClick={() => onReview(target)}
                                >
                                  {en ? "Review " : "复盘 "}
                                  {value(target.lossBb)} bb
                                </button>{" "}
                                <button
                                  disabled={locked}
                                  onClick={() => onRepeat(target)}
                                >
                                  {en ? "Drill" : "重练"}
                                </button>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className={s.note}>
                {en
                  ? "Sorted by error rate × mean cost per mistake × n/(n+8). Small samples carry less weight."
                  : "按失误率 × 每错平均损失 × 样本数 / (样本数 + 8) 排序，小样本影响较低。"}
              </p>
            </details>
          )}
          {confirm ? (
            <div role="group" aria-label={en ? "Confirm reset" : "确认重置"}>
              <p>
                {en
                  ? "Clear hand and daily quiz progress in this workspace? Hands and studies stay available. Only new deals will count."
                  : "清空此工作区的对局画像、每日答题和复习进度？保留牌谱和研究，重置后仅统计新发的手牌。"}
              </p>
              <button disabled={locked} onClick={() => setConfirm(false)}>
                {en ? "Cancel" : "取消"}
              </button>{" "}
              <button disabled={locked} onClick={() => void reset()}>
                {en ? "Confirm reset" : "确认重置"}
              </button>
            </div>
          ) : (
            <button disabled={locked} onClick={() => setConfirm(true)}>
              {en ? "Reset progress" : "重置练习进度"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
