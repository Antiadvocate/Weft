import type { Observation, SaveState, SimulatorDiff } from "./types";
import { actor, key, placeAt, real, route } from "./geography";
import { absMinutes } from "./time";
import { evidence } from "./perception";
import { unquoted, words } from "./text";

const short = (v:unknown) => typeof v==="string" ? v.trim().slice(0,180) : "";
const alive = (s:SaveState,id:string) => s.characters[id] && id!=="char_player" && !["dead","departed"].includes(s.characters[id].status ?? "");
export function silenced(s:SaveState,id:string) {
  return s.condition?.[id]?.conditions?.some(v=>words(key(v)).some(t=>["silenced","voiceless","mute","gagged"].includes(t)));
}
export function expire(s:SaveState) {
  const now=absMinutes(s.world.current_time);
  for(const c of Object.values(s.condition ?? {})) {
    for(const [value,until] of Object.entries(c.expires ?? {})) {
      if(now<until && c.conditions.includes(value)) continue;
      c.conditions=c.conditions.filter(v=>v!==value);
      delete c.condition_age?.[value];
      delete c.expires?.[value];
    }
  }
}

export function recordDetails(s:SaveState,d:SimulatorDiff,prose:string,events:Observation[],origin:string) {
  const w=s.world, now=absMinutes(w.current_time);
  for(const e of d.effects ?? []) {
    const id=actor(s,e?.char_id), c=id && s.condition[id], label=short(e?.condition);
    if(!c || !label || !Number.isFinite(e.minutes) || e.minutes<=0 || evidence(unquoted(prose),e.quote)<0) continue;
    const value=c.conditions.find(v=>key(v)===key(label)) ?? label;
    if (!c.conditions.includes(value)) c.conditions.push(value);
    (c.condition_age ??= {})[value]=w.current_turn;
    (c.expires ??= {})[value]=now+Math.ceil(e.minutes);
  }
  for(const row of d.objects ?? []) {
    const p=placeAt(w,row?.place), name=short(row?.name);
    if(!p || !name || evidence(unquoted(prose),row.quote)<0 || ![origin,w.player_location,...events.map(e=>e.place)].includes(p.id)) continue;
    const items=p.objects ??= [];
    const owner=actor(s,row.owner);
    const bag=owner ? s.condition[owner]?.inventory : undefined;
    const i=items.findIndex(v=>key(v.name)===key(name));
    const held=bag?.findIndex(v=>key(v.name)===key(name)) ?? -1;
    if(row.action==="place") {
      if (i>=0) items.splice(i,1);
      items.push({name,owner,state:short(row.state)});
      if(bag && held>=0) bag.splice(held,1);
    } else if(row.action==="consume") {
      if(bag && held>=0) bag.splice(held,1);
      else if(i>=0) items.splice(i,1);
    } else if(row.action==="take" && bag && i>=0) {
      items.splice(i,1);
      if(held<0) bag.push({name,id:"obj_"+w.current_turn+"_"+bag.length});
    }
  }
  for(const row of d.plans ?? []) {
    const id=actor(s,row?.char_id);
    if(!id || !alive(s,id) || !short(row.goal)) continue;
    const c=s.characters[id], plans=w.plans ??= {};
    if(c.held || !c.location || plans[id]?.arrive!==undefined || !placeAt(w,c.location)) continue;
    if(![origin,w.player_location].includes(c.location) && !events.some(e=>e.witnesses.includes(id))) continue;
    const destination=placeAt(w,row.destination)?.id;
    const recipient=actor(s,row.recipient);
    const rumor=w.rumors.find(r=>key(r.content)===key(row.report) && r.knowers.includes(id));
    const old=plans[id];
    plans[id]={goal:short(row.goal),suspicion:short(row.suspicion),manner:short(row.manner),
      from:c.location,destination,recipient:recipient && recipient!==id && alive(s,recipient) ? recipient : undefined,
      report:rumor?.id,due:old?.due && old.destination===destination && old.from===c.location ? old.due :
        now+Math.max(1,Number.isFinite(row.minutes) ? Math.ceil(row.minutes!) : 15)};
  }
}

export function heard(s:SaveState,id:string,content:string,charge:number) {
  const c=s.characters[id], p=c && placeAt(s.world,c.location);
  if(!p) return;
  if(charge) {
    const standing=p.standing ??= {};
    standing.char_player=Math.max(-10,Math.min(10,(standing.char_player??0)+Math.sign(charge)));
  }
  const faction=s.world.clocks?.find(f=>f.status==="running" && key(f.faction)===key(c.affiliation));
  if(!faction) return;
  const log=faction.knowledge_chain ??= [];
  const line=c.name+" at "+p.name+" learned "+content.slice(0,140);
  if(!log.includes(line))log.push(line);
  faction.knowledge_chain=log.slice(-12);
}

