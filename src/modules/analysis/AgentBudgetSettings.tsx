import { useProductLocale } from "../../i18n/product-locale";
import type { AgentConfig } from "../../../contracts/research-agent";
import { budgetSettingsReadout } from "./agent-budget-settings";

const requestChoices=Array.from({length:23},(_,i)=>i+2);
const toolChoices=Array.from({length:24},(_,i)=>i);
const selectedNumber=(v:string)=>v==="auto"?undefined:Number(v);

export function AgentBudgetSettings({config,change}:{config:AgentConfig;change:(next:AgentConfig)=>void}){
  const {locale}=useProductLocale(),en=locale==="en";
  const tr=(zh:string,english:string)=>en?english:zh;
  const {outputChoices,unsupportedOutput,requests,toolRounds,autoRoute,output,configured}=budgetSettingsReadout(config);
  return <details className="rl-profile-details rl-budget-details" data-budget-custom={configured}>
    <summary>{tr("高级预算限制","Advanced budget limits")}{configured&&<small>{tr(" · 已自定义"," · Custom")}</small>}</summary>
    <div className="rl-budget-fields">
      <label>
        {tr("单次输出上限（token）","Output limit per request (tokens)")}
        <select value={config.maxOutputTokens??"auto"} aria-label={tr("单次输出上限","Output limit per request")} data-budget-output
          onChange={e=>change({...config,maxOutputTokens:selectedNumber(e.target.value)})}>
          <option value="auto">{tr("自动 · 按模型与推理档位","Auto · Model and effort")}</option>
          {unsupportedOutput&&<option disabled value={config.maxOutputTokens}>{config.maxOutputTokens?.toLocaleString(locale)} · {tr("当前模型未支持","Not offered for this model")}</option>}
          {outputChoices.map((v)=><option key={v} value={v}>{v.toLocaleString(locale)}</option>)}
        </select>
      </label>
      <label>
        {tr("每次提问最大模型请求数","Max model requests per turn")}
        <select value={config.maxModelRequests??"auto"} aria-label={tr("最大模型请求数","Max model requests")} data-budget-requests
          onChange={e=>change({...config,maxModelRequests:selectedNumber(e.target.value)})}>
          <option value="auto">{tr("自动 · 研究预算预设","Auto · Budget preset")}</option>
          {requestChoices.map(v=><option key={v} value={v}>{v}</option>)}
        </select>
      </label>
      <label>
        {tr("每次提问最大工具轮数","Max tool rounds per turn")}
        <select value={config.maxToolRounds??"auto"} aria-label={tr("最大工具轮数","Max tool rounds")} data-budget-tools
          onChange={e=>change({...config,maxToolRounds:selectedNumber(e.target.value)})}>
          <option value="auto">{tr("自动 · 保留最终回答","Auto · Reserve final answer")}</option>
          {toolChoices.map(v=><option key={v} value={v}>{v===0?tr("0 · 仅最终模型回答","0 · Final model answer only"):v}</option>)}
        </select>
      </label>
    </div>
    {unsupportedOutput&&<p className="rl-profile-warning" role="alert">{tr("当前模型与协议未开放此 token 档位，请明确选择自动或可用值后再发送。","This model/transport does not offer that token limit. Choose Auto or an available value before sending.")}</p>}
    <p data-budget-effective>
      {tr("单次输出上限","Output per request")} {output?.toLocaleString(locale)??"—"} token · {tr("模型请求","Model requests")} {autoRoute?"≤":""}{requests} · {tr("工具轮数","Tool rounds")} {autoRoute?"≤":""}{toolRounds}
    </p>
    <p>{tr("输出 token 包含思考与用户可见回答，不等于字数。最后一轮预留为无工具综合；本机准备、读取、安全、费用与超时限制仍可提前停止。","Output tokens include reasoning and visible answer, not a character count. One request is reserved for the final tools-off answer; local preparation/read, safety, cost and time limits can stop the turn earlier.")}</p>
    {config.maxToolRounds!==undefined&&config.maxToolRounds>toolRounds&&<p role="status">{tr("实际工具轮数受模型请求数限制，至少保留一个最终模型请求。","Effective tool rounds are capped by the model request count, with at least one final request reserved.")}</p>}
  </details>;
}
