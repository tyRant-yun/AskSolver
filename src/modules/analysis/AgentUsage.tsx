import { useState } from "react";
import type { AgentConfig } from "../../../contracts/research-agent";
import type { TurnBudgetReceipt } from "../../../contracts/research-budget";
import {
  tokenPrices,
  type EstimatedCost,
} from "../../../contracts/research-pricing";
import { useProductLocale } from "../../i18n/product-locale";

const decimal = (value: string) =>
  /^(?:\d+\.?\d*|\.\d+)$/.test(value.trim()) ? Number(value) : NaN;
export function PriceFields({
  config,
  change,
}: {
  config: AgentConfig;
  change: (c: AgentConfig) => void;
}) {
  const { locale } = useProductLocale(),
    t = (a: string, b: string) => (locale === "en" ? b : a);
  const [draft, edit] = useState(() => ({
    currency: config.prices?.currency ?? "CNY",
    input: String(config.prices?.input ?? ""),
    cached: String(config.prices?.cached ?? ""),
    output: String(config.prices?.output ?? ""),
  }));
  const empty = !draft.input && !draft.cached && !draft.output;
  function update(next: typeof draft) {
    edit(next);
    const parsed = tokenPrices.safeParse({
      currency: next.currency,
      input: decimal(next.input),
      output: decimal(next.output),
      ...(next.cached.trim() ? { cached: decimal(next.cached) } : {}),
    });
    change({ ...config, prices: parsed.success ? parsed.data : undefined });
  }
  return (
    <details className="rl-profile-details" data-rate-settings>
      <summary>
        {t("本地费用估算", "Local cost estimate")} ·{" "}
        {config.prices?.currency ?? t("未启用", "Off")}
      </summary>
      <p>
        {t(
          "填写每百万 token 的单价。缓存价留空按普通输入计。估算只含 token，不代表实际账单。",
          "Prices per million tokens. A blank cached rate uses the input price. Estimates cover tokens only. Check your provider bill.",
        )}
      </p>
      <div className="rl-profile-fields">
        <label>
          {t("币种", "Currency")}
          <select
            data-rate="currency"
            value={draft.currency}
            onChange={(e) =>
              update({
                ...draft,
                currency: tokenPrices.shape.currency.parse(e.target.value),
              })
            }
          >
            {tokenPrices.shape.currency.options.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {(["input", "cached", "output"] as const).map((key, i) => (
          <label key={key}>
            {
              [
                t("普通输入", "Input"),
                t("缓存输入（可选）", "Cached (optional)"),
                t("输出", "Output"),
              ][i]
            }
            <input
              type="text"
              data-rate={key}
              maxLength={18}
              inputMode="decimal"
              autoComplete="off"
              value={draft[key]}
              onChange={(e) => update({ ...draft, [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {!empty && (
        <div>
          <small role="status">
            {config.prices
              ? t(
                  "本次使用。保存模型配置后可继续用。",
                  "Active. Save this profile to keep these rates.",
                )
              : t(
                  "请输入正数单价，缓存可为零。补齐前不估算。",
                  "Enter positive rates. Cached input may be free. No estimate until complete.",
                )}
          </small>
          <button
            type="button"
            onClick={() =>
              update({ ...draft, input: "", cached: "", output: "" })
            }
          >
            {t("清除单价", "Clear rates")}
          </button>
        </div>
      )}
    </details>
  );
}

export function formatEstimate(cost: EstimatedCost) {
  const n = (x: number) =>
    x > 0 && x < 0.000001
      ? "<0.000001"
      : x.toLocaleString("en-US", { maximumFractionDigits: 6 });
  return (
    cost.currency +
    " " +
    (cost.high === cost.low ? n(cost.low) : n(cost.low) + " – " + n(cost.high))
  );
}
export function UsageDetails({ budget: b }: { budget: TurnBudgetReceipt }) {
  const { locale } = useProductLocale(),
    t = (a: string, b: string) => (locale === "en" ? b : a);
  if (!b.providerRequests || b.usageReports === undefined) return null;
  return (
    <span data-usage-details>
      {t("已报用量", "Usage reported")} {b.usageReports}/{b.providerRequests} ·{" "}
      {t("输入缓存命中", "Cached input")}{" "}
      {b.cacheHitTokens == null
        ? t("未知", "unknown")
        : b.cacheHitTokens.toLocaleString() +
          " token" +
          (b.inputTokens
            ? " (" +
              ((100 * b.cacheHitTokens) / b.inputTokens).toFixed(1) +
              "%)"
            : "")}
      <br />
      {b.estimatedCost === null ? (
        t("用量不全，费用未知。", "Partial usage. Cost unknown.")
      ) : b.estimatedCost ? (
        <b data-estimate>
          {t("本轮估算", "Estimated")} {formatEstimate(b.estimatedCost)}
          {b.estimatedCost.low !== b.estimatedCost.high &&
            t("（部分缓存用量未知）", " (cache usage incomplete)")}
        </b>
      ) : (
        t(
          "未设置单价。可在模型设置中开启估算。",
          "Set rates in model settings to estimate cost.",
        )
      )}
    </span>
  );
}
