import assert from "node:assert/strict";
import { newSave, registerCharacter } from "../src/engine/state";
import { MissingEffectError, runTurn } from "../src/engine/turn";
import { EMPTY_READ, setRead, shapeRead } from "../src/engine/actionread";
import { dialogueDirection, needsDialoguePass } from "../src/engine/dialogue";
import { POWER_RULE, POWER_SCENE, missedPower, powerTurn } from "../src/engine/power";
import { plainNarratorMessages } from "../src/engine/plain";
import { sceneContract } from "../src/engine/resolution";
import type { WorldBible, SimulatorDiff } from "../src/engine/types";

(globalThis as any).localStorage={getItem:(key:string)=>key==="weft-openrouter-key"?"sk-test":null,setItem(){},removeItem(){}};
(globalThis as any).location={origin:"http://localhost",href:"http://localhost/"};
function fixture(){
  const s=newSave("The letter",{name:"Coast",era:"Modern",
    difficulty_profile:{lethality:"medium",friction_density:"balanced",antagonist_aggression:"active",protagonist_competence:"average"}} as WorldBible);
  for(const [id,name] of [["loc_p","Pier"],["loc_t","Town"]])s.world.places[id]={id,name,description_facts:name,contains:[]};
  s.world.player_location="loc_p";
  registerCharacter(s,{name:"Lee",character_id:"char_player",age:35,location:"loc_p"});
  registerCharacter(s,{name:"Nell",character_id:"char_n",age:29,location:"loc_p"});
  s.world.present=["char_n"];
  s.model_settings.narrator_model="deepseek/test";
  s.model_settings.simulator_model="sim/test";
  return s;
}
const action="I snap my fingers and set her coat on fire.";
const flame="Flames catch on the sleeve of Nell’s coat.";
const scene=flame+" She drops the mail and rolls on the wet boards.";
const denied="Your fingers click. Nothing happens. Nell looks at her coat and hands you the letter.";
const footer='\n\n<<<SCENE place="Pier" here="Nell" entered="" left="" new="" alias="">>>';
const read={power_effect:"set the coat on fire", did:action,harms:[{who:["char_n"],what:"ignites her coat",kills:false,mass:false}]};
const force=powerTurn(true,"do",action,{...EMPTY_READ,...read});
assert.ok(force?.required);
assert.equal(powerTurn(false,"do",action,EMPTY_READ),undefined);
assert.equal(powerTurn(true,"say",action,EMPTY_READ),undefined);
assert.equal(powerTurn(true,"think",action,EMPTY_READ),undefined);
assert.equal(powerTurn(true,"do",'"I could set you on fire."',EMPTY_READ),undefined);
assert.ok(!powerTurn(true,"do","I snap my fingers.",EMPTY_READ)?.required);
const record={power_result:{status:"shown",quote:flame}} as SimulatorDiff;
assert.ok(missedPower(force,record,denied));
assert.ok(missedPower(force,record,'Nell says, “'+flame+'”'));
assert.ok(!missedPower(force,record,scene));
assert.ok(missedPower(force,{} as SimulatorDiff,scene));
assert.ok(!missedPower(undefined,record,denied));
{
  const s=fixture();
  assert.equal(shapeRead(s,read).power_effect,read.power_effect);
  setRead(s,action,read);
  const prompt=()=>JSON.stringify(plainNarratorMessages(s,action,"do"));
  assert.ok(!prompt().includes(POWER_RULE));
  assert.ok(sceneContract(s).includes("Respect the world's limits"));
  s.world_bible.god_mode=true;
  assert.ok(prompt().includes(POWER_RULE) && prompt().includes(POWER_SCENE));
  assert.ok(!sceneContract(s).includes("Respect the world's limits"));
  const danger={...EMPTY_READ,...read};
  assert.doesNotMatch(dialogueDirection(s,action,danger,"do"),/journey toward|fuller account/);
  assert.ok(needsDialoguePass('“'+"The post arrives after dark. ".repeat(12)+'”',action,danger,"do",1));
}
const original=globalThis.fetch;
try{
  for(const scenario of ["correct","repeat","retry","complaint","group","directed"]){
    const s=fixture();
    s.world_bible.god_mode=true;
    s.world_bible.magic_rules="Magic is impossible.";
    if(scenario==="directed")s.model_settings.narrator_style="directed";
    const group=scenario==="group";
    const act=group?"I set all their coats alight.":action;
    const effect=group?"Both coats catch fire on the pier.":flame;
    const revised=group?effect+" Nell races for the water with the postman.":scene;
    const note="Narrator, you ignored my action.";
    const only=scenario==="complaint";
    setRead(s,only?note:act,only?{to_the_game:note}:group?{declares:"both coats catch fire"}:read);
    const start=s.world.current_turn;
    let drafts=0,records=0,stream="",first="",last="",checks=false,noted=false;
    globalThis.fetch=async(_,init)=>{
      const b=JSON.parse(String(init?.body)), raw=JSON.stringify(b.messages);
      if (b.stream){
        drafts++;
        if(drafts===1)first=raw;
        last=raw;
        const text=(drafts===1 || scenario==="repeat"?denied:revised)+footer;
        const response={model:b.model,choices:[{delta:{content:text},finish_reason:"stop"}]};
        return new Response("data: "+JSON.stringify(response)+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
      }
      let content="{}";
      if(String(init?.body).includes("weft_diff")){
        records++;
        checks=raw.includes("power_result") && raw.includes("God mode is on");
        const shown=raw.includes(effect);
        content=JSON.stringify({scene_summary:shown?"The cloth catches fire.":"No effect.",elapsed_minutes:1,
          scene_changes:[{quote:shown?"Nell races for the water":"Your fingers click."}],
          power_result:{status:shown?"shown":"missing",quote:shown?effect:"",ongoing_here:shown}});
      }
      return Response.json({model:b.model,choices:[{message:{content},finish_reason:"stop"}],usage:{prompt_tokens:12,completion_tokens:45,cost:0.01}});
    };
    const play=()=>runTurn(s,only?note:act,{onDelta:t=>{stream+=t},onPhase:()=>{},
      onMeta:m=>{if("restream" in m && m.restream)stream="";if("noteOnly" in m)noted=true;}},"do",
      scenario==="retry"?{proseOverride:denied+footer}:undefined);
    if(scenario==="repeat" || scenario==="retry"){
      await assert.rejects(play,MissingEffectError);
      assert.equal(drafts,scenario==="repeat"?2:0);
      assert.equal(s.world.current_turn,start);
      assert.equal(s.history.length,0);
      continue;
    }
    await play();
    if(only){
      assert.ok(noted && !drafts && !records);
      assert.equal(s.world.current_turn,start);
      assert.equal(s.history.length,0);
      assert.equal(s.last_ooc?.complaint,note);
      continue;
    }
    assert.equal(drafts,2,scenario);
    assert.equal(records,2,scenario);
    assert.ok(checks);
    assert.ok(last.includes("previous scene failed"));
    if(scenario==="correct")assert.ok(first.includes("afraid of Lee") && first.includes(POWER_RULE));
    assert.ok(!stream.includes("Nothing happens"));
    assert.ok(s.history.at(-1)?.narrator_prose.includes(effect));
    assert.ok(s.history.at(-1)?.physical?.changes.some(c=>c.quote===effect));
    assert.equal(s.world.current_turn,start+1);
    assert.equal(s.characters.char_n.status!=="dead",true);
  }
}finally{globalThis.fetch=original}
console.log("God mode effect, retry, group, fear and author note checks passed.");
