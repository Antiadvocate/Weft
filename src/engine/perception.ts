import type { Incident, Observation, SaveState, SimulatorDiff } from "./types";
import { actor, key, perceive, placeAt, setSite, survey } from "./geography";
import { absMinutes } from "./time";
import { collapseSpaces, paragraphs, unquoted, words } from "./text";

export function evidence(prose:string, q:unknown) {
  const quote = collapseSpaces(key(q));
  return quote.length >= 6 && quote.length <= 350 ? collapseSpaces(key(prose)).indexOf(quote) : -1;
}

export function noiseOnly(name:string) {
  const tokens = words(key(name));
  return ["a","an","the","some"].includes(tokens[0]) &&
    ["voice","footsteps","whisper","sound","shout","scream","silhouette","shadow"].includes(tokens.at(-1) ?? "");
}
export function boundary(diff:SimulatorDiff, prose:string) {
  const at = evidence(prose,diff.travel_quote);
  if (at >= 0) return at;
  const end = paragraphs(prose).at(-1);
  return end ? collapseSpaces(key(prose)).lastIndexOf(collapseSpaces(key(end))) : Infinity;
}

export function separateTravellers(s:SaveState,d:SimulatorDiff,prose:string,
    original:SimulatorDiff["locations"] = [], closing = new Set<string>()) {
  const w = s.world, dest = d.player_location;
  if (!dest || placeAt(w,dest)?.id === w.player_location) return;
  const same = (ref:string) => key(ref) === key(dest) || !!placeAt(w,dest) && placeAt(w,ref) === placeAt(w,dest);
  const moves = d.locations ??= [];
  for (let i=moves.length-1;i>=0;i--) if(moves[i].char_id==="char_player")moves.splice(i,1);
  for (const id of w.present) {
    const c = s.characters[id];
    if (!c || id === "char_player") continue;
    const handles=words(key(c.name)).filter(t=>t.length>=2 && !["the","an"].includes(t) &&
      !w.present.some(other=>other!==id && words(key(s.characters[other]?.name)).includes(t)));
    const named = (q?:string) => evidence(unquoted(prose),q)>=0 &&
      (key(q).includes(key(c.name)) || words(key(q)).some(t=>handles.includes(t)));
    const rows = [...original,...moves].filter(m=>actor(s,m.char_id)===id && named(m.said));
    const other = rows.find(m=>!same(m.place) && (placeAt(w,m.place) || d.new_places?.some(p=>key(p.name)===key(m.place))));
    const escort = d.companions?.find(r=>actor(s,r?.char_id)===id && named(r.quote));
    const arrival = rows.find(m=>same(m.place) && evidence(prose,m.said)>=boundary(d,prose) &&
      (key(m.said).includes(key(placeAt(w,dest)?.name ?? dest)) || closing.has(id)));
    for(let i=moves.length-1;i>=0;i--) if(actor(s,moves[i].char_id)===id) moves.splice(i,1);
    if (other) moves.push({...other,char_id:id});
    else if (escort || arrival) {
      const quote=escort?.quote ?? arrival?.said;
      if (!escort && quote) (d.companions ??= []).push({char_id:id,quote});
      moves.push({char_id:id,place:dest,said:quote});
      continue;
    }
    closing.delete(id);
  }
}

export function locateSites(s:SaveState,d:SimulatorDiff,prose:string) {
  const w = s.world;
  for (const row of d.sites ?? []) {
    if (!row || evidence(unquoted(prose),row.quote)<0) continue;
    const p = placeAt(w,row.place);
    if (!p) continue;
    const input = {...row};
    if (p.site && !p.site.estimated) {
      delete input.x; delete input.z; delete input.y; delete input.parent; delete input.links;
    }
    setSite(w,p.id,input);
  }
  survey(w);
}

