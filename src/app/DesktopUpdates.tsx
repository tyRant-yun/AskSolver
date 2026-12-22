import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

type Host = {
  postMessage(message: string): void;
  addEventListener(name: "message", fn: (event: MessageEvent) => void): void;
  removeEventListener(name: "message", fn: (event: MessageEvent) => void): void;
};
const desktop = window as unknown as { riverlineUpdates?: boolean; chrome?: {webview?: Host} };
const host = desktop.riverlineUpdates ? desktop.chrome?.webview : undefined;

export function UpdateActions() {
  if (!host) return null;
  return (
    <>
      <button onClick={() => host.postMessage("check")}>检查更新</button>
      <button onClick={() => host.postMessage("offline")}>自动检查设置</button>
      <button onClick={() => host.postMessage("revert")}>回退版本</button>
    </>
  );
}

export function DesktopUpdates() {
  const [message, set] = useState("");
  useEffect(() => {
    if (!host) return;
    const receive = (event: MessageEvent) => {
      if (typeof event.data === "string" && event.data.startsWith("update:"))
        set(event.data.slice(7));
    };
    host.addEventListener("message",receive);
    // A successful document navigation alone doesn't guarantee that the editor mounted.
    const report = () => {
      if (!document.querySelector(".study-editor.input-design [role=tabpanel]")) return;
      observer.disconnect();
      host.postMessage("riverline-ready");
    };
    const observer = new MutationObserver(report);
    observer.observe(document.body,{subtree:true,childList:true});
    report();
    return () => {
      observer.disconnect();
      host.removeEventListener("message",receive);
    };
  }, []);
  if (!message || !host) return null;
  const offer = message.startsWith("offer:");
  return createPortal(
    <aside role="status" aria-live="polite" style={{
      position:"fixed",bottom:22,left:"50%",transform:"translateX(-50%)",
      background:"#192c45",color:"white",borderRadius:10,padding:"12px 16px",
      display:"flex",alignItems:"center",gap:16,maxWidth:"92vw",fontSize:14,
      zIndex:10000,boxShadow:"0 6px 20px #14213840"
    }}>
      <span>{offer ? "Riverline "+message.slice(6)+" 可更新" : message}</span>
      {offer && <button style={{color:"#192c45",background:"white",padding:"6px 12px",borderRadius:6}}
        onClick={() => host.postMessage("download")}>下载更新</button>}
      <button style={{color:"white",background:"transparent",border:"none"}}
        onClick={() => set("")}>{offer ? "稍后" : "关闭"}</button>
    </aside>, document.body,
  );
}
