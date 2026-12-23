import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { z } from "zod";
import { askAgent, type Proposal } from "../../contracts/research-agent.ts";
import {
  operations,
  readOperations,
  researchFocus,
  type ResearchFocus,
  type ResearchOperation,
  type ResearchReply,
} from "../../contracts/research.ts";
import type { Target } from "./presentation.ts";
import { problem } from "./observe.ts";
import {
  rangeMetrics,
  extraFigures,
  resultReview,
  compareMetrics,
  comboMetrics,
} from "./agent-result.ts";
import { resolveLine } from "./agent-line.ts";
import { approvals } from "./agent-approval.ts";
import { runAgent } from "./agent-engine.ts";

export type LocalView = {
  focus: ResearchFocus | null;
  show: (
    target: Target,
    path: ResearchFocus["path"],
  ) => Promise<{
    status: "shown";
    panel: Target["panel"];
    seat?: 0 | 1;
    combo?: string;
  }>;
};
type Call = (
  name: ResearchOperation,
  input: unknown,
  compute: boolean,
  local?: LocalView,
) => Promise<ResearchReply>;
const ack = z.strictObject({
  action: z.literal("ack"),
  turn: z.uuid(),
  id: z.uuid(),
  focus: researchFocus.nullable(),
});
const action = z.discriminatedUnion("action", [
  ack,
  z.strictObject({
    action: z.literal("confirm"),
    id: z.uuid(),
    acceptDecoded: z.boolean(),
  }),
  z.strictObject({ action: z.literal("reject"), id: z.uuid() }),
  z.strictObject({ action: z.literal("status"), jobId: z.uuid() }),
]);
const failure = (message: string): ResearchReply => ({
  ok: false,
  code: "INFORMATION_RESTRICTED",
  message,
});
function safe(error: unknown) {
  return error instanceof Error &&
    !(error instanceof z.ZodError) &&
    /^[一-龥]/.test(error.message) &&
    !/[\r\n\\/]/.test(error.message)
    ? error.message.slice(0, 180)
    : "请求未完成，请检查模型、连接或研究参数。";
}
function keyOf(c?: string) {
  return c?.match(/../g)?.sort().join("");
}
const text = (value: unknown) => JSON.stringify(value).slice(0, 1100);
export function embeddedAgent(
  call: Call,
  allowed: () => boolean,
  engine = runAgent,
) {
  const tickets = approvals((n, q) => call(n, q, true));
  const live = new Map<string, AbortController>();
  const waiting = new Map<string, (a: z.infer<typeof ack>) => void>();
  async function control(raw: unknown) {
    if (!allowed()) throw Error("当前页面不可使用研究服务");
    const q = action.parse(raw);
    switch (q.action) {
      case "ack": {
        const accept = waiting.get(q.id);
        if (!accept) throw Error("展示命令已经失效");
        accept(q);
        return {};
      }
      case "reject":
        tickets.reject(q.id);
        return {};
      case "confirm":
        return tickets.confirm(q.id, q.acceptDecoded);
      case "status":
        return tickets.status(q.jobId);
    }
  }
  async function ask(
    q: z.infer<typeof askAgent>,
    signal: AbortSignal,
    emit: (e: unknown) => void,
  ) {
    function check() {
      signal.throwIfAborted();
      if (!allowed()) throw Error("研究权限已关闭");
    }
    check();
    let card: Proposal | undefined;
    const refs: string[] = [];
    let latestCombo: string | undefined;
    let range: string | undefined;
    let simple = true;
    let basis: unknown[] | undefined;
    let contributions: string | undefined;
    const local: LocalView = {
      focus: q.focus,
      show: async (target, path) => {
        check();
        const id = randomUUID();
        const focus = await new Promise<ResearchFocus>((resolve, reject) => {
          function end(value?: ResearchFocus | null) {
            waiting.delete(id);
            clearTimeout(timer);
            signal.removeEventListener("abort", abort);
            if (value) resolve(value);
            else
              reject(
                problem("VIEW_UNAVAILABLE", "未收到指定研究视图的显示确认"),
              );
          }
          const abort = () => end();
          const timer = setTimeout(abort, 18000);
          signal.addEventListener("abort", abort, { once: true });
          waiting.set(id, (a) => {
            if (a.turn !== q.turn) throw Error("展示窗口不匹配");
            const f = a.focus;
            end(
              f &&
                f.studyId === target.study.slice(6) &&
                f.panel === target.panel &&
                JSON.stringify(f.path) === JSON.stringify(path) &&
                (target.seat === undefined || f.seat === target.seat) &&
                (!target.combo || keyOf(f.combo) === keyOf(target.combo))
                ? f
                : null,
            );
          });
          emit({ type: "display", command: { id, ...target } });
        });
        local.focus = focus;
        return {
          status: "shown",
          panel: target.panel,
          seat: target.seat,
          combo: target.combo,
        };
      },
    };
    const first =
      q.focus && !q.resultJobId
        ? await call("view.current", {}, true, local)
        : null;
    if (first && !first.ok) throw Error(first.message);
    check();
    const execute = async (
      name: ResearchOperation,
      input: unknown,
    ): Promise<ResearchReply> => {
      check();
      if (!Object.hasOwn(operations, name)) return failure("没有这项操作");
      const valid = operations[name].safeParse(input);
      if (!valid.success)
        return {
          ok: false,
          code: "INVALID_INPUT",
          message: "参数不符 " + valid.error.issues[0].path.join("."),
        };
      if (
        !readOperations.has(name) &&
        ![
          "solve.preview",
          "constraint.preview",
          "job.get",
          "job.list",
          "job.cancel",
        ].includes(name)
      )
        return failure("提交只能在桌面确认卡上完成");
      emit({ type: "progress", text: name });
      const preview = name === "solve.preview" || name === "constraint.preview";
      if (preview || name === "job.cancel") {
        if (card) tickets.reject(card.id);
        card = undefined;
      }
      if (name === "job.cancel") {
        try {
          card = await tickets.cancel(
            operations["job.cancel"].parse(input).jobId,
          );
          return {
            ok: true,
            data: { pendingUserConfirmation: true, cancelled: false },
          };
        } catch (err) {
          return failure(safe(err));
        }
      }
      const result = await call(name, valid.data, true, local);
      check();
      if (result.ok) {
        if (name === "range.preview") {
          if (range) simple = false;
          range = rangeMetrics(result.data);
          const request = operations["range.preview"].parse(valid.data);
          if (
            range &&
            (request.ranges.kind === "threeBetBands" ||
              request.ranges.kind === "threeBet")
          ) {
            basis = [q.question, request, result.data, range];
            return {
              ok: true,
              data: {
                ...z.record(z.string(), z.unknown()).parse(result.data),
                verified: range,
                note: "产品将自动呈现以上完整表格。回复只解释假设、可靠性和局限，不抄写数字，不做心算，不添加示例数值。",
              },
            };
          }
        } else if (
          !["capabilities.get", "view.current", "theory.lookup"].includes(name)
        )
          simple = false;
        if (name === "solve.preview")
          range = rangeMetrics(
            z.object({ summary: z.unknown() }).parse(result.data).summary,
          );
        if (name === "combo.contributions") {
          const row = await call("combo.inspect", valid.data, true, local);
          if (!row.ok) return row;
          const { result: parts } = z
            .object({ result: z.unknown() })
            .parse(result.data);
          contributions = comboMetrics(row.data, parts);
          refs.push(name + " " + text(valid.data));
          return {
            ok: true,
            data: {
              ...z.record(z.string(), z.unknown()).parse(result.data),
              verified: contributions,
              note: "核对栏会直接显示以上数字。showdown 包括摊牌输赢，不能推断胜率。与界面按投入方式分的六类口径不同。请只解释，不重列数字。",
            },
          };
        }
        if (
          name === "node.inspect" ||
          name === "view.show" ||
          name === "combo.inspect"
        ) {
          const at = operations["node.inspect"].strip().parse(input);
          const interpreted = await resolveLine(
            at.studyId,
            at.path,
            async (q) => {
              check();
              return call("node.inspect", q, true, local);
            },
          );
          if (!interpreted.ok) return interpreted;
          const confirmedLine = interpreted.line;
          if (name === "view.show") {
            const here = await call("view.current", {}, true, local);
            if (!here.ok) return here;
            emit({
              type: "progress",
              text: (
                "已展示 · " +
                (confirmedLine.join(" → ") || "根节点") +
                " " +
                (local.focus?.combo ?? "")
              ).slice(0, 100),
            });
            refs.push(
              "已展示 " + text(local.focus) + " " + confirmedLine.join(" "),
            );
            return {
              ok: true,
              data: {
                ...z.record(z.string(), z.unknown()).parse(result.data),
                confirmedLine,
                screen: here.data,
              },
            };
          }
          if (name === "combo.inspect") {
            refs.push(name + " " + text(valid.data));
            latestCombo = comboMetrics(result.data);
          }
          return {
            ok: true,
            data: {
              ...z.record(z.string(), z.unknown()).parse(result.data),
              confirmedLine,
              ...(name === "combo.inspect" ? { verified: latestCombo } : {}),
            },
          };
        }
        if (preview) {
          card = tickets.prepare(name, result.data);
          const data = z
            .object({ intentId: z.string(), previewId: z.string() })
            .passthrough()
            .parse(result.data);
          const { intentId, previewId, ...rest } = data;
          void intentId;
          void previewId;
          return {
            ok: true,
            data: {
              ...rest,
              pendingUserConfirmation: !!card,
              submitted: false,
            },
          };
        }
        if (name === "job.get" || name === "node.compare")
          refs.push(name + " " + text(valid.data));
      }
      if (result.ok && name === "node.compare")
        return {
          ok: true,
          data: {
            ...z.record(z.string(), z.unknown()).parse(result.data),
            verified: compareMetrics(result.data),
          },
        };
      return result;
    };
    try {
      const review = q.resultJobId
        ? await resultReview(q.resultJobId, execute)
        : undefined;
      const answer = await engine(
        q,
        review ?? first?.data ?? null,
        review ? async () => failure("此次只解释已核验的作业回执。") : execute,
        signal,
      );
      check();
      const context = [
        "提问时 " + text(q.focus),
        "最后定位 " + text(local.focus),
        ...refs.slice(-4),
      ]
        .join("\n")
        .slice(0, 3000);
      const verified = review?.verified ?? contributions ?? latestCombo;
      const evidence = [
        verified ? "Solver 核对\n" + verified : "",
        range ? "本机范围预览\n" + range : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      if (!card && simple && basis && extraFigures(answer, basis)) {
        return {
          answer:
            evidence +
            "\n\n模型补充了预览与本题之外的数字，请以本机结果为准。原文仅本轮可展开，不写入历史。",
          unverified: answer,
          context,
        };
      }
      return {
        answer: evidence
          ? (evidence + "\n\n模型讲解\n" + answer).slice(0, 16000)
          : answer,
        context,
        proposal: card,
      };
    } catch (e) {
      if (card) tickets.reject(card.id);
      throw e;
    }
  }
  async function serve(raw: unknown, res: ServerResponse) {
    const request = askAgent.safeParse(raw);
    res.writeHead(200, {
      "Content-Type": request.success
        ? "application/x-ndjson; charset=utf-8"
        : "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (!request.success) {
      try {
        res.end(JSON.stringify({ ok: true, data: await control(raw) }));
      } catch (error) {
        res.end(JSON.stringify({ ok: false, message: safe(error) }));
      }
      return;
    }
    const q = request.data;
    function emit(data: unknown) {
      if (!res.destroyed && !res.writableEnded)
        res.write(JSON.stringify(data) + "\n");
    }
    if (live.has(q.turn) || live.size >= 4) {
      emit({ type: "error", message: "有对话正在处理，请稍后重试" });
      res.end();
      return;
    }
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    live.set(q.turn, controller);
    try {
      const result = await ask(q, controller.signal, emit);
      emit({ type: "done", result });
    } catch (error) {
      emit({ type: "error", message: safe(error) });
    } finally {
      live.delete(q.turn);
      res.end();
    }
  }
  return {
    serve,
    close() {
      for (const c of live.values()) c.abort();
      tickets.clear();
    },
  };
}
