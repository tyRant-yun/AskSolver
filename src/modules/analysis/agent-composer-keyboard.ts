/** IME composition never submits or dismisses suggestions. Shift+Enter is native newline. */
export function composerKeyAction(key:string,shift:boolean,composing:boolean,suggestionsAvailable:boolean){
  if(composing)return null;
  if(key==="Escape"&&suggestionsAvailable)return "dismiss";
  if(key==="Enter"&&!shift)return "send";
  return null;
}
