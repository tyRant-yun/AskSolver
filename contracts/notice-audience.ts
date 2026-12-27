import { z } from "zod";
import type { ProductLocale } from "./product-locale.ts";

// Deployed v1 clients reject the entire feed on an unknown property. Use
// an opt-in namespace of the immutable signed ID for public display hints.
// Older readers continue to see ordinary text. This is not access control.
const prefix = "aud1-";
const selector = z.strictObject({
  gpu: z.enum(["any", "nvidia", "amd", "intel"]).default("any"),
  engine: z.enum(["any", "cpu", "gpu", "policy", "lock"]).default("any"),
  language: z.enum(["any", "zh", "en"]).default("any"),
  topic: z.enum(["notice", "issue", "release", "recall"]).default("notice"),
});
type Selection = z.infer<typeof selector>;
export type NoticeAudience = {
  locale: ProductLocale;
  adapters: readonly Exclude<Selection["gpu"], "any">[];
  engines: ReadonlySet<Exclude<Selection["engine"], "any">>;
};
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const everyone = selector.parse({});

export function noticeIdFor(name: string, options: z.input<typeof selector>) {
  const s = selector.parse(options);
  return slug.parse(
    [
      prefix.slice(0, -1),
      s.gpu,
      s.engine,
      s.language,
      s.topic,
      slug.parse(name),
    ].join("-"),
  );
}
function selection(id: string): Selection | undefined {
  if (!id.startsWith(prefix)) return everyone;
  const [gpu, engine, language, topic, ...name] = id
    .slice(prefix.length)
    .split("-");
  if (!slug.safeParse(name.join("-")).success) return;
  const result = selector.safeParse({ gpu, engine, language, topic });
  return result.success ? result.data : undefined;
}
export function noticeTopic(id: string) {
  return selection(id)?.topic;
}
export function noticeMatches(id: string, local: NoticeAudience): boolean {
  const s = selection(id);
  return (
    !!s &&
    (s.language === "any" ||
      s.language === (local.locale === "en" ? "en" : "zh")) &&
    (s.gpu === "any" || local.adapters.includes(s.gpu)) &&
    (s.engine === "any" || local.engines.has(s.engine))
  );
}
