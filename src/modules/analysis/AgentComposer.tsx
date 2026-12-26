import { useLayoutEffect, useId, type RefObject } from "react";
import type { AgentConfig } from "../../../contracts/research-agent";
import type { ReasoningEffort } from "../../../contracts/provider-reasoning";
import { useProductLocale } from "../../i18n/product-locale";
import { ChatReasoning } from "./ChatReasoning";
import { composerKeyAction } from "./agent-composer-keyboard";

type IconName = "cards" | "tools" | "send" | "stop" | "settings";
function ComposerIcon({name}:{name:IconName}) {
  const paths:Record<IconName,React.ReactNode>={
    cards:<><rect x="4" y="4" width="11" height="16" rx="2"/><path d="M15 5.5 19 6.8a2 2 0 0 1 1.3 2.5l-3.2 9.1M9.5 8.5l-2 3.1 2 2.6 2-2.6-2-3.1Z"/></>,
    tools:<path d="M14.3 6.1a5.1 5.1 0 0 0-6.4 6.4l-4 4a2.3 2.3 0 0 0 3.2 3.2l4-4a5.1 5.1 0 0 0 6.4-6.4l-3.2 3.2-2.8-2.8 2.8-3.6Z"/>,
    send:<><path d="M12 18V5M6.5 10.5 12 5l5.5 5.5"/></>,
    stop:<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none"/>,
    settings:<><circle cx="12" cy="12" r="3"/><path d="M12 3v2.2m0 13.6V21M3 12h2.2m13.6 0H21M5.6 5.6l1.6 1.6m9.6 9.6 1.6 1.6m0-12.8-1.6 1.6m-9.6 9.6-1.6 1.6"/></>,
  };
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name]}</svg>;
}

export function AgentComposer({
  input,draft,placeholder,active,material,changeDraft,onCompositionStart,onCompositionEnd,composing,suggestionsAvailable,dismissSuggestions,
  chooseCards,toolsOpen,toggleTools,config,override,chooseReasoning,destination,transportRequired,
  ready,busy,waiting,settings,send,stop,contextDescription,
}:{
  material?:boolean;input:RefObject<HTMLTextAreaElement|null>;draft:string;placeholder:string;active:boolean;changeDraft:(text:string)=>void;
  onCompositionStart:()=>void;onCompositionEnd:()=>void;composing:boolean;suggestionsAvailable:boolean;dismissSuggestions:()=>void;
  chooseCards:()=>void;toolsOpen:boolean;toggleTools:()=>void;
  config:AgentConfig;override?:ReasoningEffort;chooseReasoning:(value?:ReasoningEffort)=>void;
  destination:string;transportRequired:boolean;ready:boolean;busy:boolean;waiting:boolean;
  settings:()=>void;send:()=>void;stop:()=>void;contextDescription:string;
}){
  const {t}=useProductLocale();
  const description=useId();
  // Keep one-line input compact; expand only with actual content and never
  // take more than the bounded CSS viewport budget. Observe width only since
  // wrapping changes scrollHeight even when the draft itself is unchanged.
  useLayoutEffect(()=>{
    const el=input.current;if(!el||!active)return;
    let width=-1;
    const size=()=>{
      if(!el.clientWidth)return;
      el.style.height="auto";
      el.style.height=el.scrollHeight+"px";
    };
    size();
    const observer=new ResizeObserver(()=>{
      if(el.clientWidth!==width){width=el.clientWidth;size();}
    });
    observer.observe(el);
    return ()=>observer.disconnect();
  },[input,active,draft]);
  const mode=!destination||transportRequired?"configure":waiting?"stop":"send";
  const primary=mode==="configure"?t("configModel"):mode==="stop"?t("stop"):t("send");
  return <>
    <textarea aria-label={t("question")} aria-describedby={description} maxLength={2000} rows={1}
      value={draft} ref={input} className="rl-composer-input"
      onChange={e=>changeDraft(e.target.value)} onCompositionStart={onCompositionStart} onCompositionEnd={onCompositionEnd}
      onKeyDown={e=>{
        const action=composerKeyAction(e.key,e.shiftKey,composing||e.nativeEvent.isComposing,suggestionsAvailable);
        if(action==="dismiss"){e.preventDefault();e.stopPropagation();dismissSuggestions();}
        if(action==="send"){e.preventDefault();if(!busy&&ready&&draft.trim())send();}
      }} placeholder={placeholder}/>
    <div className="rl-tutor-row rl-send" data-composer-toolbar>
      <button type="button" className="rl-composer-action" disabled={material} onClick={chooseCards}
        aria-label={t("chooseCards")} title={t("chooseCards")}><ComposerIcon name="cards"/></button>
      <button type="button" className="rl-composer-action" disabled={material} onClick={toggleTools} aria-expanded={toolsOpen}
        aria-label={t("tools")} title={t("tools")}><ComposerIcon name="tools"/></button>
      <ChatReasoning config={config} override={override} change={chooseReasoning} ready={!!destination} busy={busy}/>
      <button type="button" className={"rl-composer-submit"+(mode==="stop"?"":" rl-tutor-primary")}
        data-composer-mode={mode} aria-label={primary} title={primary}
        disabled={mode==="send"&&(busy||!ready||!draft.trim())}
        onClick={e=>{if(mode==="configure")settings();else if(mode==="stop"){if(e.detail<2)stop();}else send();}}>
        <ComposerIcon name={mode==="configure"?"settings":mode}/>
        {mode==="configure"&&<span>{primary}</span>}
      </button>
    </div>
    <span className="rl-composer-context-description" id={description}>{contextDescription}</span>
  </>;
}
