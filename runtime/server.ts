import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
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
    port?: number;
    directory?: string;
    workspaceId?: string;
    serve?: boolean;
    deferListen?: boolean;
    frontendDirectory?: string;
    independentProduct?: IndependentProductConfig;
    packagedStarter?: string;
    /** Optional for locked, dedicated reference previews; normal runtimes keep all tools. */
    toolAllowlist?: ReadonlySet<string>;
  } = {},
) {
  const workspaceId =
      options.workspaceId ?? process.env.RIVERLINE_WORKSPACE ?? "local",
    directory =
      options.directory ??
      process.env.RIVERLINE_DATA ??
      resolve(".data/riverline-s1", workspaceId);
  if (options.independentProduct && (!options.directory || !options.workspaceId ||
      !workspaceId.startsWith("independent-original-hu-"))) {
    throw Error("Independent CPU requires a dedicated original-product workspace.");
  }
  const service = new AnalysisService(new DiskStore(directory, workspaceId), options.independentProduct),
    token = randomUUID();
  const library=process.env.RIVERLINE_SOLVER_LIBRARY_DIR ?? join(directory,"solutions");
  if(!options.toolAllowlist && existsSync(library)){
    try {
      for(const error of service.real.discoverResidentStudies(library)) console.warn("Local solver bundle was not loaded:",error);
    } catch (error) { console.warn("Local solver library unavailable:",error instanceof Error?error.message:String(error)); }
  }
  const referenceToken = randomUUID();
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
      if (options.toolAllowlist) return undefined;
      const folder = join(directory, "references", referenceId);
      let reader: AnalysisService | undefined;
      try {
        if (options.packagedStarter && options.independentProduct) {
          installPackagedStarter(options.packagedStarter, directory);
        }
        const manifest = readReferenceManifest(folder);
        if (!manifest) return undefined;
        reader = new AnalysisService(new DiskStore(folder, workspaceId), options.independentProduct);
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
  const server = createServer(async (req, res) => {
    const respond = (code: number, value: unknown) => {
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
        if (options.toolAllowlist && target === resolve(root, "index.html")) {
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
        workspaceId,
        token: activeToken,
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
    if (req.headers["x-riverline-session"] !== activeToken) {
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
      const strategyImport = req.url === "/api/analysis/strategy-import";
      const maxBodyBytes = strategyImport ? 8 * 1024 * 1024 : 1024 * 1024;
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
  });
  if (!options.deferListen)
    server.listen(
      options.port ?? Number(process.env.RIVERLINE_PORT ?? 5174),
      "127.0.0.1",
    );
  return {
    server,
    service,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() =>
          resolve(
            Promise.all([
              service.close(),
              mounted?.then((value) => value?.service.close()),
            ]).then(() => undefined),
          ),
        );
      }),
  };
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

export async function runProductCli(args:string[], requireIndependent=false, packagedStarter?:string) {
  const readyFile=requestedDesktopReadyFile(args);
  if(args.some(arg=>arg.startsWith("--independent-review"))) throw Error("QA launch is not a product route.");
  const selection=await readIndependentProductLaunch(args);
  if(requireIndependent && !selection) throw Error("The desktop payload requires a pinned independent product launcher.");
  const runtime = startRuntime({ ...selection, ...(requireIndependent && packagedStarter ? {packagedStarter} : {}), ...(readyFile?{port:0}:{}), serve: !!selection || args.includes("--serve") });
  runtime.server.on("listening", () => {
    const address = runtime.server.address();
    if (!address || typeof address==="string") return;
    try {
      if(readyFile) commitDesktopReady(readyFile,address.port);
      process.send?.({ ready: true, port: address.port });
    }catch(error){
      console.error(error instanceof Error?error.message:"Desktop startup handoff failed");
      void runtime.close().then(()=>process.exit(1));
    }
  });
  console.log("Riverline 本地分析运行时已启动");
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
    console.error(error instanceof Error ? error.message : "Riverline runtime failed to start");
    process.exitCode = 1;
  });
}
