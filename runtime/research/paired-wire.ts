import { z } from "zod";

const tuple = z.tuple([
  z.string(), z.boolean(), z.string(), z.number(), z.number(), z.number().nullable(), z.number().nullable(),
  z.array(z.number()).max(256).nullable(), z.array(z.number()).max(256).nullable(),
]).transform(([combo,blocked,status,reach,jointMass,share,evBb,strategy,actionEvBb]) => ({
  combo,blocked,status,reach,jointMass,share,evBb,strategy,actionEvBb,
}));
const side = z.array(tuple).min(1).max(1326);
const distribution = z.looseObject({ rows:z.tuple([side,side]) });
const wire = z.strictObject({
  rowEncoding:z.literal("node-lock-rows/1"),
  result:z.looseObject({
    nodes:z.array(z.looseObject({
      source:distribution, fixed:distribution, baseline:distribution, locked:distribution,
    })).min(1).max(17),
  }),
});

// Only expand the authenticated worker's known tuple layout. The full
// public schema and the original plan are checked after reconstruction.
export function unpackComparison(reply:unknown):unknown {
  if(typeof reply==="object" && reply!==null && "rowEncoding" in reply) return wire.parse(reply).result;
  return z.strictObject({result:z.unknown()}).parse(reply).result;
}
