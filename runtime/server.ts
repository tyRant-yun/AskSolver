import { desktopRootTasks, scheduledPractice } from "./desktop-operations.ts";
import { desktopComputeJobs } from "./desktop-compute-jobs.ts";
import { desktopRecents, serveRecents } from "./desktop-recents.ts";
import { recentPath } from "../contracts/desktop-workspace.ts";
import { computeJobPath, computeJobCommand } from "../contracts/compute-jobs.ts";
import { desktopLocale, preferencePath } from "./desktop-locale.ts";
import { noticeCenter, productionNoticeGenesisDigest, productionNoticeRuntimeKeys, projectLocalNotifications, type NoticeOptions } from "./notices.ts";
import { noticePath, releaseVersion, type LocalNotice } from "../contracts/notices.ts";
import productPackage from "../package.json";
import { projectEnv } from "./project-env.ts";
import { profiles } from "./research/profiles.ts";
import { localInstance } from "./research/local-harness.ts";
import { notebooks } from "./research/notebook.ts";
import { researchService } from "./research/service.ts";
import { readOpponentReceipt } from "./research/opponent-evidence.ts";
import { practiceGateway } from "./game/practice-gateway.ts";
import { agentDevTrace, maintainAgentDevTraces } from "./research/dev-trace.ts";
import {compactTrial,type TrialPin} from "./engines/compact-trial.ts";
import {rootActions, type RootAction} from "../contracts/solver/policy-evaluation.ts";
import { policyFailureDetail, rootFailure } from "./engines/policy-hybrid-reader.ts";
import { policyReadDiagnostics } from "./analysis/policy-read-diagnostics.ts";
import { createOfflineRiverRunner } from "./analysis/offline-river-runner.cjs";
import { createConditionalStudyApi } from "./analysis/offline-conditional-study.cjs";
import { createDroppedOfflineTurnApi, createOfflineTurnApi } from "./analysis/offline-turn-source.cjs";
import type { ResidentOption } from "./desktop-resident.ts";
import { installSchema, residentApi } from "./engines/resident-flop.ts";
import { localHttp } from "./local-http.ts";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, linkSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import {
  fixedReferenceTools,
  loadFixedReference,
  readReferenceManifest,
  referenceId,
} from "./analysis/fixed-reference.ts";
import { DiskStore } from "./store.ts";
import { installPackagedStarter } from "./analysis/packaged-starter.ts";
import { AnalysisService } from "./service.ts";
import { independentFlopRoundLimit, type IndependentProductConfig } from "./engines/independent-product-backend.ts";
import { readIndependentProductLaunch } from "./independent-product-launch.ts";
import { defaultLocalHuSource } from "./analysis/hu-preflop-v1.ts";

