import { storageTargetIntent, policyStartSupported, type StorageProfile, type StorageTargetIntent } from "../../../contracts/solver/storage-target";
import { nativeFreezeProtocol, type CpuOptionalFeatures } from "../../../contracts/solver/cpu-optional";

export type ValuedStorageMode = "full" | "standard" | "compact";
export type GpuStorageMode = ValuedStorageMode | "rlp";
export type CpuStorageMode = ValuedStorageMode | "policy";
const profile = (mode: ValuedStorageMode): StorageProfile => `s3-valued-${mode}/1`;
const intent = (p: StorageProfile, byteAudit: boolean, qualityAudit: boolean): StorageTargetIntent =>
  ({profile:p,audit:byteAudit?"independent-full":"writer-and-index",qualityAudit});

// There is no implicit compatibility fallback: a selected valued format either
// resolves to its authenticated producer, uses an explicitly chosen legacy
// path, or blocks before the worker starts. Archive replay preserves its input.
export function gpuStorageSelection(input: {
  ready:boolean; mode:GpuStorageMode; dcfr:boolean; archiveReplay:boolean;
  profiles:readonly StorageProfile[]; legacyFull:boolean; legacyReduced:boolean;
  useLegacy:boolean; byteAudit:boolean; qualityAudit:boolean;
}) {
  const {ready,mode,dcfr,archiveReplay,profiles,legacyFull,legacyReduced,useLegacy,byteAudit,qualityAudit}=input;
  const native = mode!=="rlp" && dcfr && profiles.includes(profile(mode));
  const legacy = mode!=="rlp" && dcfr && (mode==="full"?legacyFull:legacyReduced);
  const targetIntent = ready&&!archiveReplay&&native&&!useLegacy ? intent(profile(mode),byteAudit,qualityAudit) : undefined;
  const directFull = ready&&!archiveReplay&&useLegacy&&legacy&&mode==="full";
  const reducedArchive = ready&&!archiveReplay&&useLegacy&&legacy&&(mode==="standard"||mode==="compact") ? mode:undefined;
  const blocked = !ready ? "checking" : archiveReplay||mode==="rlp"||targetIntent||directFull||reducedArchive ? undefined : !dcfr ? "algorithm" : "unavailable";
  return { blocked, native, legacy, targetIntent, directFull, reducedArchive, independentByteReadback:directFull&&byteAudit } as const;
}

export function cpuStorageSelection(input: {
  ready:boolean; mode:CpuStorageMode; boardSize:number; bits:number;
  features:CpuOptionalFeatures; useLegacy:boolean; preferNative:boolean;
  byteAudit:boolean; qualityAudit:boolean;
}) {
  const {ready,mode,boardSize,bits,features,useLegacy,preferNative,byteAudit,qualityAudit}=input;
  const selected=mode==="policy"?"policy-lossless-1":profile(mode);
  const eligible=mode!=="policy"||boardSize===3;
  const nativeAvailable=features.nativeFreeze===nativeFreezeProtocol && (bits===8||bits===16);
  const target=ready&&eligible&&!useLegacy&&features.storageTargets?.includes(selected)?intent(selected,byteAudit,mode!=="policy"&&qualityAudit):undefined;
  const blocked=!ready?"checking":!eligible?"street":target||(useLegacy&&mode!=="policy")?undefined:"unavailable";
  return {blocked,archiveMode:mode==="policy"?"compact":mode,target,nativeAvailable,nativeExport:ready&&nativeAvailable&&preferNative} as const;
}

// Preflight is proof of the selected path, not merely the worker saying it fits.
export function matchesStoragePlan(expected:StorageTargetIntent|undefined,actual:unknown) {
  if(!expected)return actual===undefined;
  const parsed=storageTargetIntent.safeParse(actual);
  return parsed.success&&parsed.data.profile===expected.profile&&parsed.data.audit===expected.audit&&parsed.data.qualityAudit===expected.qualityAudit;
}

export type CpuStoragePreference = { mode: CpuStorageMode; useLegacy: boolean };
type CpuStoragePreferences = Partial<Record<3 | 4 | 5, CpuStoragePreference>>;
export const cpuStoragePreferenceKey = "asksolver.cpu-storage-preferences.v1";
export function readCpuStoragePreferences(raw: string | null): CpuStoragePreferences {
  try {
    const candidate = JSON.parse(raw ?? "{}");
    if (!candidate || typeof candidate !== "object") return {};
    const result: CpuStoragePreferences = {};
    for (const street of [3,4,5] as const) {
      const p = candidate[street];
      if (p && ["compact","standard","full","policy"].includes(p.mode) &&
          typeof p.useLegacy === "boolean" &&
          (p.mode !== "policy" || (street === 3 && !p.useLegacy)))
        result[street] = {mode:p.mode,useLegacy:p.useLegacy};
    }
    return result;
  } catch { return {}; }
}
// Capability changes cannot silently overwrite the user's explicit choice.
export function preferredCpuStorage(boardSize: number, ready: boolean, features: CpuOptionalFeatures,
    preferences: CpuStoragePreferences): CpuStoragePreference {
  if (boardSize===3||boardSize===4||boardSize===5) {
    const choice = preferences[boardSize];
    if (choice) return choice;
  }
  return {mode:ready && boardSize===3 && features.storageTargets?.includes("policy-lossless-1") ? "policy" : "compact",useLegacy:false};
}

// New Product calculations have one explicit storage intent. The legacy
// selectors are kept only for internal compatibility/research tooling.
export function productCpuStorage(input:{ready:boolean;boardSize:number;bits:number;features:CpuOptionalFeatures;preferNative:boolean;byteAudit:boolean}) {
  const {ready,boardSize,bits,features,preferNative,byteAudit}=input;
  const street=boardSize===3?"flop":boardSize===4?"turn":boardSize===5?"river":undefined;
  const supported=!!street&&policyStartSupported(features.storageTargets,features.policyStartStreets,street);
  const nativeAvailable=features.nativeFreeze===nativeFreezeProtocol&&(bits===8||bits===16);
  return {mode:"policy" as const,archiveMode:"compact" as const,
    blocked:!ready?"checking":!street||street!=="flop"&&!supported?"street":!supported?"unavailable":undefined,
    target:ready&&supported?intent("policy-lossless-1",byteAudit,false):undefined,
    nativeAvailable,nativeExport:ready&&nativeAvailable&&preferNative} as const;
}
export function productGpuStorage(input:{ready:boolean;dcfr:boolean;profiles:readonly StorageProfile[];byteAudit:boolean}) {
  const {ready,dcfr,profiles,byteAudit}=input;
  const supported=dcfr&&profiles.includes("policy-lossless-1");
  return {blocked:!ready?"checking":!dcfr?"algorithm":!supported?"unavailable":undefined,
    targetIntent:ready&&supported?intent("policy-lossless-1",byteAudit,false):undefined,
    directFull:false,reducedArchive:undefined,independentByteReadback:false} as const;
}
