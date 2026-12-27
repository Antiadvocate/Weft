import assert from "node:assert/strict";
import { newSave, registerCharacter } from "../src/engine/state";
import { runTurn } from "../src/engine/turn";
import { ACT_NOW, conversationPace, replayHistory, preferenceNote, subjects } from "../src/engine/conversation";
import { completeStream, narratorFallback } from "../src/llm";

(globalThis as any).localStorage = {
  getItem:(key:string)=>key==="weft-openrouter-key" ? "sk-test" : null,
  setItem:()=>{},removeItem:()=>{},
};
(globalThis as any).location={origin:"http://localhost",href:"http://localhost/"};
const s=newSave("conversation",{
  name:"The Narrow House",genre:"domestic",tone:"close",
  difficulty_profile:{lethality:"medium",friction_density:"balanced",antagonist_aggression:"active",protagonist_competence:"average"},
} as any);
s.world.places.loc_flat={id:"loc_flat",name:"The Flat",description_facts:"Two rooms over a bakery.",contains:[]} as any;
s.world.player_location="loc_flat";
registerCharacter(s,{name:"Rabi",age:32,character_id:"char_player",pronouns:"he/him",location:"loc_flat"} as any);
registerCharacter(s,{name:"Tessa Marr",age:34,character_id:"char_tessa",pronouns:"she/her",location:"loc_flat"} as any);
const person=s.characters.char_tessa;
person.preferences=["praise"];
person.texture=["restoring antique watches"];
s.world.present=["char_tessa"];
s.model_settings.narrator_model="deepseek/test";
s.model_settings.fallback_model="backup/test";
const events={onPhase:()=>{},onDelta:()=>{},onMeta:()=>{}};
const original=globalThis.fetch;
const requests:string[]=[];
let fail=false, act=false;
globalThis.fetch=async (_url,init)=>{
  const raw=String(init?.body);
  const body=JSON.parse(raw);
  if(body.stream){
    requests.push(raw);
    if(fail && body.model!=="backup/test")return new Response("down",{status:503});
    const content=(act ? "Tessa opens the door and steps out into the hall." :
      '"I could take the late shift this week."\n\n"Would you cover the morning for me?"')+
      '\n\n<<<SCENE place="The Flat" here="Tessa Marr" entered="" left="" new="" alias="">>>';
    return new Response("data: "+JSON.stringify({model:"served/test",choices:[{delta:{content},finish_reason:"stop"}]})+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
  }
  const diff={scene_summary:"Tessa asks about the shift.",elapsed_minutes:4,dialogue:[{who:"char_tessa",line:"Would you cover the morning for me?"}]};
  const content=JSON.stringify(raw.includes("weft_diff") ? diff : {});
  return Response.json({choices:[{message:{content},finish_reason:"stop"}],usage:{}});
};

try {
  assert.equal(narratorFallback(s.model_settings),"");
  assert.equal(narratorFallback({...s.model_settings,narrator_fallback:true}),"backup/test");
  fail=true;
  const drain=async (fallback:string)=>{
    const stream=completeStream([],s.model_settings.narrator_model,fallback);
    for(;;){const v=await stream.next();if(v.done)return v.value;}
  };
  await assert.rejects(drain(""));
  assert.equal(requests.length,1);
  assert.equal((await drain("backup/test")).model,"backup/test");
  fail=false;
  requests.length=0;
  const start=s.world.current_time;
  let offered=0;
  for(let i=1;i<=36;i++){
    s.model_settings.narrator_style=i<=12 ? "plain" : "directed";
    s.model_settings.context_mode=i<=24 ? "digest" : "chatlog";
    if (i%2) await runTurn(s,'"Who would cover it?"',events,"do");
    else await runTurn(s,"Who would cover it?",events,"say");
    const last=s.history.at(-1)!;
    assert.equal(last.narrator?.requested,"deepseek/test");
    assert.equal(last.narrator?.reported,"served/test");
    assert.match(last.narrator_prose,/\n\n/);
    const prompt=requests.at(-1)!;
    assert.match(prompt,/two short paragraphs/);
    assert.match(prompt,/privately enjoys praise/);
    if(i>=3)assert.match(prompt,/act on an existing goal/);
    if(conversationPace(s).ready && !offered)offered=i;
  }
  assert.equal(offered,3);
  assert.notEqual(s.world.current_time,start);
  assert.equal(conversationPace(s,s.history.at(-1)!.turn).ready,false);
  assert.equal(subjects(person,"Who covers the morning?","We discussed the late shift").texture.length,0);
  assert.equal(subjects(person,"Do you still restore watches?","Earlier").texture.length,1);
  const last=s.history.at(-1)!;
  const hidden="HIDDEN-PLAN";
  const replay=replayHistory(s,[
    {...last,action_mode:"think",player_action:hidden,narrator_prose:hidden},
    {...last,present:["char_elsewhere"],narrator_prose:hidden},
    {...last,action_mode:"do",player_action:'"Fine." *'+hidden+'*',summary:hidden,narrator_prose:"Tessa sits."},
    last,last]);
  assert.ok(!replay.map(h=>h.player_action+h.narrator_prose+h.summary).join(" ").includes(hidden));
  assert.ok(replay.some(h=>h.player_action.includes("Fine.")));
  assert.equal(replay.filter(h=>h.narrator_prose.includes("late shift")).length,1);
  assert.ok(preferenceNote(s,"praise","char_tessa").includes("praise"));
  assert.equal(preferenceNote(s,"praise","char_elsewhere"),"");
  person.age=17;
  assert.equal(preferenceNote(s,"praise"),"");
  person.age=34;
  s.world.present=[];
  assert.equal(conversationPace(s).ready,false);
  assert.equal(preferenceNote(s,""),"");
  s.world.present=["char_tessa"];
  act=true;
  await runTurn(s,ACT_NOW,events,"do");
  assert.match(requests.at(-1)!,/Waiting leaves all unanswered offers open/);
  assert.doesNotMatch(requests.at(-1)!,/THE PLAYER IS WRITING THE WORLD ITSELF HERE/);
  assert.match(s.history.at(-1)!.narrator_prose,/opens the door/);
  assert.equal(conversationPace(s).ready,false);
  console.log("PASS 36 turns across plain, directed and chatlog narration, with model routing, privacy, pacing and follow-through.");
} finally {globalThis.fetch=original;}
