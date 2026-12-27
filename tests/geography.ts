import { setSite, perceive, route } from "../src/engine/geography";
import { tickPrivate, ground, recordDetails } from "../src/engine/autonomy";
import { noiseOnly } from "../src/engine/perception";
import { advance } from "../src/engine/time";
import assert from "node:assert/strict";
import { registerCharacter, newSave, sanitize } from "../src/engine/state";
import { runTurn, applyDiff, syncPresence } from "../src/engine/turn";
import { setRead } from "../src/engine/actionread";
import type { SimulatorDiff, WorldBible } from "../src/engine/types";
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
function town(){
  const s=fixture();
  s.world.current_time="Day 1, 11:00";
  s.world.weather="clear";
  setSite(s.world,"loc_v",{kind:"open",x:0,y:0,z:0,links:["Hall"]});
  setSite(s.world,"loc_h",{kind:"open",door:"open",x:300,y:2,z:0});
  return s;
}
{
  const s=town(), w=s.world;
  assert.equal(route(w,"Village","Hall"),5);
  assert.equal(perceive(w,"loc_v","loc_h","speech"),undefined);
  assert.equal(perceive(w,"loc_v","loc_h","landmark"),"far");
  w.weather="fog";
  assert.equal(perceive(w,"loc_v","loc_h","landmark"),undefined);
  w.weather="clear";
  setSite(w,"loc_h",{kind:"room",parent:"Village",door:"locked",owner:"Clerk",x:4,z:1});
  assert.equal(perceive(w,"loc_v","loc_h","speech"),undefined);
  assert.equal(perceive(w,"loc_v","loc_h","sight"),undefined);
  assert.equal(route(w,"Village","Hall","char_a","Warden"),Infinity);
  assert.equal(route(w,"Village","Hall","char_b","Clerk"),1);
  setSite(w,"loc_h",{door:"open"});
  assert.equal(perceive(w,"loc_v","loc_h","speech"),"near");
  assert.ok(noiseOnly("a young voice"));
  assert.equal(noiseOnly("Clerk"),false);
  const saved=JSON.parse(JSON.stringify(s));
  sanitize(saved);
  assert.deepEqual(saved.world.places.loc_h.site.parent,"loc_v");
}
{
  const s=town(), w=s.world;
  const before="The clerk loses her voice.", move="You walk to the hall.", after="A white tower appears on the hill.";
  const prose=[before,move,after].join("\n\n");
  const d:SimulatorDiff={...stub(),player_location:"Hall",travel_quote:move,canon_add:[before,after],
    locations:[{char_id:"char_a",place:"Hall",said:"narrator: in scene"}],
    incidents:[{place:"Hall",quote:after,sense:"landmark",canon:after},{place:"Village",quote:before,sense:"sight",canon:before}],
    effects:[{char_id:"char_b",condition:"silenced",minutes:120,quote:before}],
    memories:[{char_id:"char_a",content:"I know how it was made",anchor:after,importance:5,emotional_charge:"joy"}]};
  applyDiff(s,d,"I walk to the hall.",prose,true);
  assert.equal(w.player_location,"loc_h");
  assert.deepEqual(w.present,["char_c"]);
  assert.deepEqual(w.observations?.map(e=>e.place),["loc_v","loc_h"]);
  assert.deepEqual(w.canon_meta?.[before.toLowerCase()].witnesses,["char_player","char_a","char_b"]);
  assert.deepEqual(w.canon_meta?.[after.toLowerCase()].witnesses,["char_player","char_c"]);
  assert.ok(!s.memory.char_a.episodic.some(m=>m.content.includes(after)||m.content.includes("how it was made")));
  assert.ok(s.memory.char_a.episodic.some(m=>m.content.includes("distance")));
  w.current_time=advance(w.current_time,119);
  tickPrivate(s); assert.ok(s.condition.char_b.conditions.includes("silenced"));
  w.current_time=advance(w.current_time,1);
  tickPrivate(s); assert.ok(!s.condition.char_b.conditions.includes("silenced"));
}
{
  const s=town(), w=s.world;
  const r={id:"r",content:"The bell is gone.",truth:"true" as const,knowers:["char_a"],origin_char:"char_a",salience:9,born_turn:1};
  w.rumors.push(r);
  const quote="The warden eats the last apple.";
  s.condition.char_a.inventory.push({id:"a",name:"apple"});
  recordDetails(s,{...stub(),plans:[{char_id:"char_a",goal:"Warn the courier",destination:"Hall",minutes:2,recipient:"char_c",report:r.content}],
    objects:[{place:"Village",owner:"char_a",name:"apple",action:"consume",quote}]},quote,[],"loc_v");
  assert.ok(!s.condition.char_a.inventory.some(i=>i.name==="apple"));
  assert.ok(!ground(s).includes("Warn the courier"));
  w.current_time=advance(w.current_time,2);
  assert.ok(tickPrivate(s)); syncPresence(s);
  assert.equal(s.characters.char_a.location,"loc_offscene");
  assert.ok(!r.knowers.includes("char_c"));
  w.current_time=advance(w.current_time,5);
  assert.ok(tickPrivate(s)); syncPresence(s);
  assert.equal(s.characters.char_a.location,"loc_h");
  assert.ok(r.knowers.includes("char_c"));
  assert.ok(!r.knowers.includes("char_b"));
}
console.log("Geography, private delivery, effects and split audiences passed.");

{
  const s=town(), w=s.world;
  const q="The clerk whispers to you alone.";
  applyDiff(s,{...stub(),incidents:[{quote:q,place:"Village",sense:"private",recipient:"char_b",canon:"A package is missing."}],
    canon_add:["A package is missing."]},"I listen.",q);
  assert.deepEqual(w.canon_meta?.["a package is missing."].witnesses,["char_player","char_b"]);
  assert.ok(!w.rumors.some(r=>r.content==="A package is missing."));
}
{
  const s=town(), w=s.world;
  const q="You walk into the hall with the Clerk.";
  applyDiff(s,{...stub(),travel_quote:q,player_location:"Hall",companions:[{char_id:"char_b",quote:q}]},"I go inside.",q);
  assert.equal(s.characters.char_a.location,"loc_v");
  assert.ok(w.present.includes("char_b"));
}
{
  const s=town(), original=globalThis.fetch;
  const move="You walk up the road to the hall.", after="A tall tower rises beside the hall.";
  const scene="The Warden waves from the village.\n\n"+move+"\n\n"+after;
  const d={...stub(),player_location:"Hall",travel_quote:move,
    locations:[{char_id:"char_a",place:"Hall",said:"The Warden waves from the village."}],
    canon_add:[after],incidents:[{place:"Hall",quote:after,sense:"landmark",canon:after}]};
  try{
    globalThis.fetch=async(_,init)=>{
      const raw=String(init?.body);
      const content=raw.includes("weft_diff")||raw.includes("compact JSON")?JSON.stringify(d):"{}";
      return Response.json({choices:[{message:{content},finish_reason:"stop"}],usage:{cost:0.01}});
    };
    await runTurn(s,"I go to the hall.",{onPhase:()=>{},onDelta:()=>{},onMeta:()=>{}},"do",{proseOverride:scene});
    assert.equal(s.world.player_location,"loc_h");
    assert.equal(s.characters.char_a.location,"loc_v");
    assert.ok(!s.history.at(-1)?.full_witnesses?.includes("char_a"));
    assert.deepEqual(s.world.observations?.at(-1)?.witnesses,["char_c"]);
  }finally{globalThis.fetch=original}
}