export function startRuntime(
  options: {
    compact?:TrialPin;
    /** Internal opt-in for an authenticated policy reader; no public flag/default. */
    policyHost?: import("./engines/policy-archive-reader.ts").PolicyHost;
    platform?: import("./desktop-platform.ts").DesktopPlatform;
    desktopUiCulture?: string;
    /** Explicit dependency injection for isolated acceptance; not a launch flag or environment override. */
    noticeOptions?: NoticeOptions;
    port?: number;
    directory?: string;
    workspaceId?: string;
    serve?: boolean;
    deferListen?: boolean;
    frontendDirectory?: string;
    solutionsDirectory?: string;
    studyConfig?: string;
    studyHost?: import("./engines/resident-evaluation.ts").StudyHost;
    conditionalStudyDirectory?: string;
    independentProduct?: IndependentProductConfig;
    parallelProduct?: true;
    // A desktop upgrade must not remount a retired sample from the existing workspace.
    disableFixedReference?: boolean;
    packagedStarter?: string;
    /** Only the fixed sample journal was authored under this workspace. */
    packagedStarterWorkspaceId?: string;
    residentFlop?: Parameters<typeof residentApi>[0];
    residentIssue?: ResidentOption["residentIssue"];
    /** Optional for locked, dedicated reference previews; normal runtimes keep all tools. */
    toolAllowlist?: ReadonlySet<string>;
  } = {},
) {
  const workspaceId =
      options.workspaceId ?? projectEnv("WORKSPACE") ?? "local",
    directory =
      options.directory ??
      projectEnv("DATA") ??
      resolve(".data/riverline-s1", workspaceId);
  if (options.independentProduct && (!options.directory || !options.workspaceId ||
      !workspaceId.startsWith("independent-original-hu-"))) {
    throw Error("Independent CPU requires a dedicated original-product workspace.");
  }
  const service = new AnalysisService(new DiskStore(directory, workspaceId), options.independentProduct),
    token = randomUUID();
  const localePreferences = options.desktopUiCulture !== undefined && options.serve && !options.toolAllowlist
    ? desktopLocale(directory, options.desktopUiCulture) : undefined;
  const library=options.solutionsDirectory ?? projectEnv("SOLVER_LIBRARY_DIR") ?? join(directory,"solutions");
  const studyConfig = options.studyConfig ?? projectEnv("STUDY_CONFIG");
  const studies = service.real.offlineStudies;
  const platform = options.toolAllowlist ? undefined : options.platform;
  const desktopJobs=!options.toolAllowlist&&(options.compact||options.residentFlop)?desktopComputeJobs(directory):undefined;
  const cpu=options.compact?compactTrial(options.compact,directory,desktopJobs,options.policyHost,true,platform):undefined;
  const practice=practiceGateway(studies,cpu,()=>service.handRestricted()||!!service.state.independent);
  if(platform && practice.options.studies)
    practice.options.studies=scheduledPractice(platform,practice.options.studies);
  service.practice=practice.options;
  const recent=platform && cpu ? desktopRecents(platform,cpu.catalog,practice.allowed) : undefined;
  const recordFailure = cpu && !options.toolAllowlist ? policyReadDiagnostics(directory) : undefined;
  // Include the desktop scheduler's own status polls after HTTP acknowledgement.
  const readRoot = async (id: string, action: RootAction) => {
    try {
      const state = await studies.policyEvaluation(id, action);
      recordFailure?.("root", rootFailure(state));
      return state;
    } catch (error) {
      recordFailure?.("root", error);
      throw error;
    }
  };
  const evaluate=platform ? desktopRootTasks(platform,readRoot) : readRoot;
  const vault=profiles(directory);
  if(!options.toolAllowlist)maintainAgentDevTraces(directory);
  const debugAgent = !options.toolAllowlist && !localInstance() && process.env.ASKSOLVER_AGENT_DEV_TRACE === "1" ? agentDevTrace(directory,true) : undefined;
  const research = options.toolAllowlist ? undefined :
    researchService(studies,practice.allowed,cpu,vault.resolve,join(directory,"research-knowledge.sqlite"),debugAgent,platform);
  if (research) practice.options.readExperiment = jobId => research.call("job.get", { jobId }, true);
  if (research) practice.options.verifyModelReceipt = readOpponentReceipt;
  const notices = !options.toolAllowlist && options.serve && (options.desktopUiCulture !== undefined || options.noticeOptions)
    ? noticeCenter(directory, options.noticeOptions ?? {
        version: productPackage.version.split("-")[0],
        channel: releaseVersion.safeParse(productPackage.version).success ? "stable" : "preview",
        platform: process.platform === "darwin" || process.platform === "linux" ? process.platform : "win32",
        keys: productionNoticeRuntimeKeys(),
        genesisDigest: productionNoticeGenesisDigest(),
      }) : undefined;
  async function notificationJobs(): Promise<Omit<LocalNotice,"read">[]> {
    if (service.state.independent) return [];
    const agent=await research?.call("job.list",{},true);
    // Preserve each authoritative job domain; don't combine identities or expose private outputs.
    return projectLocalNotifications(Object.values(service.state.real?.jobs??{}),agent?.ok?agent.data:undefined,desktopJobs?.list());
  }
  const attach = async (key: string | null) => {
    if (!key || !cpu || await studies.hasArchive(key)) return;
    const entry = cpu.find(key);
    if (entry) {
      const open = () => studies.trial(entry, cpu.host);
      if (platform && !cpu.host.readers?.canReuseStrategy?.())
        await platform.run({kind:"policy",priority:"interactive",reserveBytes:64<<20,share:"open:"+key},open);
      else await open();
    }
  };
  if (!options.toolAllowlist && studyConfig) studies.register(studyConfig);
  const studyHost=options.studyHost ?? (options.residentFlop?.evaluationRoot ?
    {python:options.residentFlop.python,evaluationRoot:options.residentFlop.evaluationRoot}:undefined);
  if(!options.toolAllowlist && studyHost)studies.registerStreams(studyHost,join(directory,"resident-flop-v1"));
  if (!options.toolAllowlist) studies.registerCpu(join(directory,"cpu-studies"));
  if(!options.toolAllowlist && existsSync(library)){
    try {
      for(const error of service.real.discoverResidentStudies(library)) console.warn("Local solver bundle was not loaded:",error);
    } catch (error) { console.warn("Local solver library unavailable:",error instanceof Error?error.message:String(error)); }
  }
  const direct =
    cpu &&
    options.residentFlop?.sourceCommit &&
    options.residentFlop.evaluationRoot
      ? {
          catalog: cpu.catalog,
          host: cpu.host,
          acquire: cpu.acquire,
          open: async (digest: string) => {
            const entry = cpu.find(digest);
            if (!entry) throw Error("CUDA_REOPEN_FAILED");
            await studies.trial(entry, cpu.host);
          },
        }
      : undefined;
  const resident =
    options.residentFlop && !options.toolAllowlist
      ? residentApi(
          options.residentFlop,
          directory,
          (dir) => studies.addGpu(dir),
          direct,
          desktopJobs,true,
        )
      : undefined;
  const referenceToken = randomUUID();
  const offlineTurn = (() => {
    if (options.toolAllowlist) return undefined;
    try {
      return createOfflineTurnApi(directory, options.serve && (options.independentProduct || options.parallelProduct) ? resolve("offline-turn-library") : undefined);
    } catch {
      console.warn("Invalid optional offline study catalog; regular research stays enabled.");
      return undefined;
    }
  })();
  const discoveredOfflineTurn = options.toolAllowlist
    ? undefined
    : createDroppedOfflineTurnApi(library);
  const conditionalDirectory=options.conditionalStudyDirectory ?? projectEnv("CONDITIONAL_LIBRARY_DIR") ?? join(library,"gpu-conditional");
  let conditionalStudy: ReturnType<typeof createConditionalStudyApi>;
  const conditional = () => {
    if(options.toolAllowlist || conditionalStudy)return conditionalStudy;
    try { conditionalStudy=createConditionalStudyApi(conditionalDirectory); }
    catch { console.warn("Invalid conditional strategy archive; regular research stays enabled."); }
    return conditionalStudy;
  };
  const pickOfflineSource = (params:URLSearchParams) => {
    if (params.get("board")?.startsWith("study-")) return undefined;
    const profile=params.get("profile");
    return profile===null ? offlineTurn : profile==="solutions"
      ? params.get("board")?.startsWith("conditional-") ? conditional() : discoveredOfflineTurn
      : undefined;
  };
  const offlineRiver = (() => {
    if (!offlineTurn) return undefined;
    try { return createOfflineRiverRunner(directory); }
    catch {
      console.warn("Invalid optional river worker, archived browsing stays enabled.");
      return undefined;
    }
  })();
  const offlineRiverDynamic = (() => {
    if (!discoveredOfflineTurn) return undefined;
    try { return createOfflineRiverRunner(directory,"river-local-request/2"); }
    catch { console.warn("Invalid optional dynamic river worker; archive browsing stays enabled."); return undefined; }
  })();

  let mounted:
    | Promise<
        | {
            service: AnalysisService;
            catalog: { name: string; url: string; quality: number };
          }
        | undefined
      >
    | undefined;
  const mountReference = () =>
    (mounted ??= (async () => {
      if (options.disableFixedReference || options.toolAllowlist) return undefined;
      const folder = join(directory, "references", referenceId);
      let reader: AnalysisService | undefined;
      try {
        if (options.packagedStarter && (options.independentProduct || options.parallelProduct)) {
          installPackagedStarter(options.packagedStarter, directory);
        }
        const manifest = readReferenceManifest(folder);
        if (!manifest) return undefined;
        reader = new AnalysisService(new DiskStore(folder, options.packagedStarterWorkspaceId ?? workspaceId), options.independentProduct);
        const result = await loadFixedReference(reader, manifest);
        const query = new URLSearchParams({
          reference: referenceId,
          study: result.studyId,
        });
        return {
          service: reader,
          catalog: {
            name: result.name,
            url: `/solver/real?${query}`,
            quality: result.totalNashConvPotFraction,
          },
        };
      } catch (error) {
        await reader?.close();
        console.warn(
          "Fixed HU reference unavailable:",
          error instanceof Error ? error.message : error,
        );
        return undefined;
      }
    })());
  const notebook = notebooks(directory);
  const { server, close } = localHttp(async (req, res) => {
    const respond = (code: number, value: unknown) => {
      if(res.destroyed||res.writableEnded)return;
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    };
    const origin = req.headers.origin;
    if (
      !/^127\.0\.0\.1:\d+$|^localhost:\d+$/.test(req.headers.host ?? "") ||
      (origin &&
        origin !== `http://${req.headers.host}` &&
        !/^http:\/\/(127\.0\.0\.1|localhost):(5173|4173)$/.test(origin))
    ) {
      respond(403, {
        ok: false,
        code: "INFORMATION_RESTRICTED",
        message: "不允许此来源",
      });
      return;
    }
    if (!practice.enter(req,res)) return;
    if (req.url === recentPath) {
      if (!recent) {respond(404,{});return;}
      if (req.method!=="POST" || origin!=="http://"+req.headers.host || req.headers["x-riverline-session"]!==token || req.headers.authorization) {respond(403,{});return;}
      await serveRecents(recent,req,res,respond);
      return;
    }
    if (req.url === noticePath) {
      if (!notices) { respond(404, {}); return; }
      if(req.method!=="POST" || origin!==`http://${req.headers.host}` || req.headers["x-riverline-session"]!==token || service.state.independent) {
        respond(403, {}); return;
      }
      try {
        const chunks:Buffer[]=[]; let size=0;
        for await(const chunk of req){size+=chunk.length;if(size>4096){respond(413,{});return;}chunks.push(chunk);}
        const input:unknown=JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const jobs=await notificationJobs();
        if(service.state.independent){respond(403,{});return;}
        respond(200,notices.command(input,jobs));
      }catch{respond(400,{});}
      return;
    }
    if (req.url === preferencePath) {
      if (!localePreferences) { respond(404, {}); return; }
      const result = localePreferences.update(req.method, req.headers);
      respond(result.status, { locale: result.locale });
      return;
    }
    if (
      options.serve &&
      req.method === "GET" &&
      !req.url?.startsWith("/api/")
    ) {
      try {
        const root = resolve(options.frontendDirectory ?? "dist"),
          path = resolve(
            root,
            "." +
              decodeURIComponent(
                new URL(req.url ?? "/", "http://localhost").pathname,
              ),
          );
        if (relative(root, path).startsWith("..")) {
          res.writeHead(403);
          res.end();
          return;
        }
        const target =
          existsSync(path) && statSync(path).isFile()
            ? path
            : extname(path)
              ? undefined
              : resolve(root, "index.html");
        if (!target || !existsSync(target)) {
          res.writeHead(404);
          res.end("请先运行 npm run build");
          return;
        }
        const mime: Record<string, string> = {
          ".html": "text/html; charset=utf-8",
          ".js": "text/javascript; charset=utf-8",
          ".css": "text/css; charset=utf-8",
          ".svg": "image/svg+xml",
          ".png": "image/png",
          ".ico": "image/x-icon",
          ".woff2": "font/woff2",
          ".txt": "text/plain; charset=utf-8",
        };
        res.writeHead(200, {
          "Content-Type": mime[extname(target)] ?? "application/octet-stream",
          "Cache-Control":
            extname(target) === ".html" ? "no-cache" : "public, max-age=86400",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy":
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
        });
        if (localePreferences && target === resolve(root, "index.html")) {
          res.end(localePreferences.embed(readFileSync(target, "utf8")));
        } else if (options.toolAllowlist && target === resolve(root, "index.html")) {
          res.end(
            readFileSync(target, "utf8").replace(
              /<html(?=[\s>])/i,
              '<html data-riverline-reference="true"',
            ),
          );
        } else {
          res.end(readFileSync(target));
        }
        return;
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }
    }
    if (req.url?.split("?", 1)[0] === "/api/analysis/offline-turn/river") {
      if (req.method !== "POST") {
        respond(405, { code:"RIVER_PROVIDER_UNAVAILABLE" });
        return;
      }
      if(req.headers["x-riverline-session"]!==token){
        respond(403,{code:"RIVER_SESSION_REQUIRED"});
        return;
      }
      const q = new URL(req.url ?? "/", "http://localhost").searchParams;
      const source=pickOfflineSource(q);
      const key = q.get("board"), path=q.get("path"), identity=q.get("identity");
      if(!source){respond(404,{code:"RIVER_PROVIDER_UNAVAILABLE"});return;}
      if (!key || !path || !identity || !/^[a-f0-9]{64}$/.test(identity)) {
        respond(400, { code:"RIVER_BOUNDARY_REQUIRED" });
        return;
      }
      const abort = new AbortController();
      const close = () => abort.abort();
      res.once("close",close);
      try {
        const schema=source.riverProtocol(key,path,identity);
        const runner=schema==="river-local-request/2" && source===discoveredOfflineTurn
          ? offlineRiverDynamic : schema==="river-local-request/1" && source===offlineTurn ? offlineRiver : undefined;
        if(!runner){respond(404,{code:"RIVER_PROVIDER_UNAVAILABLE"});return;}
        const frame = source.riverRequest(key,path,identity,randomUUID());
        const result = await runner(frame,abort.signal);
        if(!abort.signal.aborted){
          res.setHeader("X-Riverline-Frame-SHA256",frame.riverFrameSha256);
          respond(200,result);
        }
      } catch(error) {
        const code = (error as {code?:string}).code;
        if(!abort.signal.aborted)respond(code === "RIVER_BUSY" ? 429 : 422, { code:code ?? "RIVER_PROVIDER_FAILED" });
      } finally {
        res.removeListener("close",close);
      }
      return;
    }
    if (req.url?.split("?", 1)[0] === "/api/analysis/offline-turn/equity") {
      const q = new URL(req.url ?? "/", "http://localhost").searchParams;
      const source = !options.toolAllowlist && q.get("profile")==="solutions" && q.get("board")?.startsWith("study-")
        ? studies : pickOfflineSource(q);
      if (req.method !== "GET" || !source) {
        respond(404, { code:"EQUITY_NOT_AVAILABLE" });
        return;
      }
      const key = q.get("board"), seat = q.get("player");
      if (!key || (seat !== "0" && seat !== "1")) {
        respond(400, { code:"INVALID_EQUITY_POSITION" });
        return;
      }
      const abort = new AbortController();
      const close = () => abort.abort();
      res.once("close", close);
      try {
        if(source===studies)await attach(key);
        if (abort.signal.aborted) return;
        const result = await source.equity(key, q.get("path"), seat === "0" ? 0 : 1, abort.signal);
        if (!abort.signal.aborted) respond(200, result);
      } catch(error) {
        const code = (error as { code?: string }).code;
        if (!abort.signal.aborted) {
          respond(code === "EQUITY_BUSY" ? 429 : 422, { code: code ?? "EQUITY_FAILED" });
        }
      } finally {
        res.removeListener("close", close);
      }
      return;
    }
    if(req.url==="/api/analysis/policy-evaluation"){
      if(req.method!=="POST"||options.toolAllowlist||service.state.independent||req.headers["x-riverline-session"]!==token){
        respond(403,{code:"INFORMATION_RESTRICTED"});return;
      }
      try{
        const chunks:Buffer[]=[];let size=0;
        for await(const chunk of req){size+=chunk.length;if(size>4096){respond(413,{code:"INVALID_REQUEST"});return;}chunks.push(chunk);}
        const request=z.object({action:rootActions,studyId:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        await attach("study-"+request.studyId);
        if(service.state.independent){respond(403,{code:"INFORMATION_RESTRICTED"});return;}
        const state=await evaluate(request.studyId,request.action);
        if (!practice.allowed()) {respond(403,{code:"INFORMATION_RESTRICTED"});return;}
        if (!res.destroyed) respond(200,state);
      } catch (e) {
        recordFailure?.("root", e);
        respond(422,{code:(e as {code?:string}).code??"POLICY_VALUE_UNAVAILABLE"});
      }
      return;
    }
    if (req.url?.split("?", 1)[0] === "/api/analysis/offline-turn") {
      const q = new URL(req.url ?? "/", "http://localhost").searchParams;
      const source = pickOfflineSource(q);
      const archived = q.get("profile")==="solutions" && q.get("board")?.startsWith("study-");
      if (req.method !== "GET" || options.toolAllowlist || (!source && !archived && (q.has("board") || q.get("profile")!=="solutions"))) {
        respond(404, { message: "此工作区没有挂载本机离线解库。" });
        return;
      }
      try {
        const key = q.get("board"), seat = q.get("player");
        if (seat !== null && seat !== "0" && seat !== "1") {
          respond(400,{code:"INVALID_PLAYER",message:"请选择 OOP 或 IP。"});
          return;
        }
        if (!key) {
          const catalog = source?.catalog() ?? {scope:"turn-only",title:"Local offline library",entries:[]};
          if (q.get("profile") !== "solutions") { respond(200,catalog); return; }
          const extra = conditional()?.catalog().entries ?? [];
          const registered = await studies.catalog();
          if (!extra.length && !registered.entries.length && !registered.skipped) {
            respond(200,catalog);
            return;
          }
          respond(200, {...catalog,entries:[...catalog.entries,...extra,...registered.entries],
            skipped:(catalog.skipped ?? 0)+registered.skipped});
        } else if (archived) {
          const opened=recent?.begin(key,q);
          await attach(key);
          if (res.destroyed) return;
          if (q.has("report")) {
            const kind = q.get("report");
            const abort = kind === "range-contributions" || kind === "ev-breakdown" || kind==="chance" || kind==="contributions"
              ? new AbortController()
              : undefined;
            if (abort) res.once("close", () => abort.abort());
            const read = (signal?:AbortSignal)=>studies.report(key, q.get("path"), kind,
              seat === null ? null : seat === "0" ? 0 : 1, q.get("combo"), signal);
            const report = platform ? await platform.run({
              kind:kind==="ev-breakdown"?"values":"policy",priority:"interactive",
              signal:abort?.signal,interruptible:!!abort,
              share:JSON.stringify(["report",kind,key,q.get("path"),seat,q.get("combo")]),
            },read) : await read(abort?.signal);
            if(!practice.allowed())throw Object.assign(Error("Restricted"),{code:"INFORMATION_RESTRICTED"});
            if (!res.destroyed) respond(200, report);
            return;
          }
          const selectedSeat=seat===null?null:seat==="0"?0:1;
          const projectQuality=(view:Awaited<ReturnType<typeof studies.view>>)=>{
            const quality=cpu?.catalog.workbenchQuality(view.identity,view.study.gameId,view.study.rootPotBb,view.study.provenance);
            return {...view,quality:quality??{state:"unknown"}};
          };
          if(q.get("values")==="1"&&q.get("equity")==="1"){respond(400,{code:"INVALID_PATH"});return;}
          if(q.get("values")==="1"||q.get("equity")==="1"){
            const abort=new AbortController();
            const stop=()=>abort.abort();
            res.once("close",stop);
            try{
              const equity = q.get("equity")==="1";
              const read = (signal:AbortSignal)=>studies.view(key,q.get("path"),selectedSeat,q.get("combo"),signal,equity);
              const result = platform ? await platform.run({
                kind:equity?"equity":"values", priority:"interactive", signal:abort.signal,
                interruptible:true, share:JSON.stringify([key,q.get("path"),selectedSeat,q.get("combo")]),
              },read) : await read(abort.signal);
              if(service.state.independent)throw Object.assign(Error("Restricted"),{code:"INFORMATION_RESTRICTED"});
              if(!res.destroyed)respond(200,projectQuality(result));
            }finally{res.removeListener("close",stop);}
          }else{
            const read=()=>studies.view(key,q.get("path"),selectedSeat,q.get("combo"));
            if (!platform) {respond(200,projectQuality(await read()));return;}
            const abort=new AbortController();
            const stop=()=>abort.abort();
            res.once("close",stop);
            try{
              const result=await platform.run({
                kind:"policy",priority:"interactive",signal:abort.signal,
                share:JSON.stringify([key,q.get("path"),selectedSeat,q.get("combo")]),
              },read);
              if(!practice.allowed())throw Object.assign(Error("Restricted"),{code:"INFORMATION_RESTRICTED"});
              if(!res.destroyed){
                const view=projectQuality(result);
                if(opened && view.key===key && view.identity)res.once("finish",()=>{if(res.statusCode===200)opened(view.identity);});
                respond(200,view);
              }
            }finally{res.removeListener("close",stop);}
          }
        } else {
          if (!source) {respond(404,{code:"UNKNOWN_BOARD"});return;}
          const view = source.view(key,q.get("path"),seat===null?null:seat==="0"?0:1);
          const selected=q.get("path");
          const schema=view.kind==="river" && selected
            ? source.riverProtocol(key,selected,view.identity) : null;
          const canResolveRiver=(schema==="river-local-request/1" && source===offlineTurn && !!offlineRiver) ||
            (schema==="river-local-request/2" && source===discoveredOfflineTurn && !!offlineRiverDynamic);
          const riverBatch = source===discoveredOfflineTurn && offlineRiverDynamic &&
            view.kind==="chance" && view.publicBoard.length===4
            ? source.riverBatchPlan(key,view.path.join("."),view.identity) : null;
          respond(200, { ...view, canResolveRiver, ...(canResolveRiver?{riverProtocol:schema}:{}),
            ...(riverBatch?{riverBatch}:{}) });
        }
      } catch (error) {
        if (res.destroyed) return;
        const code=error instanceof Error&&error.name==="AbortError"?"POLICY_VALUE_CANCELLED":(error as {code?:string}).code;
        if (archived && !q.has("report")) {
          if (q.get("equity") === "1") recordFailure?.("equity", error);
          else if (q.get("values") === "1") recordFailure?.("values", error);
        }
        respond(code==="INVALID_PATH"||code==="UNKNOWN_BOARD"||code==="ZERO_REACH"?400:422,{
          code: code??"OFFLINE_ARCHIVE_INVALID",
          ...policyFailureDetail(error),
          message: code==="ZERO_REACH"?"这条分支没有可达的范围。":"本机档案校验或行动线读取失败。",
        });
      }
      return;
    }
    if (req.url === "/api/analysis/reference-catalog" && req.method === "GET") {
      respond(200, { reference: (await mountReference())?.catalog ?? null });
      return;
    }
    const isReference =
      req.url === "/api/analysis/reference/session" ||
      req.url === "/api/analysis/reference/call";
    const fixed = isReference ? await mountReference() : undefined;
    if (isReference && !fixed) {
      respond(404, {
        ok: false,
        code: "NOT_FOUND",
        message: "本机未安装可用的 HU 固定参考。",
      });
      return;
    }
    const activeService = fixed?.service ?? service;
    const activeToken = fixed ? referenceToken : token;
    const tools = fixed ? fixedReferenceTools : options.toolAllowlist;
    if (
      (req.url === "/api/analysis/session" ||
        req.url === "/api/analysis/reference/session") &&
      req.method === "GET"
    ) {
      respond(200, {
        workspaceId: activeService.state.workspaceId,
        token: activeToken,
        ...(resident && !isReference ? {
          residentFlop: true,
          ...(direct&&options.residentFlop?.storageTargets?{residentStorageTargets:options.residentFlop.storageTargets.profiles.filter(p=>p==="policy-lossless-1"&&!!(direct.host.policyHost&&options.residentFlop?.storageTargets?.gpuPolicy))}:{}),
          ...(options.residentFlop?.riverBinary16 ? {residentRiverBinary16:true}: {}),
          ...(options.residentFlop?.sourceCommit ? {residentDcfr:true}: {}),
        }:{}),
        ...(desktopJobs && !isReference && !service.state.independent ? {desktopComputeJobs:true}:{}),
        ...(debugAgent && !isReference && !service.state.independent ? {agentDevTrace:true}:{}),
        ...(options.residentIssue && !isReference && !tools ? {residentIssue:options.residentIssue}:{}),
        revision: activeService.state.revision,
        defaultHuPreflopSource: defaultLocalHuSource(),
        ...(options.independentProduct ? { independentFlopRoundLimit } : {}),
      });
      return;
    }
    if (req.url === "/api/analysis/health") {
      respond(200, { workspaceId, ready: true });
      return;
    }
    const isResearch=req.url==="/api/research";
    const grant=isResearch && research ? research.access.authorize(req.headers.authorization) : "off";
    const ui=req.headers["x-riverline-session"]===activeToken;
    if (!ui && grant==="off") {
      respond(403, {
        ok: false,
        code: "INFORMATION_RESTRICTED",
        message: "本地会话已失效，请重新连接",
      });
      return;
    }
    if (req.method !== "POST") {
      respond(405, {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "需要 POST",
      });
      return;
    }
    try {
      if(cpu&&!tools&&!isReference&&req.url?.startsWith("/api/compact")){
        try {respond(200,await cpu.request(req))}
        catch(e){respond(400,{message:e instanceof z.ZodError?"请检查研究名称、计算参数和文件摘要":e instanceof Error?e.message:"CPU 试用出错"})}
        return;
      }
      const strategyImport = req.url === "/api/analysis/strategy-import";
      const maxBodyBytes = ui && req.url==="/api/research/notebook" ? 13*1024*1024 : strategyImport ? 8 * 1024 * 1024 : 1024 * 1024;
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > maxBodyBytes) {
          respond(413, {
            ok: false,
            code: "RESOURCE_LIMIT",
            message: strategyImport ? "策略包请求超过8MiB" : "请求超过1MiB",
          });
          return;
        }
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString()) as {
        tool?: string;
        input?: unknown;
        uri?: string;
      };
      if(req.url===computeJobPath && ui && !tools && !isReference && desktopJobs && !service.state.independent) {
        const command=computeJobCommand.safeParse(body);
        if(!command.success){respond(400,{code:"INVALID_INPUT"});return;}
        if(command.data.op==="cancel"){
          const id=command.data.id, row=desktopJobs.get(id);
          if(row?.status==="running" && row.canCancel && !row.cancelRequested) {
            if(row.engine==="cpu") {
              if(cpu?.cancelDesktop(id)) desktopJobs.progress(id,{cancelRequested:true,canCancel:false});
            } else if(resident) {
              const result=await resident({op:"cancel-training",jobId:id});
              if(result && "status" in result && result.status==="requested") desktopJobs.progress(id,{cancelRequested:true,canCancel:false});
            }
          }
        }
        respond(200,{jobs:desktopJobs.list()});
        return;
      }
      if(isResearch || req.url==="/api/research/profiles" || req.url==="/api/research/notebook" || req.url==="/api/research/agent" || req.url==="/api/research/context" || req.url==="/api/research/tutor" || req.url==="/api/research/access" || req.url==="/api/research/presentation"){
        if(!research||service.state.independent||!body||typeof body!=="object"){
          respond(403,{ok:false,code:"INFORMATION_RESTRICTED",message:"当前研究入口未开放"});
          return;
        }
        if(isResearch){
          if (!ui && research.access.authorize(req.headers.authorization) !== grant) {
            respond(403,{ok:false,code:"INFORMATION_RESTRICTED",message:"授权已更改"});
            return;
          }
          // Preview has no journal owner. A submitted experiment
          // remains owned by the research service when this response closes.
          const preview=body.tool==="constraint.preview"?new AbortController():undefined;
          const stop=()=>preview?.abort();
          if(preview){
            res.once("close",stop);
            if(res.destroyed)stop();
          }
          try{
            const call:(tool:string,input:unknown,compute:boolean,local?:undefined,signal?:AbortSignal)=>
              Promise<import("../contracts/research.ts").ResearchReply>=research.call;
            const reply=await call(body.tool??"",body.input,ui||grant==="compute",undefined,preview?.signal);
            if(!preview?.signal.aborted)respond(200,reply);
          }finally{
            if(preview)res.off("close",stop);
          }
        }else{
          if(!ui||origin!=="http://"+req.headers.host){
            respond(403,{ok:false,code:"INFORMATION_RESTRICTED"});return;
          }
          if(req.url==="/api/research/profiles"){
            try {respond(200,{ok:true,data:await vault.control(body)});}
            catch(error){respond(200,{ok:false,message:error instanceof Error && /^[一-龥]/.test(error.message) && !/[\r\n\\/]/.test(error.message) ? error.message.slice(0,160) : "无法访问模型配置，请检查本机权限。"});}
            return;
          }
          if(req.url==="/api/research/notebook"){
            respond(200,notebook(body));
            return;
          }
          if(req.url==="/api/research/agent"){
            await research.agent.serve(body,res,(input)=>service.executeAsync("game_practice_teaching",{workspaceId:service.state.workspaceId,...input}),platform);
            return;
          }
          if(req.url==="/api/research/context"){
            respond(200,research.context.desktop(body,research.access.enabled()));
            return;
          }
          if(req.url==="/api/research/tutor"){
            const controller=new AbortController();
            res.once("close",()=>controller.abort());
            const run=(signal:AbortSignal)=>research.tutor(body,signal);
            const result=platform ? await platform.run<Awaited<ReturnType<typeof run>>>({
              kind:"research",priority:"normal",signal:controller.signal,interruptible:true,
              outcome:reply=>({status:reply.ok?"succeeded":"failed"}),
            },async signal=>{const reply=await run(signal);signal.throwIfAborted();return reply;}) : await run(controller.signal);
            if(!res.destroyed)respond(200,result);
            return;
          }
          if(req.url==="/api/research/presentation"){
            respond(200,research.viewer.desktop(body,research.access.enabled()));
            return;
          }
          const scope=(body as {scope?:unknown}).scope;
          const access=research.access.set(scope,req.socket.localPort);
          if(scope!==undefined) {research.viewer.reset(); research.context.reset();}
          respond(200,access);
        }
        return;
      }
      if (req.url === "/api/analysis/cpu-study" && !tools && !isReference) {
        // Legacy CPU study conversion wrote valued S1/S2. New durable work
        // must pass the authenticated strategy-only producer, not this route.
        respond(422,{code:"CPU_POLICY_STORAGE_REQUIRED",message:"旧值档写入已退役，只支持新完整策略存档。原文件不会删除。"});
        return;
      }

      if (req.url === "/api/analysis/resident-flop") {
        if (!resident) { respond(404,{code:"CUDA_INSTALL_REQUIRED"});return; }
        const stream = req.headers.accept === "application/x-ndjson" && "op" in body &&
          (body.op === "solve" || body.op === "evaluate" || body.op === "archive" || body.op === "study");
        const study = stream && body.op === "study" ? new AbortController() : undefined;
        if (study) res.once("close", () => study.abort());
        const preflight="op" in body && body.op==="plan"?new AbortController():undefined;
        if(preflight)res.once("close",()=>preflight.abort());
        const emit = (event:unknown) => {
          if (res.destroyed || res.writableEnded) return;
          if (!res.headersSent) res.writeHead(200, {
            "Content-Type":"application/x-ndjson", "Cache-Control":"no-store",
          });
          res.write(JSON.stringify(event)+"\n");
        };
        try {
          const run=(signal?:AbortSignal)=>resident(
            body,
            stream && !study ? progress => emit({progress}) : undefined,
            study && { ready: node => emit({node}), signal: study.signal },
            signal??preflight?.signal,
          );
          const compute = "op" in body && (body.op==="plan"||body.op==="solve"||body.op==="native-recover");
          const result=platform&&compute ? await platform.run({
            kind:"gpu",priority:"normal",signal:preflight?.signal,interruptible:!!preflight,
            outcome:value=>({status:value&&typeof value==="object"&&"status" in value&&value.status==="source-retained"?"failed":"succeeded"}),
          },run) : await run();
          if(preflight?.signal.aborted)return;
          if(stream) {
            emit({result});
            res.end();
          } else respond(200,result);
        }
        catch(error) {
          if(preflight?.signal.aborted)return;
          const code = error instanceof Error && /^CUDA_[A-Z_]+$/.test(error.message)
            ? error.message : "CUDA_INVALID_REQUEST";
          if (res.headersSent) {
            emit({code});
            res.end();
          } else respond(code === "CUDA_BUSY" ? 429 : 422,{code});
        }
        return;
      }
      if (strategyImport && body.tool !== "game_strategy_import") {
        respond(400, {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "此入口只接受策略包导入",
        });
        return;
      }
      if (req.url === "/api/analysis/resources") {
        respond(200, { resources: service.resources() });
        return;
      }
      if (req.url === "/api/analysis/resource") {
        respond(200, service.readResource(body.uri ?? ""));
        return;
      }
      if (tools && !tools.has(body.tool ?? "")) {
        respond(200, {
          ok: false,
          code: "INFORMATION_RESTRICTED",
          message: "固定参考库仅供浏览；请在主工作台另建研究以修改或计算。",
        });
        return;
      }
      respond(
        200,
        await activeService.executeAsync(body.tool ?? "", body.input),
      );
    } catch (error) {
      respond(400, {
        ok: false,
        code: "VALIDATION_ERROR",
        message: error instanceof Error ? error.message : "输入无效",
      });
    }
  }, async () => {
    notices?.close();
    await Promise.all([
      resident?.close(),
      cpu?.close(),
      research?.close().then(() => service.close()) ?? service.close(),
      mounted?.then((value) => value?.service.close()),
    ]);
  });
  if (!options.deferListen)
    server.listen(
      options.port ?? Number(projectEnv("PORT") ?? 5174),
      "127.0.0.1",
    );
  return { server, service, research, close };
}
function requestedDesktopReadyFile(args: string[]) {
  const indices=args.flatMap((v,i)=>v.startsWith("--desktop-ready-file")?[i]:[]);
  if(!indices.length) return undefined;
  const i=indices[0],path=args[i+1];
  if(indices.length!==1 || args[i]!=="--desktop-ready-file" || !args.includes("--independent-product-config") ||
      !path || !isAbsolute(path) || basename(path)!=="port.txt")
    throw Error("Invalid independent desktop ready file");
  const parent=dirname(path);
  const actual=realpathSync(parent), expected=resolve(parent);
  if((process.platform==="win32"?actual.toLowerCase()!==expected.toLowerCase():actual!==expected) || existsSync(path))
    throw Error("Unsafe or already used desktop ready file");
  return path;
}
function commitDesktopReady(path:string,port:number) {
  const tmp=path+"."+randomUUID()+".pending";
  writeFileSync(tmp,String(port),{flag:"wx",encoding:"ascii",mode:0o600});
  try {linkSync(tmp,path);} finally {unlinkSync(tmp);}
}

