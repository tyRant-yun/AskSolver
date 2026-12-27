import type { Page } from "@playwright/test";
import { newStudyDraft } from "../../src/modules/analysis/study-draft";

// Supply the old small diagnostic spots through the same draft handoff as Range Studio.
export async function openStudyFixture(page: Page, street: "turn" | "flop") {
  const data = street === "turn"
    ? {name:"入门转牌研究",board:"Ac 9h 7d 4c",pot:"2",stack:"10",
       oop:"AA:37.125\nQhQd:50.125",ip:"KhKd:70\nJhTh:25.125",maxSeconds:"2",maxIterations:"100"}
    : {name:"翻牌三街研究",board:"9h 8h 2c",pot:"2",stack:"20",oop:"JhTh:100",ip:"AcAd:100",treeText:"",betPercent:"50"};
  const draft = {...newStudyDraft,...data,model:street,turnOop:"1",turnIp:"1",riverOop:"1",riverIp:"1"};
  await page.evaluate(studioDraft => {
    history.replaceState({...history.state,usr:{studioDraft}}, "", "/solver/real?new=1");
  }, draft);
  await page.reload();
}
