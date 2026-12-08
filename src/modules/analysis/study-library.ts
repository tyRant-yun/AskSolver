import { z } from "zod";
import { refSchema } from "./domain.ts";
import { researchHypothesisSchema } from "./research-context.ts";

/** Independent identity: deliberately has no hand, report or Bot fields. */
export const studyRecordSchema = z
  .object({
    id: z.string().min(1),
    version: z.number().int().positive(),
    name: z.string().trim().min(1).max(200),
    workspaceId: z.string().min(1),
    updated: z.string().datetime(),
    input: researchHypothesisSchema,
    copiedFrom: refSchema.optional(),
  })
  .strict();
export type StudyRecord = z.infer<typeof studyRecordSchema>;

export type StudyCatalogEntry = Pick<
  StudyRecord,
  "id" | "name" | "version" | "updated"
> & {
  status: "draft" | "job" | "solution" | "missing-artifact";
  catalog: {
    rules: "HU NLHE";
    positions: ["OOP", "IP"];
    rake: "none";
    board?: string[];
    pot?: number;
    stack?: number;
    ranges?: [import("./domain").Ref, import("./domain").Ref];
    treeHash?: string;
    inputHash?: string;
    engineCommit?: string;
    queryModel?: string;
    quality: string;
    coverage: string;
    missing: string[];
    solution?: import("./domain").Ref;
    copiedFrom?: import("./domain").Ref;
  };
};
export type StudyCatalogPage = {
  items: StudyCatalogEntry[];
  nextOffset: number | null;
  total: number;
};
