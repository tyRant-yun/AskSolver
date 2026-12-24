import { studyTerm, studyText } from "../../i18n/study-copy";
import type { KeyboardEvent } from "react";
import { useRef } from "react";
import { Card, Dialog } from "../../shared/ui";
import "./HuPublicCardPicker.css";

const suits=[["s","黑桃","♠"],["h","红桃","♥"],["d","方片","♦"],["c","梅花","♣"]] as const;
const ranks=[..."AKQJT98765432"];
export type PublicDeal = { card:string; allowed:boolean; onPick:()=>void };
export const publicDealTitle=(board:string[])=>board.length===3?studyText("chooseTurn"):studyText("chooseRiver");

export function HuPublicCardPicker({board,deals,onClose,onChosen,onReport}:{
  onReport?:()=>void;
  board:string[];deals:PublicDeal[];onClose:()=>void;onChosen:(deal:PublicDeal)=>void;
}) {
  const controls=useRef(new Map<string,HTMLButtonElement>());
  const legal=new Map(deals.filter(d=>d.allowed && !board.includes(d.card)).map(d=>[d.card,d]));
  const move=(event:KeyboardEvent<HTMLButtonElement>,row:number,column:number)=>{
    const key=event.key;
    if(!["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Home","End"].includes(key))return;
    event.preventDefault();
    const candidates:string[]=[];
    if(key==="Home"||key==="End") {
      const order=key==="Home"?ranks:[...ranks].reverse();
      candidates.push(...order.map(rank=>rank+suits[row][0]));
    } else {
      const horizontal=key==="ArrowLeft"||key==="ArrowRight";
      const step=key==="ArrowLeft"||key==="ArrowUp"?-1:1;
      const count=horizontal?ranks.length:suits.length;
      for(let n=1;n<count;n++){
        const next=(n*step+(horizontal?column:row)+count)%count;
        candidates.push(horizontal?ranks[next]+suits[row][0]:ranks[column]+suits[next][0]);
      }
    }
    const next=candidates.find(c=>legal.has(c));
    if(next)controls.current.get(next)?.focus();
  };
  return <Dialog title={publicDealTitle(board)} onClose={onClose}>
    <section className="hu-public-card-picker" aria-label={studyText("chooseTheNextBoardCard")}>
      <div className="hu-picker-board" aria-label={studyText("currentBoard")}>
        {board.map(card=><Card card={card} key={card}/>)}
        <span className="hu-picker-empty" aria-hidden="true">＋</span>
        {onReport && <button type="button" style={{marginLeft:"auto"}} onClick={onReport}>{studyText("viewRunoutReport")}</button>}
      </div>

      <div className="hu-picker-deck" aria-label={studyText("boardCardsBySuit")}>
        {suits.map(([suit,name,symbol],row)=><div key={suit} className="hu-picker-suit-row" data-picker-suit={suit}>
          <b aria-label={studyTerm(name)}>{symbol}</b>
          {ranks.map((rank,column)=>{
            const card=rank+suit,deal=legal.get(card),disabled=!deal;
            return <button key={card} type="button" data-picker-card={card} disabled={disabled}
              ref={el=>{if(el)controls.current.set(card,el);else controls.current.delete(card);}}
              aria-label={studyText("chooseBoardCard")+card}
              data-public-occupied={board.includes(card)||undefined}
              title={board.includes(card)?studyText("alreadyOnTheBoard"):disabled?studyText("noBranchForThisCard"):studyTerm(name)+rank}
              onKeyDown={event=>move(event,row,column)} onClick={()=>{if(deal)onChosen(deal);}}>
              <span aria-hidden="true" className="hu-picker-tile"><Card small card={card}/></span>
            </button>;
          })}
        </div>)}
      </div>
      {!legal.size&&<p role="status">{studyText("noAvailableBoardCardsAtThisNode")}</p>}
      <footer><button type="button" onClick={onClose}>{studyText("cancel")}</button></footer>
    </section>
  </Dialog>;
}
