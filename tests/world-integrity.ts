import assert from "node:assert/strict";
import { registerCharacter, newSave, sanitize } from "../src/engine/state";
import { runTurn, applyDiff, syncPresence, replanDrives } from "../src/engine/turn";
import { sceneTransition } from "../src/engine/conversation";
import { worldDigest } from "../src/engine/offstage";
import { recordRecall } from "../src/engine/record";
import { setRead } from "../src/engine/actionread";
import { enforceWorld, resolveEvents, resolveTravel, skippedEvents } from "../src/engine/resolution";
import { applyUnexplained, witnessedDirective } from "../src/engine/reaction";
import type { SimulatorDiff, WorldBible, ConsequenceEvent } from "../src/engine/types";

(globalThis as any).localStorage={getItem:(k:string)=>k==="weft-openrouter-key"?"fixture":null,setItem(){},removeItem(){}};
(globalThis as any).location={origin:"http://localhost",href:"http://localhost/"};
function fixture(){
  const s=newSave("Test", {name:"Glass Valley",era:"Fictional",absent:"There are no horses.",magic_rules:"Flight leaves a shadow.",
    difficulty_profile:{lethality:"medium",friction_density:"balanced",antagonist_aggression:"active",protagonist_competence:"average"}} as WorldBible);
  for(const [id,name] of [["loc_v","Village"],["loc_h","Hall"]]){
    s.world.places[id]={id,name,description_facts:name,contains:[]};
  }
  s.world.player_location="loc_v";
  for(const [character_id,name,location] of [["char_player","Jo","loc_v"],["char_a","Warden","loc_v"],["char_b","Clerk","loc_v"],["char_c","Courier","loc_h"]])
    registerCharacter(s,{character_id,name,location,age:34});
  syncPresence(s);
  setRead(s,"I answer.",{did:"I answer."});
  return s;
}
const base={scene_summary:"The clerk asks.",elapsed_minutes:3};
const stub=()=>({...base,facts:[],psyche:[],edges:[],memories:[],appearance:[],drives_update:[],traits:[],threads_update:[],rumors_new:[],consequences_new:[],clocks_advance:[],new_characters:[],new_places:[],offscreen:[]} as SimulatorDiff);
const pending=(id:string):ConsequenceEvent=>({id,description:"The bell rings.",status:"pending",fire_turn:1,severity:"major"});
{
  const s=fixture();
  assert.ok(worldDigest(s).includes("There are no horses."));
  applyDiff(s,{...stub(),player_location:"Hall",locations:s.world.present.map(char_id=>({char_id,place:"Hall",said:"narrator: in scene"}))},"I answer.","The clerk listens.",true);
  assert.equal(s.world.player_location,"loc_v");
  assert.deepEqual(s.world.present,["char_a","char_b"]);
  const d={...stub(),player_location:"Hall",travel_quote:"You walk into the hall."};
  resolveTravel(s,d,"You walk into the hall.",[]);
  assert.equal(d.player_location,"Hall");
  resolveTravel(s,d,'"You walk into the hall."',[]);
  assert.equal(d.player_location,undefined);
  applyUnexplained(s,{what:"A boat flew away.",witnesses:["char_a","char_c"]},1);
  assert.ok(witnessedDirective(s).includes("Warden"));
  assert.equal(s.memory.char_b.episodic.length,0);
  assert.equal(s.memory.char_c.episodic.length,0);
  s.world.present=["char_c"];
  assert.equal(witnessedDirective(s),"");
  s.history=[{turn:1,present:["char_a"],player_action:"Hello",narrator_prose:"The clerk leaves.",summary:"Courier had a secret."},
    {turn:2,action_mode:"think",present:[],player_action:"A secret",narrator_prose:"Secret",summary:"Courier had a secret."}] as any;
  assert.match(sceneTransition(s),/clerk leaves/);
  assert.doesNotMatch(sceneTransition(s),/secret/i);
  s.world.current_turn=10;
  setRead(s,"Really?",{disputes_past:true});
  assert.equal(recordRecall(s,"Really?",s.world.present),"");
  s.world.context_from_turn=3;
  assert.equal(sceneTransition(s),"");
}
{
  const s=fixture();
  const a=pending("a"), b=pending("b");
  a.requires_actor="char_a"; b.source_char="char_a";
  s.world.consequences.push(a,b);
  s.characters.char_a.status="dead";
  s.characters.char_a.drive={goal:"Call for help",progress:0,priority:1,updated_turn:1};
  enforceWorld(s);
  assert.equal(a.status,"cancelled");assert.equal(b.status,"pending");
  assert.equal(s.characters.char_a.drive,undefined);
  assert.ok(!sanitize(structuredClone(s)).world.present.includes("char_a"));
  const d={...stub(),event_outcomes:[{id:"b",outcome:"occurred" as const,quote:"The bell rings."}]};
  resolveEvents(s,d,"The bell stays silent.",b);
  assert.equal(b.status,"pending");
  resolveEvents(s,d,"The bell rings.",b);
  assert.equal(b.status,"fired");
}
{
  const s=fixture();
  const one=pending("one"), two={...pending("two"),description:"A ship arrives."};
  s.world.consequences.push(one,two);
  const skip=skippedEvents(s,[one.description,two.description]);
  skip.settle("A ship arrives.",[
    {id:"two",outcome:"occurred",quote:"A ship arrives."},
    {id:"one",outcome:"occurred",quote:"The bell rings."}
  ]);
  assert.equal(one.status,"pending");
  assert.equal(two.status,"fired");
}
{
  const s=fixture();
  s.characters.char_a.name="Miller’s assistant";
  s.characters.char_a.status="dead";
  s.characters.char_c.drive={goal:"Keep the miller’s accounts safe",priority:1,progress:0,updated_turn:1};
  replanDrives(s);
  assert.equal(s.characters.char_c.drive?.goal,"Keep the miller’s accounts safe");
}
const original=globalThis.fetch;
try{
  for(const fail of [false,true]){
    const s=fixture();
    s.characters.char_c.aliases=["The potter"];
    const due=pending("a");
    s.world.consequences.push(due);
    let tries=0;
    const scene="The warden falls dead. A potter opens the side door. \"Come inside.\"";
    globalThis.fetch=async(_,init)=>{
      const raw=String(init?.body);
      const sim=raw.includes("weft_diff") || raw.includes("compact JSON");
      if(sim)tries++;
      const cut=sim && (tries===1 || fail);
      const content=!sim ? "{}" : cut ? JSON.stringify({...base,player_location:"Hall",travel_quote:"A potter opens the side door."}) :
        JSON.stringify({...base,character_exits:[{kind:"dead",char_id:"char_a"}],
          scene_roles:[{name:"potter",quote:"A potter opens the side door.",goal:"Help Jo inside"}],
          dialogue:[{who:"potter",line:"Come inside."}],
          drives_update:[{char_id:"char_a",goal:"Help Jo inside"}],track:["char_a"]});
      return Response.json({choices:[{message:{content},finish_reason:cut?"length":"stop"}],usage:{cost:0.01}});
    };
    const go=()=>runTurn(s,"I look up.",{onPhase:()=>{},onDelta:()=>{},onMeta:()=>{}},"do",{proseOverride:scene});
    if(fail){
      await assert.rejects(go,/Bookkeeping/);
      assert.equal(s.history.length,0);
      assert.equal(s.characters.char_a.status,undefined);
    }else{
      await go();
      assert.equal(s.characters.char_a.status,"dead");
      assert.equal(s.characters.char_a.tracked,false);
      assert.equal(s.characters.char_a.drive,undefined);
      const actor=Object.values(s.characters).find(c=>c.name==="potter");
      assert.ok(actor);
      assert.notEqual(actor.character_id,"char_c");
      assert.equal(actor.drive?.goal,"Help Jo inside");
      assert.equal(s.history.at(-1)?.dialogue?.[0].who,actor.character_id);
      assert.equal(s.history.at(-1)?.bookkeeping,"ok");
      assert.equal(s.telemetry.at(-1)?.turn_cost,0.02);
      assert.equal(due.status,"pending");
    }
    assert.equal(s.world.player_location,"loc_v");
    assert.equal(tries,2);
  }
}finally{globalThis.fetch=original;}
console.log("PASS travel, private continuity, event evidence, witnesses, roles, terminal state, recovery");