// Resolve departures before deliveries. A visit can fail if the intended listener left.
export function tickPrivate(s:SaveState) {
  expire(s);
  const w=s.world, now=absMinutes(w.current_time), plans=w.plans ?? {};
  let moved=false;
  for(const [id,p] of Object.entries(plans)) {
    const c=s.characters[id];
    if(!alive(s,id) || c.held || (p.arrive===undefined && p.from && p.from!==c.location) ||
      (p.arrive!==undefined && c.location!=="loc_offscene")) {delete plans[id];continue;}
    if(!p.destination || !p.from || p.due===undefined || now<p.due)continue;
    if(p.arrive===undefined) {
      const walk=route(w,p.from,p.destination,id,c.name);
      if(walk===undefined || !Number.isFinite(walk)){
        // Keep the motive, but an impossible errand must not suspend the normal schedule.
        delete p.destination; delete p.due; delete p.report; delete p.recipient;
        continue;
      }
      p.arrive=p.due+walk;
      c.location="loc_offscene";
      moved=true;
    }
    if(now>=p.arrive) {
      const dest=placeAt(w,p.destination);
      c.location=dest && Number.isFinite(route(w,p.from,dest.id,id,c.name)) ? dest.id : p.from;
      c.location_since=w.current_time;
      delete c.offscene_since;
      p.from=c.location; delete p.destination; delete p.arrive;
      moved=true;
    }
  }
  for(const [id,p] of Object.entries(plans)) {
    if(p.destination || p.due===undefined || now<p.due) continue;
    const c=s.characters[id], to=p.recipient;
    const r=w.rumors.find(r=>r.id===p.report && r.knowers.includes(id));
    if(to && r && alive(s,to) && c.location===s.characters[to].location && placeAt(w,c.location) &&
      !silenced(s,id) && !r.knowers.includes(to)) {
      r.knowers.push(to);
      (r.learned_at ??= {})[to]=now;
      (r.path ??= []).push({from:id,to,how:"told",where:c.location,turn:w.current_turn});
      const content=c.name+" told me "+r.content;
      s.memory[to]?.episodic.push({content,full_content:content,source:{told_by:id},turn:w.current_turn,importance:6,emotional_charge:"curiosity",last_accessed_turn:w.current_turn,decay_stage:0});
      heard(s,to,r.content,r.about_char==="char_player" && r.violent ? -1 : 0);
    }
    delete p.due; delete p.report; delete p.recipient;
  }
  return moved;
}

export function ground(s:SaveState, recorder=false) {
  const w=s.world, now=absMinutes(w.current_time);
  const here=w.places[w.player_location];
  const sites=real(w).filter(p=>p.site).sort((a,b)=>Number(b===here)-Number(a===here)).slice(0,20);
  const names=(id:string)=>w.places[id]?.name;
  const lines=sites.map(p=>{
    const a=p.site!;
    const objects=(p.objects??[]).slice(-8).map(o=>o.name+" "+(o.state||"")+" "+(s.characters[o.owner??""]?.name||""));
    return [p.name,a.kind,a.estimated ? "estimated" : [a.x,a.y,a.z].join(","),a.parent && "inside "+names(a.parent),
      a.door,a.owner,a.light,a.noisy && "noisy",a.links.map(names).filter(Boolean).join("/"),...objects].filter(Boolean).join(" ");
  });
  const people=(w.present??[]).map(id=>{
    const c=s.characters[id], p=w.plans?.[id];
    const times=Object.entries(s.condition?.[id]?.expires??{}).map(([k,end])=>k+" for "+(end-now)+" more minutes");
    return [c?.name,...times,silenced(s,id) && "cannot speak. Use gestures only.",
      recorder && p ? JSON.stringify(p) : p?.manner,
      !recorder && p?.destination && p.due!==undefined && p.due<=now+5 && "ready to slip away"].filter(Boolean).join(" ");
  });
  return [
    "Space in metres east, elevation, south. Doors separate rooms. Only people in reach can perceive an event. Separate each departure and arrival.",
    ...lines,...people,
    ...(w.observations??[]).filter(e=>e.turn>=Math.max(w.current_turn-3,w.context_from_turn??0) && (e.distant.length || e.witnesses.length))
      .slice(-6).map(e=>names(e.place)+" · "+e.quote.slice(0,90)+" · direct witnesses "+(e.witnesses.map(id=>s.characters[id]?.name).join(", ")||"none")+
        (e.distant.length ? ". Only a distant trace reached "+e.distant.map(id=>s.characters[id]?.name).join(", ") : "")),
    here?.standing?.char_player && "Local reputation here "+here.standing.char_player+" on a scale of minus ten to ten.",
    recorder ? "Keep private plans separate from public speech. Record a goal and any suspicion, outward manner, delay in minutes, destination and intended recipient. For a private report copy only an exact rumor the sender knows. Omit unchanged plans." :
    "Let people protect their interests quietly. A witness to unfamiliar power can take cover, seek help privately or keep working under pressure. Use their culture and experience. A rebuff ends that line of questioning. Show only observable choices. Leave motives, plans and destinations unspoken unless revealing them helps that person. Let time, work and consequences move the scene on."
  ].filter(Boolean).join("\n");
}
