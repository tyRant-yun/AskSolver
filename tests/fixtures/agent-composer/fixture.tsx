import { useState,useRef } from "react";
import { createRoot } from "react-dom/client";
import { AgentComposer } from "../../../src/modules/analysis/AgentComposer";
import { setProductLocale } from "../../../src/i18n/product-locale";
import type { AgentConfig } from "../../../contracts/research-agent";
import type { ReasoningEffort } from "../../../contracts/provider-reasoning";
import "../../../src/modules/analysis/research-bubble.css";
import "../../../src/styles/global.css";
import "../../../src/styles/product-workspace.css";
import "../../../src/styles/coral-theme.css";

function App(){
 const [width,setWidth]=useState(440),[draft,setDraft]=useState(""),[composing,setComposing]=useState(false);
 const [waiting,setWaiting]=useState(false),[configured,setConfigured]=useState(true);
 const [tools,setTools]=useState(false),[cards,setCards]=useState(false),[suggestions,setSuggestions]=useState(true);
 const [sent,setSent]=useState(0),[stopped,setStopped]=useState(0),[settings,setSettings]=useState(0);
 const [effort,setEffort]=useState<ReasoningEffort>();
 const input=useRef<HTMLTextAreaElement>(null);
 const cfg:AgentConfig={provider:"deepseek",model:"deepseek-v4-pro",key:"fixture-only",reasoning:"low"};
 function send(){setSent(n=>n+1);setWaiting(true);setDraft("");}
 return <main className="rl-study-reader riverline-study riverline-hu-product" data-hu-visual="day"
    style={{"--study-text":"#242826","--study-panel":"#fffdf9","--study-raised":"#f4f3ee","--study-muted":"#656a66","--hu-focus":"#bd4628","--hu-primary-bg":"#bd4628","--hu-primary-fg":"white"} as React.CSSProperties}>
   <button data-fixture-locale="en" onClick={()=>void setProductLocale("en")}>EN</button>
   <button data-fixture-locale="zh-CN" onClick={()=>void setProductLocale("zh-CN")}>中文</button>
   <button data-fixture-width="440" onClick={()=>setWidth(440)}>440</button>
   <button data-fixture-width="330" onClick={()=>setWidth(330)}>330</button>
   <button data-fixture-configured onClick={()=>setConfigured(v=>!v)}>toggle model</button>
   <output data-fixture-sent={sent} data-fixture-stopped={stopped} data-fixture-settings={settings}
     data-fixture-cards={cards} data-fixture-tools={tools} data-fixture-suggestions={suggestions} data-fixture-effort={effort??"inherit"}/>
   <div id="rl-research-assistant" className="rl-tutor" data-open="true" style={{left:20,top:72,"--panel-width":width+"px","--panel-height":"630px"} as React.CSSProperties}>
    <div className="rl-tutor-panel">
     <header className="rl-tutor-bar"><strong>AskSolver</strong></header>
     <div className="rl-tutor-thread">
      <div className="rl-tutor-scroll" data-fixture-response>{Array.from({length:20},(_,i)=><p key={i}>Example response line {i+1}</p>)}</div>
      <div className="rl-tutor-compose">
       <AgentComposer input={input} draft={draft} placeholder="Question" active changeDraft={setDraft}
         composing={composing} suggestionsAvailable={suggestions} dismissSuggestions={()=>setSuggestions(false)}
         onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}
         chooseCards={()=>setCards(v=>!v)} toolsOpen={tools} toggleTools={()=>setTools(v=>!v)}
         config={cfg} override={effort} chooseReasoning={setEffort}
         destination={configured?"DeepSeek / deepseek-v4-pro":""} transportRequired={false}
         ready={configured} busy={waiting} waiting={waiting} settings={()=>setSettings(n=>n+1)}
         send={send} stop={()=>{setStopped(n=>n+1);setWaiting(false);}}
         contextDescription="Test-only configuration. No provider calls."/>
      </div>
     </div>
    </div>
   </div>
 </main>;
}
void setProductLocale("zh-CN").then(()=>createRoot(document.getElementById("root")!).render(<App/>));
