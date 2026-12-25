import {test} from "node:test";
import {strict as assert} from "node:assert";
import {composerKeyAction} from "../../src/modules/analysis/agent-composer-keyboard";
test("composer Enter submits only outside IME, Shift+Enter remains native newline",()=>{
 assert.equal(composerKeyAction("Enter",false,false,false),"send");
 assert.equal(composerKeyAction("Enter",true,false,true),null);
 assert.equal(composerKeyAction("Enter",false,true,false),null);
});
test("Escape dismisses suggestions outside IME only; unrelated key untouched",()=>{
 assert.equal(composerKeyAction("Escape",false,false,true),"dismiss");
 assert.equal(composerKeyAction("Escape",false,false,false),null);
 assert.equal(composerKeyAction("Escape",false,true,true),null);
 assert.equal(composerKeyAction("a",false,false,true),null);
});
