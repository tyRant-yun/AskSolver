/**
 * Some runtime builds return a JSON tool failure with HTTP 200. Never treat
 * that envelope, or an owner status without a job identity, as a running job.
 */
export function readCompactReply<T>(action: string, ok: boolean, data: T): T {
  if (
    !ok ||
    (data && typeof data === "object" && "ok" in data && data.ok === false)
  ) {
    const message =
      data && typeof data === "object" && "message" in data
        ? data.message
        : undefined;
    throw Error(typeof message === "string" ? message : "研究服务不可用");
  }
  if (action === "status") {
    if (
      !data ||
      typeof data !== "object" ||
      !("stage" in data) ||
      typeof data.stage !== "string" ||
      !data.stage.trim()
    ) {
      throw Error("无效的计算作业状态");
    }
    if (
      !["idle", "planned", "saved", "failed"].includes(data.stage) &&
      (!("id" in data) || typeof data.id !== "string" || !data.id.trim())
    ) {
      throw Error("无效的计算作业状态");
    }
  }
  return data;
}
