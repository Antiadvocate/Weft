import { forWriter } from "./dialogue";
import type { ActionRead } from "./actionread";
import { collapseSpaces, paragraphs, words as splitWords, hasWords } from "./text";
import type { ActionMode, SaveState, SimulatorDiff, TurnHistoryEntry } from "./types";
import { outwardOnly } from "./interior";
import { contextHistory } from "./context";

type Person = SaveState["characters"][string];
type Scene = Pick<SaveState,"history"|"world">;

// Keep this on the turn. Undoing a turn, changing scenes or clearing the log
// must take the conversation counter back with it.
export interface Exchange {
  place: string;
  cast: string[];
  changed: boolean;
}

export function exchange(mode:ActionMode, said:boolean, cast:string[], place:string, diff:SimulatorDiff):Exchange|undefined {
  if (!cast.length || !(mode==="say" || (mode==="do" && said))) return;
  // Ordinary memories, small mood changes and questions aren't outcomes.
  const changed = [diff.canon_add,diff.consequences_new,diff.new_characters,diff.stances]
    .some(rows=>Array.isArray(rows) && rows.length>0) ||
    (Array.isArray(diff.clocks_advance) && diff.clocks_advance.some(c=>c?.segments>0)) ||
    (Array.isArray(diff.drives_update) && diff.drives_update.some(d=>cast.includes(d?.char_id) && (d?.progress ?? 0)>0));
  return {place,cast:[...cast],changed};
}

export function conversationPace(s: Scene, after = -1) {
  const {present,player_location,context_from_turn}=s.world;
  let turns=0,idle=0,unbroken=true;
  for (let i=s.history.length-1;i>=0 && turns<5;i--) {
    const h=s.history[i], e=h.exchange;
    if (h.turn<=after || h.turn<(context_from_turn ?? 0) || !e || e.place!==player_location ||
        e.cast.length!==present.length || !present.every(id=>e.cast.includes(id))) break;
    turns++;
    if(e.changed)unbroken=false;
    if(unbroken)idle++;
  }
  return {turns,idle,ready:idle>=3 || turns>=5};
}

// Send a normal action. Story mode would make a direction binding world canon.
export const ACT_NOW = "I wait to see what they do next.";

export function conversationCue(s:Scene,mode:ActionMode,spoken:boolean,action="") {
  if(mode==="do" && action===ACT_NOW) return "Let the people here take the next step on their own, acting on an existing goal. Show what they accomplish before the player needs to decide anything. Waiting leaves all unanswered offers open.";
  if (mode!=="say" && !(mode==="do" && spoken)) return "";
  const {turns,idle}=conversationPace(s);
  if (idle<2 && turns<4) return "";
  return "Give the answer room, then let someone act on an existing goal. Show what changes here and now. If they have an answer, follow through on it. If they still need the player, leave one concrete decision there. They can also finish their business and leave, without repeating an answered question or inventing a crisis.";
}

export const CONVERSATION_STYLE = "A personal scene can take two short paragraphs or more, with room for a real answer, a reaction and something happening. Let people talk at length when they have something to tell. In ordinary conversation give a speaker one immediate purpose, let them finish it, then let them get on with what they were doing. Keep motives and next steps private unless telling someone serves a purpose. When someone leaves, let them leave. Let a choice reveal what mattered to them, without explaining the choice afterward. Advice needs a reason, and once is usually enough. Leave the player's motives, choices and next move to the player. Name an obvious feeling plainly and save emphasis for what matters. Use objects when needed and leave out symbolic reminders, repeated gestures and dramatic cutaways. People act on what they witnessed, learned or believe, sometimes wrongly. They can know what they intend without knowing why they want it. Let trust develop over several scenes and stop where the player decides.";

// Preserve private entries in the save and on the page. Only the public part of
// an old action belongs in an example of what the player said to this audience.
export function heard(h:TurnHistoryEntry) {
  if (h.action_mode==="think" || h.action_mode==="story") return "";
  if(h.action_mode!=="say" && h.read?.thought?.trim() && !h.read.did?.trim() && !h.read.said?.length)return "";
  return outwardOnly(h.player_action,h.action_mode==="say" ? undefined : h.read);
}

export function witnessed(h:TurnHistoryEntry, cast:string[]) {
  return cast.every(id=>(!h.present || h.present.includes(id)) &&
    (!h.full_witnesses || h.full_witnesses.includes(id)));
}

export function writerHistory(state:SaveState, rows=contextHistory(state)) {
  return replayHistory(state,rows).map(h=>({...h,narrator_prose:forWriter(h)}));
}

