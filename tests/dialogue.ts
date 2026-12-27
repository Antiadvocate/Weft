import assert from "node:assert/strict";
import { newSave, registerCharacter } from "../src/engine/state";
import { runTurn } from "../src/engine/turn";
import { EMPTY_READ, shapeRead } from "../src/engine/actionread";
import { dialogueDirection, forWriter, lecture, needsDialoguePass, replyNeed, speechLoad } from "../src/engine/dialogue";
import { plainNarratorMessages } from "../src/engine/plain";
import { sceneTransition, writerHistory } from "../src/engine/conversation";
import type { WorldBible } from "../src/engine/types";

const speech='“I’ll take your letter to the captain of the night ferry, and then I’ll explain why we came here, because if you go yourself she’ll ask you to wait outside, and if you argue I’ll have to tell her what you meant, so we’ll both be late for the boat.”';
const long=speech+"\n\n"+'“And once I get back I’ll want the receipts so I can compare them to the ledger. If they haven’t got any then I’ll have to see about finding the night clerk, because you’ll need two copies of everything before you can leave.”';
const draft="Nell checks the seal. "+long+"\n\nShe goes aboard.";
const corrected='Nell checks the seal. “All right.”\n\nShe goes aboard with the letter tucked inside her coat.';
const footer='\n\n<<<SCENE place="Pier" here="Nell" entered="" left="" new="" alias="">>>';
assert.equal(replyNeed("You decide."),"delegate");
assert.equal(replyNeed("Just point to the ship."),"act");
assert.equal(replyNeed("Explain how the engines work."),"detail");
assert.equal(replyNeed("Tell me more.",{reply_need:"brief"}),"brief");
assert.ok(lecture(draft,"ordinary",1));
assert.ok(lecture(speech,"ordinary",1));
assert.ok(!lecture(long,"detail",1));
assert.ok(!lecture('"Are we late?" "No." "Good."'.repeat(9),"ordinary",3));
assert.ok(!lecture('"I have to go."\n\n'+ "The crossing takes two hours. ".repeat(25),"ordinary",1));
assert.ok(!needsDialoguePass(draft,"Write this scene.",EMPTY_READ,"story",1));
assert.ok(!needsDialoguePass(draft,"Read the letter.",{...EMPTY_READ,consults:{source:"letter",question:""}},"do",1));
assert.ok(!lecture(corrected,"ordinary",1));
assert.ok(speechLoad(long).forecasts>=2);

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
{
  const s=fixture();
  const read=shapeRead(s,{reply_need:"detail"});
  assert.equal(read.reply_need,"detail");
  const h={turn:1,player_action:'"You decide."',present:["char_n"],action_mode:"do",
    narrator_prose:draft,summary:"Nell boards with the letter.",offscreen:[],time_label:"Day 1, 10:10",
    physical:{place:"loc_p",changes:[]},read:{...EMPTY_READ,leaving:{going:true,to:"Town",place:"loc_t",home:false}}} as typeof s.history[number];
  s.history.push(h);
  assert.ok(!writerHistory(s)[0].narrator_prose.includes("the captain of the night ferry"));
  assert.ok(forWriter(h).includes("boards"));
  assert.equal(h.narrator_prose,draft);
  assert.match(forWriter({...h,narrator_prose:draft+' “Coming aboard?”'}),/Coming aboard/);
  const transition=sceneTransition({...s,history:[{...h,present:[],summary:"Private author summary"}]});
  assert.match(transition,/goes aboard/);
  assert.doesNotMatch(transition,/Private author summary|the captain of the night ferry/);
  assert.equal(forWriter({...h,read}),draft);
  s.model_settings.voice_cards=true;
  s.characters.char_n.voice={example_lines:[speech],syntax:"Long lists of warnings",diction:"harbour words"};
  const prompt=JSON.stringify(plainNarratorMessages(s,"I wait.","do"));
  assert.ok(prompt.includes("harbour words") && !prompt.includes("the captain of the night ferry") && !prompt.includes("lists of warnings"));
  const p=s.condition.char_n.psyche;
  p.mood_set_turn=1;p.relaxation=-5;s.world.current_turn=2;
  const note=()=>dialogueDirection(s,"Your call.",EMPTY_READ,"do");
  assert.match(note(),/decide privately/);
  assert.match(note(),/Nell/);
  assert.match(note(),/toward Town/);
  s.world.context_from_turn=2;
  assert.doesNotMatch(note(),/Nell|toward Town|last advice/);
}
const original=globalThis.fetch;
try{
  for(const scenario of ["edit","detail","lost footer","unavailable","quiet","retry"]){
    const s=fixture();
    const action=scenario==="detail"?'"Tell me everything."':'"Your call."';
    const first=scenario==="quiet"?corrected:draft;
    let records=0,edits=0,streamed="",record="",model="";
    globalThis.fetch=async(_,init)=>{
      const body=JSON.parse(String(init?.body)), raw=JSON.stringify(body.messages);
      if(body.stream) {
        const response={model:"served/test",choices:[{delta:{content:first+footer},finish_reason:"stop"}]};
        return new Response("data: "+JSON.stringify(response)+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
      }
      let content="{}";
      if(raw.includes("Revise this draft once for dialogue")){
        edits++;
        model=body.model;
        if(scenario==="unavailable")return new Response("down",{status:503});
        content=corrected+(scenario==="lost footer"?"":footer);
      } else if(String(init?.body).includes("weft_diff")){
        records++;record=raw;
        content=JSON.stringify({scene_summary:"Nell boards.",elapsed_minutes:4,scene_changes:[{quote:"Nell checks the seal."}]});
      }
      return Response.json({model:"served/test",choices:[{message:{content},finish_reason:"stop"}],usage:{prompt_tokens:12,completion_tokens:45,cost:0.01}});
    };
    await runTurn(s,action,{onDelta:t=>{streamed+=t},onMeta:m=>{if("restream" in m && m.restream)streamed=""},onPhase:()=>{}},"do",
      scenario==="retry"?{proseOverride:draft+footer}:undefined);
    const last=s.history.at(-1)!;
    const expected=["edit","quiet"].includes(scenario)?corrected:draft;
    assert.equal(last.narrator_prose,expected,scenario);
    assert.equal(records,1,scenario);
    assert.equal(edits,["edit","lost footer","unavailable"].includes(scenario)?1:0,scenario);
    if(edits)assert.equal(model,"deepseek/test");
    if(scenario==="edit"){
      assert.equal(last.narrator?.requested,"deepseek/test");
      assert.equal(last.narrator?.reported,"served/test");
      assert.ok(!streamed.includes("the captain of the night ferry")&&streamed.includes("inside her coat"));
      assert.ok(!record.includes("the captain of the night ferry")&&record.includes("inside her coat"));
    }
  }
}finally{globalThis.fetch=original}
console.log("Private motives, requested detail, revision and replay passed.");
