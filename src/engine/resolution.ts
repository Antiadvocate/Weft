import { ground } from "./autonomy";
import { physicalContext, recordingChecks } from "./physical";
/** A proposal from the writer or recorder is never by itself a change of scene.
 * These checks run on the final prose and the state from BEFORE the change. */
import type { SaveState, SimulatorDiff, WorldBible, ConsequenceEvent } from "./types";
import { collapseSpaces, unquoted, hasWords, words, paragraphs } from "./text";

export function worldLaws(b?: Partial<WorldBible>): string {
  if (!b) return "";
  const lines = [b.absent, b.forbidden, b.magic_rules, b.cultures_and_languages].filter(Boolean);
  return lines.length ? [
    b.god_mode ? "These rules describe the ordinary world, while God mode allows the player's declared acts and their consequences to override them." :
    "World rules apply to every person, crowd, title, example, memory and background event. Follow explicit exceptions for visitors. Ignore conflicting incidental details on older cards.",
    ...lines
  ].join("\n") : "";
}

const key = (v:unknown) => typeof v === "string" ? collapseSpaces(v).trim().toLowerCase() : "";
function attested(prose:string, quote:unknown):boolean {
  const q = key(quote);
  return q.length >= 6 && key(unquoted(prose)).includes(q);
}

export function living(s:SaveState, id:string):boolean {
  const c=s.characters?.[id];
  return !!c && c.status!=="dead" && c.status!=="departed";
}

/** A role such as "silver seller" is a valid temporary identity. Never round
 * an ambiguous title down to the first person with the same first word. */
export function exactActor(s:SaveState, ref:unknown):string|undefined {
  if(typeof ref==="string" && Object.hasOwn(s.characters,ref))return ref;
  const label=key(ref);
  if (!label) return;
  const title=(v:unknown)=>key(v).startsWith("the ") ? key(v).slice(4) : key(v);
  const roster=Object.entries(s.characters);
  const named=roster.filter(([,c])=>title(c.name)===title(label));
  if(named.length) return named.length===1 ? named[0][0] : undefined;
  // A job title attached to someone in another city is not evidence that the
  // next person doing that job is them. Physical presence outranks a nickname.
  const matches=roster.filter(([id,c])=>s.world.present.includes(id) &&
    c.aliases?.some(a=>title(a)===title(label)));
  return matches.length===1 ? matches[0][0] : undefined;
}

/** Death ends agency. The person may still be the cause of future events.
 * Only an explicit prerequisite can invalidate a scheduled event. */
export function enforceWorld(s:SaveState):void {
  const gone=new Set<string>();
  for (const [id,c] of Object.entries(s.characters ?? {})) {
    if (id==="char_player" || living(s,id)) continue;
    gone.add(id);
    c.tracked=false;
    c.drive=undefined;
    c.drive_queue=[];
  }
  if (gone.size) {
    s.world.present=(s.world.present ?? []).filter(id=>!gone.has(id));
    for (const p of Object.values(s.world.places ?? {})) {
      if (Array.isArray(p.contains)) p.contains=p.contains.filter(id=>!gone.has(id));
    }
  }
  for (const e of s.world.consequences ?? []) {
    if(e.status==="pending" && e.requires_actor && gone.has(e.requires_actor)){
      e.status="cancelled";
      e.resolution={turn:s.world.current_turn,reason:"The required actor is no longer available."};
    }
  }
}

export function resolveTravel(s:SaveState, diff:SimulatorDiff, prose:string, shifts:string[]) {
  const read=s.action_read?.turn===s.world.current_turn ? s.action_read : undefined;
  if(read?.mode==="story") return;
  const origin=s.world.player_location;
  const name=s.world.places[origin]?.name;
  if(!name)return;
  const moving=read?.read?.leaving?.going || attested(prose,diff.travel_quote);
  const destination=diff.player_location || diff.locations?.find(l=>l.char_id==="char_player")?.place;
  if (moving)return;
  if(diff.locations)diff.locations=diff.locations.filter(l=>l.char_id!=="char_player");
  if(!destination || key(destination)===key(name) || destination===origin)return;
  // Keep the room together. In particular, declining an NPC's move while
  // accepting the identical player move would replace everyone in the scene.
  const samePlace=(ref:string)=>key(s.world.places[ref]?.name ?? ref)===key(s.world.places[destination]?.name ?? destination);
  diff.player_location=undefined;
  diff.locations=(diff.locations ?? []).filter(l=>l.char_id!=="char_player" &&
    !(s.world.present.includes(l.char_id) && samePlace(l.place)));
  shifts.push("The scene stayed at "+name+" because no travel was shown.");
}