export async function runProductCli(args:string[], requireIndependent=false, packagedStarter?:string, desktopGpu:ResidentOption={}, cpuPreview=false, compact?:TrialPin) {
  const readyFile=requestedDesktopReadyFile(args);
  if(args.some(arg=>arg.startsWith("--independent-review"))) throw Error("QA launch is not a product route.");
  if(cpuPreview && (requireIndependent || readyFile))throw Error("CPU preview is browser-only.");
  const selection=await readIndependentProductLaunch(args,cpuPreview);
  if(cpuPreview && !selection)throw Error("A pinned candidate is required.");
  if(requireIndependent && !selection) throw Error("The desktop payload requires a pinned independent product launcher.");
  // Local browser preview only. The signed desktop launcher must own a separate install pin.
  const flags=args.flatMap((arg,i)=>arg.startsWith("--resident-flop")?[i]:[]);
  let residentFlop=desktopGpu.residentFlop;
  if(flags.length) {
    const i=flags[0], config=args[i+1];
    if(requireIndependent || flags.length!==1 || args[i]!=="--resident-flop-config" ||
        !config || !isAbsolute(config) || statSync(config).size>8192) throw Error("Invalid local resident configuration.");
    residentFlop=installSchema.parse(JSON.parse(readFileSync(config,"utf8")));
  }
  let studyHost = desktopGpu.studyHost;
  const studyConfig = !requireIndependent && process.env.RIVERLINE_STUDY_RUNTIME;
  if (studyConfig) {
    if (!isAbsolute(studyConfig) || statSync(studyConfig).size > 8192)
      throw Error("Invalid local Study runtime configuration.");
    const absolute = z.string().refine(isAbsolute);
    studyHost = z.object({python:absolute,evaluationRoot:absolute}).strict()
      .parse(JSON.parse(readFileSync(studyConfig,"utf8")));
  }
  const runtime = startRuntime({ ...selection, compact, residentFlop, studyHost, residentIssue:desktopGpu.residentIssue, ...(requireIndependent && packagedStarter ? {packagedStarter} : {}), ...(readyFile||cpuPreview?{port:0}:{}), ...(readyFile && selection ? {desktopUiCulture: process.env.ASKSOLVER_DESKTOP_UI_CULTURE ?? Intl.DateTimeFormat().resolvedOptions().locale} : {}), serve: !!selection || args.includes("--serve") });
  runtime.server.on("listening", () => {
    const address = runtime.server.address();
    if (!address || typeof address==="string") return;
    try {
      if(cpuPreview) console.log("CPU 候选验收", selection?.workspaceId, "http://127.0.0.1:"+address.port+"/solver/real");
      if(readyFile) commitDesktopReady(readyFile,address.port);
      process.send?.({ ready: true, port: address.port });
    }catch(error){
      console.error(error instanceof Error?error.message:"Desktop startup handoff failed");
      void runtime.close().then(()=>process.exit(1));
    }
  });
  console.log("AskSolver 本地分析运行时已启动");
  let closing=false;
  const shutdown=()=>{
    if(closing) return;
    closing=true;
    if(readyFile) process.stdin.pause();
    void runtime.close().then(()=>process.exit(0));
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, shutdown);
  if(readyFile&&!process.send){
    // The verified native parent owns this inherited anonymous pipe.
    // EOF also releases the workspace if its parent exits unexpectedly.
    let command="";
    process.stdin.setEncoding("utf8").on("data",(chunk:string)=>{
      command=(command+chunk).slice(-24);
      if(command==="close\n" || command==="close\r\n") shutdown();
    });
    process.stdin.once("end",shutdown);
    process.stdin.resume();
  }
}

const localEntry = fileURLToPath(import.meta.url);
// The desktop bundle imports this module as server.mjs and owns startup itself.
if (extname(localEntry) === ".ts" && process.argv[1] && resolve(process.argv[1]) === localEntry) {
  void runProductCli(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : "AskSolver runtime failed to start");
    process.exitCode = 1;
  });
}
