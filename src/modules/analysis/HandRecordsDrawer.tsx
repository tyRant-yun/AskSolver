import { studyText, studyTerm } from "../../i18n/study-copy";
import { useProductLocale } from "../../i18n/product-locale";
import { useEffect, useState, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { gameCall } from "../play/client";
import { downloadHandBackup } from "../play/hand-backup";
import {
  emptyQuery,
  visibleHands,
  replayStart,
  handResult,
  handTime,
  type RecordQuery,
} from "../play/hand-history";
import type { HandSummary, HandView } from "../play/domain";
import { streetNames } from "../play/domain";
import { practiceReplayUrl } from "./practice-origin";
import { StudyDrawer } from "./StudyDrawer";
import { LoadingPlaceholder } from "../../shared/LoadingPlaceholder";

export function HandRecordsDrawer({
  open,
  onClose,
  onLeaveStudy,
}: {
  open: boolean;
  onClose: () => void;
  onLeaveStudy?: () => void;
}) {
  const {locale} = useProductLocale();
  const route = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState<RecordQuery>(() => {
    const params = new URLSearchParams(route.search);
    return (
      route.state?.recordQuery ?? {
        ...emptyQuery,
        position: params.get("position") ?? "",
        street: params.get("street") ?? "",
        markedOnly: params.get("marked") === "1",
      }
    );
  });
  const { position, street, markedOnly, number, order } = query;
  const [hands, setHands] = useState<HandSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState("");
  const [error, setError] = useState("");
  const [backupMessage, setBackupMessage] = useState("");
  const [reload, setReload] = useState(0);
  const ticket = useRef(0);
  const visible = visibleHands(hands, query);
  const filtered =
    position || street || markedOnly || number || order !== "recent";
  useEffect(
    () => () => {
      ticket.current++;
    },
    [open],
  );
  async function openHand(row: HandSummary) {
    const request = ++ticket.current;
    setOpening(row.id);
    setError("");
    try {
      let sequence = 0;
      if (row.complete && (street || markedOnly)) {
        const hand = await gameCall<HandView>("game_get", { handId: row.id });
        if (ticket.current !== request) return;
        sequence = replayStart(hand, query);
      }
      onLeaveStudy?.();
      // The editor may have replaced its URL after saving or loading a template.
      const entry = window.history.state;
      window.history.replaceState(
        { ...entry, usr: { ...entry?.usr, recordQuery: query } },
        "",
      );
      navigate(practiceReplayUrl(row.id, sequence), {
        state: { fromRecords: true },
      });
    } catch (e) {
      if (ticket.current === request) setError(String(e));
    } finally {
      if (ticket.current === request) setOpening("");
    }
  }
  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError("");
    setHands([]);
    setOpening("");
    let active = true;
    void gameCall<HandSummary[]>("game_list", {
      position: position || undefined,
      street: street === "" ? undefined : Number(street),
      markedOnly,
    })
      .then((v) => {
        if (active) {
          setHands(v.filter((hand) => hand.players === 2 && !hand.sng));
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(String(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, position, street, markedOnly, reload]);
  async function exportHands() {
    try {
      setBackupMessage("");
      setError("");
      setBackupMessage(await downloadHandBackup("asksolver-hands.json", locale));
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <StudyDrawer open={open} onClose={onClose} title={studyText("navHUHandHistory")}>
      <fieldset className="rl-record-fields" disabled={!!opening}>
        <label>
          {studyText("navHandNumber")}<input
            type="search"
            placeholder={studyText("navSearchByNumber")}
            value={number}
            onChange={(e) => setQuery({ ...query, number: e.target.value })}
          />
        </label>
        <label>
          {studyText("navPosition")}<select
            value={position}
            onChange={(e) => setQuery({ ...query, position: e.target.value })}
          >
            <option value="">{studyText("navAllPositions")}</option>
            {["BB", "BTN/SB", "OOP", "IP"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          {studyText("navMyDecisions")}<select
            value={street}
            onChange={(e) => setQuery({ ...query, street: e.target.value })}
          >
            <option value="">{studyText("navAllStreets")}</option>
            {streetNames.slice(0, 4).map((v, i) => (
              <option value={i} key={v}>
                {studyTerm(v)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {studyText("navSortBy")}<select
            value={order}
            onChange={(e) =>
              setQuery({
                ...query,
                order: e.target.value as RecordQuery["order"],
              })
            }
          >
            <option value="recent">{studyText("navMostRecent")}</option>
            <option value="gain">{studyText("navLargestWins")}</option>
            <option value="loss">{studyText("navLargestLosses")}</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={markedOnly}
            onChange={(e) =>
              setQuery({ ...query, markedOnly: e.target.checked })
            }
          />
          {studyText("navFlaggedDecisionsOnly")}</label>
        <button disabled={!filtered} onClick={() => setQuery(emptyQuery)}>
          {studyText("navResetFilters")}</button>
      </fieldset>
      <div
        className="rl-record-results"
        aria-label={studyText("navHandList")}
        aria-busy={loading}
      >
        {error && (
          <p role="alert">
            {error}{" "}
            <button onClick={() => setReload((n) => n + 1)}>{studyText("navReload")}</button>
          </p>
        )}
        {loading ? (
          <LoadingPlaceholder rows={4} label={studyText("navLoadingHUHands")}/>
        ) : (
          <>
            <p role="status">
              {studyText("nav0Hands", visible.length)}
              {street
                ? studyText("navOpen") +
                  studyTerm(streetNames[Number(street)]) +
                  (markedOnly
                    ? studyText("navFirstFlagOtherwiseFirstDecision")
                    : studyText("navFirstDecision"))
                : markedOnly
                  ? studyText("navFirstFlaggedDecision")
                  : studyText("navReplayFromTheStart")}
            </p>
            {visible.length > 0 && (
              <div className="rl-record-cols">
                <span>{studyText("navHandTime")}</span>
                <span>{studyText("navPositionStartingStack")}</span>
                <span>{studyText("navDecisionsFlags")}</span>
                <span>{studyText("navNetResult")}</span>
              </div>
            )}
            {visible.map((h) => (
              <button
                key={h.id}
                disabled={!!opening}
                onClick={() => void openHand(h)}
              >
                <span>
                  <strong>{studyText("navHand0",h.number)}</strong>
                  <time
                    dateTime={h.created}
                    title={new Date(h.created).toLocaleString(locale)}
                  >
                    {locale === "en" && Number.isFinite(Date.parse(h.created)) ? new Intl.DateTimeFormat("en",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(h.created)) : handTime(h.created)}
                  </time>
                </span>
                <span>
                  {h.position ?? "HU"}
                  <small>{h.practice ? h.practice.stacksCbb[h.hero] / 100 + " bb" : h.stackBb ? h.stackBb + " bb" : "—"}</small>
                </span>
                <span>
                  {studyText("nav0Decisions",h.decisions)}
                  <small data-marked={!!h.marked}>
                    {h.marked ? studyText("nav0Flags",h.marked) : studyText("navNoFlags")}
                  </small>
                </span>
                <strong
                  data-net={
                    h.net === null || !h.net
                      ? "flat"
                      : h.net > 0
                        ? "win"
                        : "loss"
                  }
                >
                  {studyTerm(handResult(h))}
                </strong>
                <b>
                  {opening === h.id
                    ? studyText("navLoading")
                    : h.complete
                      ? studyText("navReplay")
                      : h.stopped
                        ? studyText("navView")
                        : studyText("navContinue")}
                </b>
              </button>
            ))}
            {!visible.length && !error && (
              <div className="rl-no-records">
                <strong>
                  {filtered ? studyText("navNoMatchingHeadsUpHands") : studyText("navNoHeadsUpHandsYet")}
                </strong>
                <p>
                  {filtered
                    ? studyText("navTryAnotherNumberPositionOrStreet")
                    : studyText("navOnceYouFinishAPracticeHandReturnHereToRevisitAnyDecision")}
                </p>
                {filtered ? (
                  <button onClick={() => setQuery(emptyQuery)}>{studyText("navClearFilters")}</button>
                ) : (
                  <a href="/play">{studyText("navGoToHUPractice")}</a>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <details>
        <summary>{studyText("navHistoryAndExport")}</summary>
        <p>
          {studyText("navFiltersCheckTheLatest1000HandsAndReturnUpTo100SearchAndSortApplyToTheseResultsExportIncludesAllHands")}</p>
        <button onClick={() => void exportHands()}>{studyText("navExportHandHistory")}</button>
        {backupMessage && <p role="status">{backupMessage}</p>}
        <a href="/play">{studyText("navGoToHUPractice")}</a>
      </details>
    </StudyDrawer>
  );
}