/** A shortened title can refer back to one person in this room. Never use
 * this for offstage lookups, proper names or two interchangeable guards. */
export function sceneActor(s:SaveState, name:string, actor?:string) {
  const exact=exactActor(s,name);
  if(exact)return exact;
  const present=s.world.present.filter(id=>id!=="char_player" && living(s,id));
  const parts=(v:string)=>words(key(v)).filter(w=>w!=="the");
  const title=parts(name);
  if(title.length<2)return actor && present.includes(actor) ? actor : undefined;
  const matching=present.filter(id=>{
    const label=parts(s.characters[id].name);
    if(label.length<=title.length || label.at(-1)!==title.at(-1))return false;
    return title.every(w=>label.includes(w));
  });
  if (matching.length === 1) return matching[0];
  if (actor && (matching.length ? matching : present).includes(actor)) return actor;
}

/** The reader sometimes describes a dangerous act correctly in did and
 * leaves every optional tag empty. Give the narrator a second source of
 * evidence, including injuries still being treated in the current scene. */
export function immediateStakes(s:SaveState):string {
  const read=s.action_read?.turn===s.world.current_turn && s.action_read.mode!=="think" ? s.action_read.read : undefined;
  const witnesses=s.world.present.filter(id=>living(s,id));
  const current=witnesses.flatMap(id=>{
    const c=s.condition?.[id];
    const injuries=(c?.injuries??[]).filter(i=>i.turn!==undefined && i.turn>=s.world.current_turn-3);
    const shaken=(c?.psyche?.relaxation??0)<=-6;
    if(!injuries.length && !shaken)return [];
    return [s.characters[id].name+" — "+[...injuries.map(i=>i.functional_impact||i.type),shaken ? c.psyche.mood : ""].filter(Boolean).join(", ")];
  });
  const urgent=read?.register?.dangerous || read?.harms?.length || read?.threatens?.length || current.length;
  if(!urgent && !read?.did && !read?.shows_power)return "";
  return [
    read?.did ? "Visible action: "+read.did : "",
    ...current,
    "Judge the physical stakes from the act itself even when it accompanies a question. Preserve changes to bodies and objects until something changes them again.",
    urgent ? "If anyone is still in danger, let that interrupt routine duties, social rituals and unfinished questions. Show what each witness actually manages to do with the time and options available. Someone can seek cover, help, flee, comply or resist for a concrete reason. Carry that response into the next moment. Advance a consequence before returning to ordinary conversation." : "If this act changes what is safe or possible, let the witnesses change their plans on the page before resuming ordinary business."
  ].filter(Boolean).join("\n");
}

export function sceneContract(s:SaveState, due?:ConsequenceEvent):string {
  const room=s.world.places[s.world.player_location]?.name;
  const names=s.world.present.map(id=>s.characters[id]?.name).filter(Boolean);
  const read=s.action_read?.turn===s.world.current_turn ? s.action_read.read : undefined;
  return [
    physicalContext(s), ground(s),
    room ? "Continue at "+room+(names.length ? " with "+names.join(", ") : "")+". Keep that exact place in the scene line until someone actually moves." : "",
    s.world_bible?.absent ? "Check every background detail against what cannot exist here, even when an earlier scene or character card got it wrong." : "",
    "Give a new speaker who offers help, takes action or suffers a lasting consequence a distinct name or role in new=, even if they never introduce themselves. Keep each person's actions with them.",
    "When a dangerous or inexplicable act happens, let each witness respond to the immediate risk according to what they know and want. Interrupt ordinary business when safety or understanding comes first. A single reaction need not become a permanent trait.",
    !s.world_bible?.god_mode && (read?.shows_power || read?.harms?.length) ? "Show the immediate physical result and how it changes the choices of people who can see it. Respect the world's limits and any cost or visible trace of using power." : "",
    due ? "A scheduled event is due if still possible. Show what actually happens or what prevents it. People elsewhere only learn of it through a believable channel. "+due.description : ""
  ].filter(Boolean).join("\n");
}

