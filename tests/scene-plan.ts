import assert from "node:assert/strict";
import {scenePlan} from "../src/engine/scenePlan";
import {newSave,registerCharacter} from "../src/engine/state";
import {EMPTY_READ,setRead} from "../src/engine/actionread";
import {runTurn} from "../src/engine/turn";
import {POWER_RULE} from "../src/engine/power";
import {plainNarratorMessages} from "../src/engine/plain";
import type {WorldBible} from "../src/engine/types";

function setup(){
  const s=newSave("Ferry",{name:"Coast",era:"Modern",magic_rules:"None",
    difficulty_profile:{lethality:"medium",friction_density:"balanced",antagonist_aggression:"active",protagonist_competence:"average"}} as WorldBible);
  s.world.places.p={id:"p",name:"Pier",description_facts:"Pier",contains:[]};
  s.world.player_location="p";
  for(const [character_id,name] of [["char_player","Lee"],["char_n","Nell"],["char_a","Al"]]){
    registerCharacter(s,{name,character_id,age:31,location:"p"});
  }
  s.world.present=["char_n","char_a"];
  s.characters.char_n.current_goal="Find a berth for the crossing.";
  s.characters.char_a.background="A private affair on the mainland";
  s.world.canon=["The missing purse is behind the stove."];
  s.world.canon_meta={"the missing purse is behind the stove.":{turn:1,witnesses:["char_other"]}};
  Object.assign(s.model_settings,{narrator_model:"test/narrator",simulator_model:"sim/test"});
  return s;
}
const question="Where is the ferry?";
const action={mode:"say" as const,action:question,read:{...EMPTY_READ,addresses:["char_n"],said:[question]},speaking:true,
  directed:true,beat:{kind:"agent" as const,goal:"Fetch a rake",ref:"Al"}};
const world=setup();
const reply=scenePlan(world,action);
assert.equal(reply.listener,"char_n");
assert.doesNotMatch(reply.cue,/Fetch a rake/);
const danger=scenePlan(world,{...action,mode:"do",read:{...action.read,register:{...EMPTY_READ.register,dangerous:true}},
  trip:{toName:"Town",said:"Let's go"},forced:true});
assert.equal(danger.kind,"danger");
assert.doesNotMatch(danger.cue,/Town|Fetch a rake/);
assert.equal(scenePlan(world,{...action,mode:"think"}).kind,"private");
assert.equal(scenePlan(world,{...action,mode:"story"}).kind,"authored");
assert.equal(scenePlan(world,{...action,mode:"do",hasEffect:true}).kind,"effect");
assert.equal(scenePlan(world,{...action,read:{...action.read,reply_need:"detail"}}).tokens,5000);
assert.equal(scenePlan(world,{...action,mode:"do",speaking:false,waiting:true}).kind,"opportunity");

(globalThis as any).localStorage={getItem:(k:string)=>k==="weft-openrouter-key"?"sk-test":null,setItem(){},removeItem(){}};
(globalThis as any).location={origin:"http://localhost",href:"http://localhost/"};
const original=globalThis.fetch;
try{
  for(const style of ["plain","directed"] as const)for(const transport of ["digest","chatlog"] as const){
    const s=setup();
    s.model_settings.narrator_style=style;
    s.model_settings.context_mode=transport;
    s.context_anchor={turn:s.world.current_turn,cast_sig:"old",digest:"stale roster"};
    setRead(s,question,action.read,"say");
    let request="",calls=0;
    globalThis.fetch=async(_,init)=>{
      const b=JSON.parse(String(init?.body));
      if (b.stream){
        calls++;
        assert.equal(b.max_tokens,1600);
        request=b.messages.map((m:{content:string})=>m.content).join("\n");
        const content='Nell nods toward the west pier. “Just there.”\n\n<<<SCENE place="Pier" here="Nell, Al" entered="" left="" new="" alias="">>>';
        return new Response("data: "+JSON.stringify({model:b.model,choices:[{delta:{content},finish_reason:"stop"}]})+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
      }
      const content=JSON.stringify({scene_summary:"Nell points out the boat.",elapsed_minutes:1});
      return Response.json({model:b.model,choices:[{message:{content},finish_reason:"stop"}],usage:{prompt_tokens:1,completion_tokens:3}});
    };
    await runTurn(s,question,{onPhase(){},onDelta(){},onMeta(){}},"say");
    assert.equal(calls,1);
    assert.ok(request.length<6500,style+" "+transport+" "+request.length);
    assert.equal(request.split(question).length,2);
    assert.equal(request.split("<<<SCENE").length,2);
    assert.match(request,/Give Nell the reply/);
    assert.match(request,/Nell, Al/);
    assert.doesNotMatch(request,/stale roster|A private affair|missing purse|DIRECTION ===|GOD MODE|AND THESE HAVE TO SHOW/);
    assert.equal(s.history.at(-1)?.directive,"exchange");
    s.world_bible.god_mode=true;
    const physical=JSON.stringify(plainNarratorMessages(s,"I turn the gate to glass.","do"));
    assert.ok(physical.includes(POWER_RULE));
    assert.ok(!physical.includes("Magic: None"));
    s.world_bible.god_mode=false;
    assert.ok(!JSON.stringify(plainNarratorMessages(s,"I wait.","do")).includes(POWER_RULE));
  }
}finally{globalThis.fetch=original}
console.log("Shared scene priorities, privacy, current state and request sizes passed.");
