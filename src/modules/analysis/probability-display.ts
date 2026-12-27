import { useSyncExternalStore } from "react";
import { getProductLocale } from "../../i18n/product-locale";
import type { ProductLocale } from "../../../contracts/product-locale";

export type ProbabilityUnit = "%" | "‰";
export const probabilityUnitKey = "asksolver.study.probabilityUnit.v1";
let current: ProbabilityUnit | undefined;
const listeners=new Set<()=>void>();
export const probabilityUnitFrom=(value:unknown):ProbabilityUnit=>value==="‰"?"‰":"%";
/** Unit preference is presentation-only, shared across the study page. */
export function getProbabilityUnit():ProbabilityUnit{
  if(current===undefined){
    try{current=probabilityUnitFrom(window.localStorage.getItem(probabilityUnitKey));}
    catch{current="%";}
  }
  return current;
}
export function setProbabilityUnit(value:ProbabilityUnit){
  current=probabilityUnitFrom(value);
  try{window.localStorage.setItem(probabilityUnitKey,current);}catch{/* private storage may be unavailable */}
  listeners.forEach(fn=>fn());
}
function subscribe(fn:()=>void){
  listeners.add(fn);
  const update=(e:StorageEvent)=>{if(e.key===probabilityUnitKey){current=probabilityUnitFrom(e.newValue);fn();}};
  if(typeof window!=="undefined")window.addEventListener("storage",update);
  return ()=>{listeners.delete(fn);if(typeof window!=="undefined")window.removeEventListener("storage",update);};
}
export function useProbabilityUnit(){return useSyncExternalStore(subscribe,getProbabilityUnit,()=>"%" as const);}
const finite=(p:unknown):p is number=>typeof p==="number"&&Number.isFinite(p)&&p>=0&&p<=1;

/** Common formatter for probabilities, not bet-size % pot, EV, or percentage-point differences. */
export function formatProbability(p:number|null|undefined,options:{unit?:ProbabilityUnit;locale?:ProductLocale;digits?:number;allowAboveOne?:boolean}={}){
  if(typeof p!=="number"||!Number.isFinite(p)||p<0||(!options.allowAboveOne&&p>1))return "—";
  const unit=options.unit??getProbabilityUnit();
  if(p===0)return "0"+unit;
  const shown=p*(unit==="‰"?1000:100);
  const locale=(options.locale??getProductLocale())==="en"?"en-US":"zh-CN";
  if(options.digits!==undefined&&shown>=1){
    return new Intl.NumberFormat(locale,{minimumFractionDigits:options.digits,maximumFractionDigits:options.digits,useGrouping:false}).format(shown)+unit;
  }
  return new Intl.NumberFormat(locale,{notation:shown<1e-6?"scientific":"standard",maximumSignificantDigits:shown>=1?4:3,useGrouping:false}).format(shown)+unit;
}
export function rawProbability(p:number|null|undefined,unit:ProbabilityUnit=getProbabilityUnit()){
  return finite(p)?`${String(p*(unit==="‰"?1000:100))}${unit} (p=${String(p)})`:"—";
}

// Strategy action frequencies and equity are conditional percentages. The
// global selector applies only to reach, mass, and range composition.
export function formatStrategyProbability(p:number|null|undefined,options:{locale?:ProductLocale;digits?:number;allowAboveOne?:boolean}={}){
  return formatProbability(p,{...options,unit:"%"});
}

/** EQR is EV / (pot × equity). Its sign follows EV and its unit stays %. */
export function formatEquityRealization(
  ratio: number | null | undefined,
  options: { locale?: ProductLocale; digits?: number } = {},
) {
  if (typeof ratio !== "number" || !Number.isFinite(ratio)) return "—";
  const magnitude = formatStrategyProbability(Math.abs(ratio), { ...options, allowAboveOne: true });
  return ratio < 0 ? "-" + magnitude : magnitude;
}
