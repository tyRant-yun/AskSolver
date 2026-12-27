import type { IncomingMessage, ServerResponse } from "node:http";
import type { VerifiedModel } from "./practice-model.ts";
import type { OfflineStudies } from "../analysis/offline-study.ts";
import type { Cpu } from "../research/observe.ts";
import { practiceStudies, type PracticeStudies } from "./practice-study.ts";

export type PracticeOptions = {
  studies?: PracticeStudies;
  /** Authenticated local job.get only, before a deal or after completion. */
  readExperiment?: (jobId: string) => Promise<unknown>;
  /** Must be the research module's complete readOpponentReceipt validator. */
  verifyModelReceipt?: (jobId: string, raw: unknown) => VerifiedModel;
  onDeal?: () => void;
};
/** The private policy reader may operate during a hand. Public research, reference
 * and value endpoints must observe the same restriction as the analysis tools. */
export function practiceGateway(
  studies: OfflineStudies,
  cpu: Cpu | undefined,
  blocked: () => boolean,
) {
  const active = new Set<ServerResponse>();
  const allowed = () => !blocked();
  const options: PracticeOptions = {
    studies: practiceStudies(studies, cpu),
    onDeal() {
      // Prevent old streaming or pending evaluations crossing into a new answer.
      for (const response of active)
        if (!response.writableEnded) response.destroy();
      active.clear();
    },
  };
  function enter(req: IncomingMessage, res: ServerResponse) {
    const path = req.url?.split("?", 1)[0] ?? "";
    if (
      !/^\/api\/(?:research|compact|analysis\/(?:offline-turn|policy-evaluation|resident-flop|cpu-study|reference|reference-catalog))(?:\/|$)/.test(
        path,
      )
    )
      return true;
    if (blocked()) {
      res.writeHead(403, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(
        JSON.stringify({
          ok: false,
          code: "INFORMATION_RESTRICTED",
          message: "请先完成当前作答，再查看研究与参考。",
        }),
      );
      return false;
    }
    active.add(res);
    const done = () => {
      active.delete(res);
    };
    res.once("close", done);
    res.once("finish", done);
    return true;
  }
  return { options, enter, allowed };
}
