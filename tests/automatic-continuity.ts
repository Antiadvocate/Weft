import assert from "node:assert/strict";
import { newSave, pushSnapshot, registerCharacter, rollback, sanitize } from "../src/engine/state";
import type { SaveState, SimulatorDiff, TurnHistoryEntry, WorldBible } from "../src/engine/types";
import { physicalContext, physicalRecord } from "../src/engine/physical";
import { recordingContract, sceneContract } from "../src/engine/resolution";
import { repairPlan, returningRole } from "../src/engine/reconcile";
import { applyDiff, syncPresence } from "../src/engine/turn";
import { deleteSave, getSave, putSave, commitCurrent } from "../src/store";
import { api, resumePending, streamTurn } from "../src/lib/api";
import { setRead } from "../src/engine/actionread";
import { OFFSCENE } from "../src/engine/places";

const disk = new Map<string,string>(), storage = new Map<string,string>();
globalThis.weftDisk = (op,key,data) => {
  if (op==="put") disk.set(key,data!);
  if (op==="delete") disk.delete(key);
  return disk.get(key) ?? "";
};
(globalThis as any).localStorage={
  getItem:(key:string)=>key==="weft-openrouter-key"?"fixture":storage.get(key)??null,
  setItem:(key:string,data:string)=>storage.set(key,data),removeItem:(key:string)=>storage.delete(key)
};
(globalThis as any).location={origin:"http://localhost",href:"http://localhost/"};
function fixture() {
  const s=newSave("Bridge", {name:"River",era:"Fictional",
    difficulty_profile:{lethality:"medium",friction_density:"balanced",antagonist_aggression:"active",protagonist_competence:"average"}} as WorldBible);
  for(const [id,name] of [["loc_v","Village"],["loc_h","Hall"],[OFFSCENE,"elsewhere"]])
    s.world.places[id]={id,name,description_facts:name,contains:[]};
  s.world.player_location="loc_v";
  for(const [character_id,name] of [["char_player","Jo"],["char_a","Senior bridge keeper"]])
    registerCharacter(s,{character_id,name,location:"loc_v",age:34});
  syncPresence(s);
  return s;
}
const prose="The brass key melts in the fire.";
function beat(turn:number,text:string,id="char_a"):TurnHistoryEntry{
  return {turn,player_action:"I wait.",action_mode:"do",narrator_prose:text,present:[id],summary:text,offscreen:[],time_label:"Day 1, 09:00",
    physical:physicalRecord({scene_changes:[{quote:text}]} as SimulatorDiff,text,"loc_v")};
}
const wound={id:"w1",type:"cut leg",cause:"fall",turn:1,functional_impact:"limping",permanent:false};
{
  const s=fixture();
  s.history.push(beat(1,prose));
  assert.ok(sceneContract(s).includes(prose) && recordingContract(s).includes(prose));
  const quoted=physicalRecord({scene_changes:[{quote:prose}]} as SimulatorDiff,'"'+prose+'"',"loc_v");
  assert.equal(quoted?.changes.length,0);
  const b=beat(2,"A smith casts a replacement.");
  b.physical!.changes[0].resolves="1.0";
  s.history.push(b);
  assert.ok(!physicalContext(s).includes(prose));
  s.world.context_from_turn=3;
  assert.equal(physicalContext(s),"");
  delete s.world.context_from_turn;
  b.action_mode="think";
  assert.ok(physicalContext(s).includes(prose));
  s.world.player_location="loc_h";
  assert.equal(physicalContext(s),"");
  s.world.player_location="loc_v";
  s.history[0].narrator_prose="The door is shut.";
  assert.equal(physicalContext(s),"");
}
{
  const s=fixture(), a=s.characters.char_a;
  a.provisional=true; a.central=false; a.name="June"; a.status="dead";a.exit_turn=1;
  a.exit_note="killed onscreen (recovered by forced-death detector — bookkeeper missed the exit)";
  s.world.retired_names=["june"];
  s.world.current_turn=2;
  const h=beat(1,"June is gone before the last word is out.");
  h.shifts=["June is dead."]; h.summary="Ben sent June running for help.";
  s.history.push(h);
  const conflict=structuredClone(s);
  conflict.history[0].narrator_prose+=" June died in the street.";
  assert.equal(repairPlan(conflict).length,0);
  conflict.history[0]=h; conflict.characters.char_a.exit_note="confirmed";
  assert.equal(repairPlan(conflict).length,0);
  const game=await api.importSave(s);
  assert.equal(game.characters.char_a.status,undefined);
  assert.equal(game.characters.char_a.location,OFFSCENE);
  assert.deepEqual(game.world.retired_names,[]);
  assert.equal((await api.save(game.id)).continuity_log?.length,1);
  await api.copyBeforeRepair(game.id);
  const copy=await api.save([...disk.keys()].at(-1)!);
  assert.equal(copy.characters.char_a.status,"dead");
}
{
  const s=fixture(),c=s.characters.char_a;
  c.location=OFFSCENE;c.offscene_since=1;c.location_since=s.world.current_time;
  s.condition.char_a.injuries.push({...wound});
  const title="the senior keeper";
  const h=beat(1,"The senior keeper falls by the bridge.");
  s.history.push(h);
  s.world.current_turn=3;
  registerCharacter(s,{character_id:"char_b",name:title,central:false,provisional:true,age:32,location:"loc_v",background:"INCOMPLETE RECORD — seen at the bridge"});
  const last=beat(2,"The senior keeper holds the wound shut.","char_b");
  last.shifts=[title+" entered the story."];
  s.history.push(last);
  s.integrity={fires:[{turn:2,kind:"arrival",detail:c.name+" was placed 30 minutes away"}]};
  syncPresence(s);
  assert.equal(returningRole(s,title,h,"char_b"),"char_a");
  const other=structuredClone(s);
  registerCharacter(other,{character_id:"char_c",name:"Senior ferry keeper",age:55,location:"loc_h"});
  assert.equal(repairPlan(other).length,0);
  // One load can fix two independent defects. A later redirect must
  // target the active occupancy arrays, even before the next sanitize.
  registerCharacter(s,{character_id:"char_d",name:"May",age:31,central:false,provisional:true,location:"loc_h"});
  Object.assign(s.characters.char_d,{status:"dead",exit_note:"forced-death detector",exit_turn:0});
  const earlier=beat(0,"May is gone before he finishes speaking.","char_d");
  earlier.shifts=["May is dead."];
  earlier.summary="He sent May running for help.";
  s.history.unshift(earlier);
  const plans=repairPlan(s);
  assert.equal(plans.length,2);
  for (const plan of plans.reverse()) plan.apply();
  assert.ok(!JSON.stringify(s.world).includes("char_b"));
  assert.equal(s.characters.char_b,undefined);
  assert.deepEqual(s.world.present,["char_a"]);
  assert.equal(s.condition.char_a.injuries[0].id,"w1");
  assert.equal(repairPlan(s).length,0);
  assert.equal(last.narrator_prose,"The senior keeper holds the wound shut.");
  applyDiff(s,{facts:[{field:"injury",char_id:"char_a",injury_id:"w1",value:"needs support"}]} as SimulatorDiff,"I wait.","The keeper needs support.",true);
  assert.equal(s.condition.char_a.injuries.length,1);
  assert.equal(s.condition.char_a.injuries[0].functional_impact,"needs support");
}
{
  const s=fixture();
  s.characters.char_a.location=undefined;
  s.world.present=[];
  assert.equal(sanitize(s).characters.char_a.location,OFFSCENE);
  await pushSnapshot(s);
  const fork=structuredClone(s);fork.id="save_new";
  assert.equal((await rollback(fork,1))?.id,fork.id);
  await putSave(s);
  const stale=structuredClone(s);
  const [a,b]=await Promise.all([1,2].map(()=>commitCurrent(structuredClone(s),"background")));
  assert.equal(Number(a)+Number(b),1);
  s.world.current_turn++;
  assert.ok(await commitCurrent(s,"turn"));
  assert.equal(await commitCurrent(stale,"background"),false);
  assert.equal(await commitCurrent(stale,"turn"),false);
  assert.equal((await getSave(s.id))?.world.current_turn,2);
  const key="weft:journal:"+s.id;
  storage.set(key,JSON.stringify({turn:2,revision:"another-branch",action:"x",ts:Date.now()}));
  assert.equal((await resumePending(s.id)).kind,"none");
  assert.ok(!storage.has(key));
  await deleteSave(s.id);
  assert.equal(await commitCurrent(s,"background"),false);
}
{
  // Run the real streaming and recording loop against a scripted provider.
  const s=fixture();
  s.history.push(beat(0,prose));
  setRead(s,"I wait.",{did:"I wait."});
  await putSave(s);
  const journal="weft:journal:"+s.id;
  const bad="The keeper turns the brass key in the lock.";
  const good="The keeper borrows a crowbar and forces the door open.";
  const original=globalThis.fetch;
  let streams=0,checks=0,done=false,error="",seen="";
  globalThis.fetch=async(_,init)=>{
    const body=JSON.parse(String(init?.body));
    const raw=JSON.stringify(body);
    if(body.stream){
      assert.ok(raw.includes(prose));
      const content=++streams===1?bad:good;
      return new Response("data: "+JSON.stringify({model:body.model,choices:[{delta:{content},finish_reason:"stop"}]})+"\n\ndata: [DONE]\n\n",{headers:{"Content-Type":"text/event-stream"}});
    }
    let content="{}";
    if(raw.includes("weft_diff")){
      assert.ok(raw.includes(prose));
      checks++;
      seen=JSON.parse(storage.get(journal)!).prose;
      content=JSON.stringify({scene_summary:checks===1?bad:good,elapsed_minutes:1,
        scene_changes:[{quote:checks===1?bad:good}],
        prose_check:checks===1?{impossible:[{sentence:bad,why:"The key melted."}]}:{}});
    }
    return Response.json({choices:[{message:{content},finish_reason:"stop"}],usage:{cost:0}});
  };
  try{
    await streamTurn(s.id,"I wait.","do",{onDone:()=>{done=true;},onError:m=>{error=m;}});
    assert.equal(error,"");assert.ok(done);assert.equal(streams,2);assert.equal(checks,2);
    assert.equal(seen,good);
    const final=(await getSave(s.id)) as SaveState;
    assert.equal(final.history.at(-1)?.narrator_prose,good);
    assert.equal(final.history.at(-1)?.physical?.changes[0]?.quote,good);
    assert.equal(final.world.current_turn,2);
    assert.ok(!storage.has(journal));
  }finally{globalThis.fetch=original;}
}
{
  // A timestamp alone must not turn the offstage sentinel into a town.
  for (const where of [OFFSCENE, "loc_h"]) {
    const s=fixture();
    const keeper=s.characters.char_a;
    keeper.location=where;
    keeper.location_since=s.world.current_time;
    syncPresence(s);
    applyDiff(s,{elapsed_minutes:1,locations:[{char_id:"char_a",place:"Village",said:"The senior bridge keeper returns."}]} as SimulatorDiff,
      "I wait.","The senior bridge keeper returns.",true);
    assert.equal(s.world.present.includes("char_a"),where===OFFSCENE);
  }
}
console.log("PASS automatic repairs, branch protection and a complete two-draft turn");