export function replayHistory(state:SaveState, rows=contextHistory(state)) {
  const seen=new Set<string>();
  const replies=new Set<string>();
  const actions=new Set<string>();
  const result:TurnHistoryEntry[]=[];
  for(let i=rows.length-1;i>=0;i--){
    const h=rows[i];
    if (h.action_mode==="think" || h.faults?.refused || !witnessed(h,state.world?.present ?? [])) continue;
    const player_action=heard(h);
    const draft=h.narrator_prose_read || h.narrator_prose;
    const whole=collapseSpaces(draft).toLowerCase();
    if(whole.length>=45 && replies.has(whole)){
      // A new player instruction can matter even when the narrator repeats itself.
      if(player_action && !actions.has(player_action)) {
        actions.add(player_action);
        result.push({...h,player_action,narrator_prose:"",narrator_prose_read:undefined,summary:""});
      }
      continue;
    }
    replies.add(whole);
    actions.add(player_action);
    const prose=paragraphs(draft).filter(paragraph=>{
      const key=collapseSpaces(paragraph.toLowerCase());
      if (key.length<45) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).join("\n\n");
    if (!prose.trim() && h.narrator_prose?.trim()) continue;
    // Summaries can paraphrase the hidden part of a mixed action.
    const summary=player_action!==h.player_action ? prose.slice(0,220) : h.summary;
    result.push({...h,player_action,summary,narrator_prose:prose,narrator_prose_read:undefined});
  }
  return result.reverse();
}

const tokens=(s:string)=>splitWords(s.toLowerCase()).filter(x=>x.length>=4 && !["tell","what","this","that","about","with","have","your","would","they","from","when","their","like"].includes(x));

// Bring up an unprompted subject at an opening. After that the player or
// the current goal should give the writer a reason to reach for it again.
export function subjects(c:Person, query:string, recent:string) {
  const words=new Set(tokens([query,c.drive?.goal,c.current_goal].filter(Boolean).join(" ")));
  const broad=["hobbies","interests","skills","free time","for fun","about yourself","good at"].some(x=>hasWords(query.toLowerCase(),x));
  const rank=(text:string)=>tokens(text).filter(w=>words.has(w)).length;
  const pick=(texts:string[])=>texts.filter(t=>rank(t) || broad || !recent)
    .sort((a,b)=>rank(b)-rank(a)).slice(0,broad ? 3 : !recent ? 2 : 1);
  return {texture:pick(c.texture ?? []),skills:pick(Object.entries(c.skills ?? {}).map(([k,v])=>v ? k+" — "+v : k))};
}

// The profile stays on its owner's card. It is never promoted to a fact,
// spoken line, automatic agreement or instruction to the player.
export function privatePreferences(c:Person,query:string) {
  if (!(c.age>=18)) return "";
  const list=Array.isArray(c.preferences) ? c.preferences.filter(x=>typeof x==="string" && x.trim()) : [];
  if (typeof c.taste==="string" && c.taste.trim()) list.push(c.taste.trim());
  if(!list.length)return "";
  const words=new Set(tokens(query));
  const relevant=list.filter(x=>tokens(x).some(w=>words.has(w)));
  const focus=relevant.length ? relevant : list;
  return focus.slice(0,3).map(x=>x.slice(0,240)).join(", ");
}

export function preferenceNote(state:SaveState, query:string, forActor?:string) {
  const ids=state.world.present ?? [];
  if (!(state.characters.char_player?.age>=18) || ids.some(id=>!(state.characters[id]?.age>=18))) return "";
  const lines=ids.filter(id=>id!=="char_player" && (!forActor || id===forActor)).map(id=>{
    const c=state.characters[id];
    const interests=privatePreferences(c,query);
    return interests ? c.name+" privately enjoys "+interests+"." : "";
  }).filter(Boolean);
  if(!lines.length)return "";
  return "Keep these preferences private to each person, letting them influence what they notice, initiate, hesitate over or turn down where that fits. Respect boundaries and trust, since a preference gives no permission and can remain unspoken or irrelevant this turn.\n"+lines.join("\n");
}

/** The narrator needs the transition even when someone new enters. Keep this
 * separate from shared speech samples and per-character recall. No raw actions,
 * thoughts, author directions, private summaries or earlier cleared history. */
export function sceneTransition(s:SaveState):string {
  const cast=s.world.present ?? [];
  const rows=contextHistory(s).slice(-3).filter(h=>!witnessed(h,cast) &&
    h.action_mode!=="think" && h.action_mode!=="story" && !h.faults?.refused &&
    !h.read?.thought && h.narrator_prose?.trim());
  if (!rows.length) return "";
  return ["Recent scenes for the narrator alone. Each scene lists only people who could follow the whole scene. Use individual memories for partial witnesses. New arrivals can see the aftermath but know nothing else unless someone tells them.",
    ...rows.map(h=>{
      const names=(h.full_witnesses ?? h.present ?? []).map(id=>s.characters[id]?.name).filter(Boolean);
      return "Turn "+h.turn+", with "+(names.join(", ") || "the player alone")+"\n"+
        forWriter({...h,summary:""}).slice(-1200);
    })].join("\n");
}

/** Did the player just say, in whatever words, that they have already answered this? */
export function playerSaysAnswered(read: ActionRead | unknown): boolean {
  // as the small model read the turn; a bare string carries no reading
  return typeof read === "object" && read !== null && !!(read as ActionRead).already_answered;
}

/**
 * WHO "I" AND "YOU" POINT AT INSIDE THE PLAYER'S SPEECH.
 *
 * The channel note below is thorough about WHICH channel a span belongs to and says nothing about
 * whose mouth its pronouns are anchored in. A player typed, aloud, that he was not a fan of the dish
 * himself but thought his companion would enjoy it since she had never had it — and she answered
 * that he kept saying HE had never had it, and then pushed it away. The referents were swapped, and
 * the character spent her turn arguing with a line nobody spoke and catching the player in a
 * contradiction he had not made.
 *
 * It is not a hard inference; nothing had ever stated it. Every pass that reads the player's raw
 * input needs it, and the intent pass most of all, because it runs on the cheap model and its output
 * is the stance the narrator then plays.
 */
export function deixisNote(addressee?: string): string {
  return `Inside anything the player says in quotes, the pronouns belong to the player: I, me, my, mine and myself mean the player, and you and your mean the person the player is talking to${addressee ? `, which right now is ${addressee}` : ""}, so you and your never mean the player. Work out who each pronoun refers to that way before anyone reacts, because if a character answers as though the player said something about themselves that they actually said about the listener, it puts words in the player's mouth that they never said.`;
}
