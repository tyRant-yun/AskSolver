import { z } from "zod";
import { handClass, positionSeat, presentationPanel } from "../../contracts/research-harness.ts";
import { studyCombo } from "../../contracts/solver/offline-study.ts";
import type { ResearchFocus } from "../../contracts/research.ts";
import type { toolCall } from "./provider-transport.ts";
import { displayInput } from "./agent-line.ts";

type Tool = { type:string; function:{name:string; description?:string; parameters:unknown} };
type Call = z.infer<typeof toolCall>;
type Prepared = { call:Call; showHere?:true; expand?:string; invalid?:string };

const node = z.strictObject({includeValues:z.boolean().optional()});
const hand = z.strictObject({
  seat:positionSeat.optional(),combo:studyCombo.optional(),includeValues:z.boolean().optional(),
});
const range = z.strictObject({
  seat:positionSeat.optional(),hand:handClass.optional(),includeValues:z.boolean().optional(),
});
const show = z.strictObject({
  panel:presentationPanel.optional(),seat:positionSeat.optional(),combo:studyCombo.optional(),
  hand:handClass.optional(),path:displayInput.shape.path.optional(),
}).refine(x=>!(x.combo && x.hand));
const line = z.strictObject({
  start:z.enum(["root","current"]).optional(),
  path:displayInput.shape.path,seat:positionSeat,read:z.enum(["node","combo"]),
  combo:studyCombo.optional(),includeValues:z.boolean().optional(),show:z.boolean().optional(),
});
function tool(name:string, description:string, schema:z.ZodType):Tool {
  return {type:"function",function:{name,description,
    parameters:z.toJSONSchema(schema,{target:"openapi-3.0"})}};
}
const shortcuts = [
  tool("node_inspect","提问节点的行动菜单。仅问数值时才用 includeValues。",node),
  tool("combo_inspect","本节点实体组合，如 AsKd。默认当前查看席、选中组合。",hand),
  tool("range_report","本节点全范围与牌类，hand 如 AKs。默认查看席。",range),
  tool("view_show","仅应用户要求展示。默认原位策略，整格用 hand，实体用 combo。其他路径从根写 OOP:check 等行动名。",show),
];
const lineRead=tool("line_read","从当前或根沿具名行动线读目标决策，路径如 OOP:check、IP:bet-to:500、2c。",line);

// Expose one extra schema at a time. Keep the real schema and strict service
// checks, removing only documentation and fields supplied by the host.
function supplement(source:Tool, anchored:boolean):Tool {
  if (source.function.name === "line_read") return lineRead;
  const clean = JSON.parse(JSON.stringify(source.function.parameters, (k,x)=>
    k === "$schema" || k === "description" ? undefined : x));
  if (anchored && clean.properties?.studyId) {
    delete clean.properties.studyId;
    if (clean.required) clean.required = clean.required.filter((s:string)=>s!=="studyId");
  }
  return {type:source.type,function:{
    ...source.function,parameters:clean,description:source.function.description?.slice(0,150),
  }};
}

export function smallCatalog(all:readonly Tool[], focus?:ResearchFocus) {
  const allowed = new Map(all.map(t=>[t.function.name,t]));
  const discovery = allowed.has("capabilities_get");
  const basic = focus ? shortcuts.filter(t=>allowed.has(t.function.name)) : [];
  const extra = all.filter(t=>t.function.name!=="capabilities_get" &&
    !basic.some(b=>b.function.name===t.function.name));
  const options = extra.map(t=>t.function.name);
  const lookup = z.strictObject({tool:z.enum(options).optional()});
  if (discovery) basic.push(tool("capabilities_get","查权限。tool 可指定一个工具，下轮开放其参数，本轮不执行它。",lookup));
  let selected:string|undefined;
  const isOmitted = (name:string) => discovery && name!==selected && options.includes(name);
  function expand(name?:string) {
    if (!name || !options.includes(name) || selected === name) return false;
    selected = name;
    return true;
  }
  function tools(): Tool[] {
    if(!discovery)return [...all];
    const current = selected && allowed.get(selected);
    return current ? [...basic,supplement(current,!!focus)] : [...basic];
  }
  function prepare(call:Call):Prepared {
    const name = call.function.name;
    const fail = (msg = "参数不符合当前清单。只传列出的字段，不传研究编号。")=>({call,invalid:msg});
    const set = (args:unknown):Prepared=>({call:{...call,function:{...call.function,arguments:JSON.stringify(args)}}});
    let raw:unknown;
    try { raw=JSON.parse(call.function.arguments); } catch { return fail("参数必须为 JSON 对象。"); }
    if (!raw || typeof raw!=="object" || Array.isArray(raw)) return fail();
    if (name === "capabilities_get") {
      const x=lookup.safeParse(raw);
      return x.success ? {...set({}),expand:x.data.tool} : fail();
    }
    if(!focus || !discovery)return {call};
    const {studyId,path,seat} = focus;
    const at = {studyId,path};
    switch (name) {
      case "node_inspect": {
        const x=node.safeParse(raw);
        return x.success ? set({...at,...x.data,includeLedger:true}) : fail();
      }
      case "combo_inspect": {
        const x=hand.safeParse(raw);
        if(!x.success)return fail();
        const same = x.data.seat===undefined || x.data.seat===seat;
        const combo=x.data.combo ?? (same ? focus.combo : undefined);
        if (!combo) return fail("请指定实体组合，如 AsKd。");
        return set({...at,seat,...x.data,combo});
      }
      case "range_report": {
        const x=range.safeParse(raw);
        return x.success ? set({...at,seat,...x.data}) : fail();
      }
      case "view_show": {
        const x=show.safeParse(raw);
        if (!x.success) return fail();
        const {panel="strategy",...args}=x.data;
        if(panel==="report"&&(args.seat!==undefined||args.combo||args.hand))return fail();
        const defaults = !args.combo && !args.hand && !args.path &&
          (args.seat===undefined || args.seat===seat) &&
          ["strategy","lineage","ev"].includes(panel);
        return {
          ...set({...at,panel,...(panel==="report"?{}:{seat}),...args,
            ...(defaults ? focus.combo ? {combo:focus.combo} : {hand:focus.hand} : {})}),
          showHere:args.path===undefined ? true : undefined,
        };
      }
      case "line_read": {
        const x=line.safeParse(raw);
        return x.success ? set({studyId,start:"current",...x.data}) : fail();
      }
    }
    const schema=allowed.get(name)?.function.parameters as {properties?:{studyId?:unknown}}|undefined;
    if(schema?.properties?.studyId) {
      if (Object.hasOwn(raw,"studyId")) return fail();
      return set({studyId,...raw});
    }
    return {call};
  }
  return { tools,isOmitted,expand,prepare,options };
}
