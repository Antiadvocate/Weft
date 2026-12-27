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
async function run({resume=false, cancel=false, fail=false}={}) {
  const {promise,resolve} = Promise.withResolvers();
  const models=[], phases=[];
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
      const {model,stream} = JSON.parse(body);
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
          ctx.receive(id,"chunk",JSON.stringify({model,choices:[{message:{content},finish_reason:"stop"}]}));
        }
        ctx.receive(id,"end","");
      });
    },
  });
  vm.runInContext(source,ctx,{filename:"engine.js"});
  await ctx.startTurn({id:save.id,key:"fixture",action:"I look up.",mode:"do",preflight:true,resume});
  const result = await promise;
  return {result,models,phases,writes};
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