export function observe(s:SaveState,d:SimulatorDiff,prose:string,origin:string,start:Map<string,string|undefined>) {
  const w=s.world, dest=w.player_location, cut=boundary(d,prose);
  const rows:Observation[]=[];
  const offset = (r:Incident)=>evidence(prose,r?.quote);
  const minute=absMinutes(w.current_time);
  for (const e of (d.incidents ?? []).filter(e=>offset(e)>=0).sort((a,b)=>offset(a)-offset(b)).slice(0,16)) {
    const place=placeAt(w,e.place)?.id;
    if (!place || !["sight","speech","shout","landmark","private"].includes(e.sense)) continue;
    const at=offset(e);
    if (origin!==dest && ((place===origin && at>cut) || (place===dest && at<cut && evidence(prose,d.travel_quote)>=0))) continue;
    const witnesses:string[]=[], distant:string[]=[];
    for (const [id,c] of Object.entries(s.characters)) {
      if (id==="char_player" || c.status==="dead" || c.status==="departed") continue;
      const before=start.get(id);
      const mv=d.locations?.find(m=>actor(s,m.char_id)===id);
      const moved=evidence(prose,mv?.said);
      const when=moved>=0 ? moved : origin!==dest ? cut : Infinity;
      const loc=before && at<when ? before : c.location;
      if (!loc) continue;
      const level=e.sense==="private" ? (loc===place && actor(s,e.recipient)===id ? "near" : undefined)
        : perceive(w,place,loc,e.sense);
      if(level==="near") witnesses.push(id);
      if(level==="far") distant.push(id);
    }
    rows.push({turn:w.current_turn,minute,place,quote:e.quote,sense:e.sense,act:e.act,recipient:actor(s,e.recipient),
      canon:typeof e.canon==="string" ? e.canon.slice(0,260) : undefined,witnesses,distant});
  }
  w.observations=[...(w.observations ?? []),...rows].slice(-100);
  const full=(id:string)=>id==="char_player" || (origin===dest || start.get(id)===origin && s.characters[id]?.location===dest)
    && rows.every(r=>r.witnesses.includes(id));
  const allowed=(ref:string,q?:string)=>{
    const id=actor(s,ref);
    if (!id) return false;
    if (full(id)) return true;
    const pos=evidence(prose,q);
    if (pos<0) return false;
    const matches=rows.filter(r=>pos>=offset(r) && pos<offset(r)+r.quote.length || offset(r)>=pos && offset(r)<pos+String(q).length);
    if(matches.length) return matches.every(r=>r.witnesses.includes(id));
    if(rows.length || origin===dest) return false;
    return pos<cut ? start.get(id)===origin : s.characters[id].location===dest;
  };
  if(origin!==dest || rows.length) {
    d.memories=(d.memories??[]).filter(m=>allowed(m.char_id,m.anchor));
    d.facts_learned=(d.facts_learned??[]).filter(m=>allowed(m.char_id,m.quote));
    d.rumors_new=(d.rumors_new??[]).filter(m=>allowed(m.origin_char,m.content));
    const local=(ref:string)=> {
      const id=actor(s,ref);
      return id==="char_player" || !!id && (rows.length ? rows.some(r=>r.witnesses.includes(id)) : start.get(id)===origin || s.characters[id]?.location===dest);
    };
    d.psyche=(d.psyche??[]).filter(m=>local(m.char_id));
    d.edges=(d.edges??[]).filter(m=>local(m.from));
  }
  // A distant observer gets a sensory trace only. Never copy the event or its cause.
  const seen=new Set<string>();
  for (const r of rows) for(const id of r.distant) {
    if(seen.has(id) || !s.memory[id]) continue;
    seen.add(id);
    const content=(r.sense==="shout" ? "I heard shouting from " : "I saw a large change in the distance at ")+w.places[r.place].name+". I couldn't tell who was responsible.";
    s.memory[id].episodic.push({turn:w.current_turn,content,full_content:content,importance:5,emotional_charge:"uncertainty",decay_stage:0,last_accessed_turn:w.current_turn});
  }
  return rows;
}