export function recordingContract(s:SaveState, due?:ConsequenceEvent):string {
  const pending=(s.world.consequences ?? []).filter(e=>e.status==="pending" && e.id!==due?.id).slice(-12);
  if(due)pending.unshift(due);
  return [
    worldLaws(s.world_bible),
    recordingChecks(s), ground(s,true),
    "Separate changes of place and audience in incidents, in order. Copy short exact quotes. Choose sight, speech, shout, landmark for a large visible change, or private with recipient. For danger or a show of power set act to danger or power and link the matching canon_add line in canon. Anchor each memory to a quote from its incident. Record companions only with a quote naming them moving with the player. A sound alone is never a new person.",
    "Give new_places and sites for a discovery or changed access. Use absolute coordinates in metres and links to adjacent places. Set kind to open, road, building, hill, water or room. Give a room its parent, door open, closed or locked, owner, light dark or lit, noisy if needed. Include an exact prose quote. Record timed conditions in effects with the same label as condition_add. For objects use place, consume or take with the exact inventory name and owner id. Omit empty arrays.",
    "Write a compact change record. Put scene_summary, elapsed_minutes, physical changes, deaths and event outcomes first. Omit empty fields, examples, unchanged data and speculative details. Limit memories to one short new fact per witness.",
    (s.world_bible?.god_mode ? "Apply world rules only outside the declared effect of the player's powers. " : "Check even incidental people and objects against world rules. ") + "When you find a violation, quote it in prose_check.impossible with the reason. For a change of the player's location give travel_quote, the exact prose showing the move. A more precise name for the same room is no move.",
    "Give each new speaker or victim a scene_roles entry with name (the exact role used in narration), quote (the sentence placing them here) and optional goal. Reuse the role for dialogue, drives and exits. Never borrow another person's id. A single reaction is not a lasting trait. For unexplained events give unexplained.what and only actual witnesses.",
    "Use actor_id for a known person even when the wording of a role changes. Give the stated age when known. Set at_end true only for someone physically with the player at the end, with a supporting quote from the final scene. Omit people merely mentioned. Keep a living person who runs an errand alive. An ongoing injury is the same wound unless there was a second injury.",
    "On consequences_new, requires_actor names the person who must personally act. source_char only caused the event. For pending events return event_outcomes with id, outcome (occurred or cancelled), and quote copied from the prose showing completion or impossibility. An intention or reminder leaves it pending.",
    ...pending.map(e=>e.id+" "+(e.id===due?.id?"due":"pending")+" "+e.description)
  ].join("\n");
}

/** An event is acknowledged exactly once, against the final accepted prose.
 * Only the due event may fire. Earlier events can be invalidated by this turn. */
export function resolveEvents(s:SaveState, diff:Pick<SimulatorDiff,"event_outcomes">, prose:string, due?:ConsequenceEvent) {
  if(!Array.isArray(diff.event_outcomes))return;
  for(const row of diff.event_outcomes){
    if(!row?.id || !attested(prose,row.quote))continue;
    const e=s.world.consequences.find(x=>x.id===row.id && x.status==="pending");
    if(!e)continue;
    if(row.outcome==="cancelled") e.status="cancelled";
    else if(row.outcome==="occurred" && due?.id===e.id) e.status="fired";
    else continue;
    e.resolution={turn:s.world.current_turn,reason:row.quote.slice(0,300)};
  }
}

export function attestedRoles(diff:SimulatorDiff,prose:string) {
  if(!Array.isArray(diff.scene_roles))return [];
  return diff.scene_roles.filter(r=>r && typeof r.name==="string" && key(r.name).length>=3 &&
    r.name.length<=80 && attested(prose,r.quote) && hasWords(key(r.quote),key(r.name)))
    .slice(0,8).map(r=>({name:r.name.trim(),quote:r.quote.slice(0,300),
      actor_id:typeof r.actor_id==="string" ? r.actor_id : undefined,
      age:typeof r.age==="number" && r.age>=0 && r.age<=200 ? r.age : undefined,
      atEnd:r.at_end===true && attested(paragraphs(prose).slice(-2).join(" "),r.quote),
      goal:typeof r.goal==="string" ? r.goal.trim().slice(0,180) : ""}));
}

/** A montage can settle several events at once. An unmentioned deadline
 * remains in the live queue, even after a skip of several years. */
export function skippedEvents(s:SaveState, descriptions:string[]) {
  const due=s.world.consequences.filter(e=>e.status==="pending" && descriptions.includes(e.description));
  return {
    instruction:due.length ? "For each event actually resolved in the passage, return event_outcomes with id, outcome (occurred or cancelled) and the exact supporting quote from your passage. Leave anything still pending out.\n"+
      due.map(e=>e.id+" "+e.description).join("\n") : "",
    settle(prose:string,outcomes:SimulatorDiff["event_outcomes"]){
      if(!Array.isArray(outcomes))return;
      for(const e of due)resolveEvents(s,{event_outcomes:outcomes.filter(row=>row?.id===e.id)},prose,e);
    }
  };
}
