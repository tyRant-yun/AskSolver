export type FilterPreviewRow = {
  conditionalProbability: number | null;
  allocation: readonly number[] | null;
};

export type FilterPreview = { share: number | null; mix: number[] | null };
const valid = (p: number | null | undefined): p is number =>
  typeof p === "number" && Number.isFinite(p) && p >= 0 && p <= 1;

export function knownFilterMass(rows: readonly FilterPreviewRow[]): number | null {
  return rows.every(row => valid(row.conditionalProbability))
    ? rows.reduce((sum,row)=>sum+row.conditionalProbability!,0)
    : null;
}

/** Fill and colors are presentation only. Each eligible combo is counted once. */
export function filterPreview(rows: readonly FilterPreviewRow[], total: number | null, actions: number): FilterPreview {
  const mass=knownFilterMass(rows);
  const values=Array<number>(actions).fill(0);
  const haveMix=actions>0 && mass!==null && mass>0 && rows.every(row=>{
    const w=row.conditionalProbability!;
    if(!w)return true;
    const allocation=row.allocation;
    if(!allocation || allocation.length!==actions || !allocation.every(valid) ||
       Math.abs(allocation.reduce((n,p)=>n+p,0)-1)>1e-6)return false;
    for(let i=0;i<actions;i++)values[i]+=allocation[i]*w;
    return true;
  });
  return {
    share: total!==null && total>0 && mass!==null ? Math.min(1,mass/total) : null,
    mix: haveMix ? values.map(p=>p/mass!) : null,
  };
}

export function filterPreviewWidth(share:number|null, normalized:boolean) {
  return share===null || share<=0 ? 0 : normalized ? 1 : share;
}
