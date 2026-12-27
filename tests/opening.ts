import assert from "node:assert/strict";
import { api } from "../src/lib/api";
import { putSave } from "../src/store";
import { newSave, registerCharacter } from "../src/engine/state";
import type { WorldBible } from "../src/engine/types";
import { setLLMPrefs } from "../src/llm";

const disk=new Map<string,string>();
globalThis.weftDisk=(op,key,data)=>{
  if(op==="put") disk.set(key,data);
  return disk.get(key) ?? "";
};
(globalThis as any).localStorage={getItem:(k:string)=>k==="weft-openrouter-key" ? "test" :
  k==="weft-local-endpoint" ? JSON.stringify({url:"http://localhost:8000",max_output:1700}) : null};
(globalThis as any).location={origin:"http://localhost",href:"http://localhost/"};
const primary="deepseek/test";
const backup="test/backup";
const prose="The ferry is halfway across the channel. Nell waves to you from the pier.";
const valid={content:[{type:"reasoning",text:"hidden"},{type:"text",text:prose}]};
const empty={content:"",reasoning:"[private planning]"};
function fresh(){
  const s=newSave("River",{name:"Coast",era:"Modern",narrator_direction:"Begin by the water",
    difficulty_profile:{lethality:"medium",friction_density:"balanced",antagonist_aggression:"active",protagonist_competence:"average"}} as WorldBible);
  s.world.places.p={id:"p",name:"Pier",description_facts:"Pier",contains:[]};
  s.world.player_location="p";
  for(const [character_id,name] of [["char_player","Lee"],["char_n","Nell"]])
    registerCharacter(s,{character_id,name,age:34,location:"p"});
  s.world.present=["char_n"];
  Object.assign(s.model_settings,{narrator_model:primary,fallback_model:backup,narrator_fallback:false,
    simulator_model:"test/bookkeeper",prose_temperature:0.7,narrator_reasoning:false});
  return s;
}
const original=fetch;
function simulate(...answers:any[]){
  const requests:any[]=[];
  globalThis.fetch=async(_,init)=>{
    const b=JSON.parse(String(init?.body));
    if(b.response_format)return Response.json({choices:[{message:{content:"{}"}}]});
    requests.push(b);
    const answer=answers.shift();
    if(answer instanceof Response)return answer;
    if(answer instanceof Error)throw answer;
    return Response.json({model:b.model+"-served",choices:[{message:answer,finish_reason:answer===empty?"length":"stop"}]});
  };
  return requests;
}
try{
  setLLMPrefs({narratorReasoning:true,proseTemp:1.2,preferDeepSeek:false});
  for(const first of [empty,{content:"  "},{content:"<think>private</think>"},{content:"## Opening scene"},
    new Response("reasoning parameter unsupported",{status:400})]){
    const s=fresh();
    await putSave(s);
    const calls=simulate(first,valid);
    let retries=0;
    await api.generateOpening(s.id,()=>retries++);
    const saved=JSON.parse(disk.get(s.id)!);
    assert.equal(saved.history.length,1);
    assert.equal(saved.history[0].narrator_prose,prose);
    assert.equal(saved.history[0].narrator.reported,primary+"-served");
    assert.equal(saved.world.current_turn,s.world.current_turn);
    assert.equal(retries,1);
    assert.deepEqual(calls.map(c=>c.model),[primary,primary]);
    assert.equal(calls[0].reasoning.enabled,false);
    assert.equal(calls[0].temperature,0.7);
    assert.deepEqual(calls[0].provider.order,["DeepSeek"]);
    if(first instanceof Response)assert.equal(calls[1].reasoning,undefined);
    else assert.equal(calls[1].reasoning.enabled,false);
    assert.ok(calls[1].max_tokens>calls[0].max_tokens);
    const prompt=JSON.stringify(calls[0].messages);
    assert.ok(prompt.length<6500);
    assert.match(prompt,/Begin by the water/);
    assert.match(prompt,/Here with Lee: Nell/);
    assert.doesNotMatch(prompt,/<<<SCENE/);
  }
  const s=fresh();
  await putSave(s);
  await api.setOpening(s.id,"Keep this draft.");
  const prior=disk.get(s.id);
  const blanks=simulate(empty,empty);
  await assert.rejects(api.generateOpening(s.id),/ran out of output space/);
  assert.equal(blanks.length,2);
  assert.equal(disk.get(s.id),prior);
  for(const error of [new Response("invalid key",{status:401}),{refusal:"no"},new DOMException("stop","AbortError")]){
    const calls=simulate(error);
    await assert.rejects(api.generateOpening(s.id),/401|refusal|cancelled/);
    assert.equal(calls.length,1);
    assert.equal(disk.get(s.id),prior);
  }
  const one=simulate(valid);
  await api.generateOpening(s.id);
  assert.equal(one.length,1);
  assert.deepEqual(JSON.parse(disk.get(s.id)!).history.map((h:any)=>h.narrator_prose),[prose]);
  s.model_settings.narrator_fallback=true;
  s.model_settings.narrator_reasoning=true;
  await putSave(s);
  const calls=simulate(empty,empty,valid);
  await api.generateOpening(s.id);
  assert.deepEqual(calls.map(c=>c.model),[primary,primary,backup]);
  assert.ok(calls.every(c=>!c.reasoning));
  assert.equal(JSON.parse(disk.get(s.id)!).history[0].narrator.requested,backup);
  s.model_settings.narrator_model="local/test";
  await putSave(s);
  const local=simulate(empty,valid);
  await api.generateOpening(s.id);
  assert.deepEqual(local.map(c=>c.max_tokens),[1700,1700]);
  assert.ok(local.every(c=>!c.provider && !c.reasoning));
  const stale=simulate(empty,valid);
  await assert.rejects(api.generateOpening(s.id,()=>{
    const changed=JSON.parse(disk.get(s.id)!);
    changed.story_revision="edited";
    disk.set(s.id,JSON.stringify(changed));
  }),/story changed/);
  assert.equal(stale.length,2);
  assert.equal(JSON.parse(disk.get(s.id)!).story_revision,"edited");
}finally{globalThis.fetch=original;}
console.log("Opening recovery, narrator routing, local limits and save protection passed.");
