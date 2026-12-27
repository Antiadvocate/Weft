// Run the shipping JSCore bundle in a separate realm with no browser globals.
// The host provides disk and scripted URLSession events, never a real API key.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {build} from "esbuild";

const fixture = await build({stdin:{contents:`
  import { newSave, registerCharacter } from "./src/engine/state";
  const s = newSave("Test", {name:"Mill", era:"Fictional", difficulty_profile:{lethality:"medium",friction_density:"balanced",antagonist_aggression:"active",protagonist_competence:"average"}});
  s.world.places.loc_1 = {id:"loc_1", name:"Market", description_facts:"A square.",contains:[]};
  s.world.player_location = "loc_1";
  registerCharacter(s,{character_id:"char_player",name:"Jo",age:34,location:"loc_1"});
  s.model_settings.narrator_model = "deepseek/test";
  s.model_settings.simulator_model = "test/ledger";
  globalThis.fixture=s;`,resolveDir:process.cwd()},bundle:true,write:false});
const save = vm.runInNewContext(fixture.outputFiles[0].text+";fixture");
const source = readFileSync("build/Payload/Weft.app/engine.js","utf8");
const scene = "A cart rolls past you. The driver waves.";
const rows = new Map();
const journal = save.id+"::journal";
const reset = () => { rows.clear(); rows.set(save.id,JSON.stringify(save)); };
const saved = () => JSON.parse(rows.get(save.id));
async function run({resume=false, cancel=false, fail=false, truncate=false, decision}={}) {
  const {promise,resolve} = Promise.withResolvers();
  const models=[], phases=[], budgets=[];
  let writes = 0;
  const ctx = vm.createContext({
    weftDisk(op,key,value) {
      if (op==="get") return rows.get(key) || "";
      if (op==="put") {
        if (key===save.id) { if (fail) return "!disk full"; writes++; }
        rows.set(key,value);
      }
      if (op==="delete") rows.delete(key);
      return "";
    },
    weftEmit(name,value) { if(name==="phase") phases.push(value); },
    weftFinish: resolve, weftTimer(){}, weftCancel(){},
    weftRequest(id,url,headers,body) {
      const {model,stream,max_tokens} = JSON.parse(body);
      const recording = body.includes("weft_diff") || body.includes("compact JSON");
      if (recording) budgets.push(max_tokens);
      models.push(model);
      assert.equal(headers.Authorization,"Bearer fixture");
      queueMicrotask(()=>{
        if (cancel && stream) { ctx.stopTurn(); return; }
        ctx.receive(id,"status","200");
        if(stream) {
          const line = JSON.stringify({model,choices:[{delta:{content:scene},finish_reason:"stop"}]});
          ctx.receive(id,"chunk","data: "+line+"\n");
          ctx.receive(id,"chunk","data: [DONE]\n");
        } else {
          const content=JSON.stringify({scene_summary:"A cart passes.",elapsed_minutes:2});
          ctx.receive(id,"chunk",JSON.stringify({model,choices:[{message:{content},finish_reason:truncate && recording ? "length" : "stop"}]}));
        }
        ctx.receive(id,"end","");
      });
    },
  });
  vm.runInContext(source,ctx,{filename:"engine.js"});
  await ctx.startTurn({id:save.id,key:"fixture",action:"I look up.",mode:"do",preflight:true,resume,decision});
  const result = await promise;
  return {result,models,phases,writes,budgets};
}
reset();
const ok=await run();
assert.equal(ok.result.kind,"completed",ok.result.message);
assert.ok(ok.models.includes("deepseek/test") && ok.models.includes("test/ledger"));
assert.ok(ok.phases.includes("simulator") && ok.phases.includes("apply"));
assert.equal(ok.writes,1);
assert.equal(saved().history.length,1);
assert.equal(rows.has(journal),false);
reset();
assert.equal((await run({cancel:true})).result.kind,"cancel");
assert.equal(rows.has(journal),false);
assert.equal(saved().history.length,0);
const failure=await run({fail:true});
assert.equal(failure.result.kind,"error");
assert.match(failure.result.message,/disk full/);
assert.equal(saved().history.length,0);
assert.equal(JSON.parse(rows.get(journal)).prose,scene);
const recovered=await run({resume:true});
assert.equal(recovered.result.kind,"completed");
assert.ok(!recovered.models.includes("deepseek/test"));
assert.equal(saved().history.length,1);
assert.equal((await run({resume:true})).result.kind,"none");
console.log("PASS iOS turn, model routing, stop, failed write, recovery without another narrator call.");


// Both readings ran out of room. An explicit retry must reuse the words,
// even if the UI has been closed or a previous retry failed.
reset();
const interrupted=await run({truncate:true});
assert.equal(interrupted.result.kind,"error");
assert.equal(interrupted.result.retry.action,"I look up.");
assert.deepEqual(interrupted.budgets,[3000,3000]);
assert.equal(saved().history.length,0);
assert.equal(JSON.parse(rows.get(journal)).prose,scene);
const held=await run({resume:true});
assert.equal(held.result.kind,"waiting");
assert.equal(held.models.length,0);
const decision={at:held.result.retry.at};
const second=await run({resume:true,decision,truncate:true});
assert.equal(second.result.kind,"waiting");
assert.deepEqual(second.budgets,[6000,6000]);
assert.ok(!second.models.includes("deepseek/test"));
assert.equal(saved().history.length,0);
const retry=await run({resume:true,decision});
assert.equal(retry.result.kind,"completed");
assert.ok(!retry.models.includes("deepseek/test"));
assert.equal(saved().history.length,1);
assert.equal(saved().history[0].narrator_prose,scene);
assert.equal(rows.has(journal),false);
assert.equal((await run({resume:true,decision})).result.kind,"none");

reset();
const failed=await run({truncate:true});
const stale=await run({resume:true,decision:{at:failed.result.retry.at-1,discard:true}});
assert.equal(stale.result.kind,"none");
assert.ok(rows.has(journal));
const discarded=await run({resume:true,decision:{at:failed.result.retry.at,discard:true}});
assert.equal(discarded.result.kind,"discarded");
assert.equal(discarded.models.length,0);
assert.equal(saved().history.length,0);
assert.equal(rows.has(journal),false);
console.log("PASS iOS failed recording, manual retry, single commit and guarded discard.");

// Beta 2 kept the scene but had no explicit waiting state. On upgrading,
// an unsuccessful automatic recovery should surface the same decision.
reset();
rows.set(journal,JSON.stringify({turn:save.world.current_turn,action:"I look up.",mode:"do",ts:Date.now(),prose:scene}));
const legacy=await run({resume:true,truncate:true});
assert.equal(legacy.result.kind,"waiting");
assert.equal((await run({resume:true})).models.length,0);
const continued=await run({resume:true,decision:{at:legacy.result.retry.at}});
assert.equal(continued.result.kind,"completed");
assert.ok(![...legacy.models,...continued.models].includes("deepseek/test"));
assert.equal(saved().history.length,1);
console.log("PASS iOS beta 2 journal recovery.");