// A fast errand is a departure. An unrelated death or dialogue cannot change that.
for (const line of [
  "Warden is gone before the last word is out.",
  "Warden vanishes through the gate. Clerk is dead.",
  "Warden is gone. Clerk is dead.",
  'Clerk says, "Warden is dead." Warden takes a seat.',
  "Warden's coat was gone. Clerk's phone is dead.",
]) {
  const s = fixture();
  applyDiff(s,stub(),"I watch.",line,true);
  assert.notEqual(s.characters.char_a.status,"dead",line);
  if(line.includes("Clerk is dead."))assert.equal(s.characters.char_b.status,"dead");
}
for(const line of ["Warden's head is gone.","Warden is dead.","Warden was erased."]){
  const s = fixture();
  applyDiff(s,stub(),"I watch.",line,true);
  assert.equal(s.characters.char_a.status,"dead",line);
}

{
  const { sceneActor, immediateStakes, attestedRoles } = await import("../src/engine/resolution");
  const s=fixture();
  s.characters.char_a.name="Senior bridge keeper";
  assert.equal(sceneActor(s,"the senior keeper"),"char_a");
  s.characters.char_b.name="Senior canal keeper";
  assert.equal(sceneActor(s,"the senior keeper"),undefined);
  assert.equal(sceneActor(s,"the senior keeper","char_a"),"char_a");
  assert.equal(sceneActor(s,"the senior keeper","char_c"),undefined);
  const prose="A courier runs away.\n\nYou arrive at the bridge.\n\nThe keeper stops you.";
  const d={...stub(),scene_roles:[{name:"courier",quote:"A courier runs away.",at_end:true},{name:"keeper",quote:"The keeper stops you.",at_end:true}]};
  assert.deepEqual(attestedRoles(d,prose).map(r=>r.atEnd),[false,true]);
  s.condition.char_a.injuries.push({id:"i",type:"arm wound",functional_impact:"cannot lift the gate",turn:1,permanent:false,cause:"fall"});
  assert.match(immediateStakes(s),/cannot lift the gate/);
  s.world.present=[];
  setRead(s,"I wait.",{did:"The river overflows."});
  assert.doesNotMatch(immediateStakes(s),/cannot lift the gate/);
  assert.match(immediateStakes(s),/river overflows/);
  setRead(s,"I wait.",{did:"secret"},"think");
  assert.equal(immediateStakes(s),"");
}
