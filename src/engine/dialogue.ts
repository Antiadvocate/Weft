import type { ActionRead } from "./actionread";
import type { ActionMode, SaveState, TurnHistoryEntry } from "./types";
import { clipText, collapseSpaces, hasWords, quotedLines, splitSentencesOutsideQuotes, unquoted, words } from "./text";
import { contextHistory } from "./context";

export type ReplyNeed = "ordinary" | "detail" | "act" | "delegate" | "brief";

export function replyNeed(action:string, read?:Partial<ActionRead>):ReplyNeed {
  if (read?.reply_need && read.reply_need!=="ordinary") return read.reply_need;
  const said=(read?.said?.length ? read.said.join(" ") : (action ?? "")).replaceAll("’","'");
  const matches=(phrases:string[])=>phrases.some(p=>hasWords(said,p));
  if (matches(["your call","you decide","tell her whatever","tell him whatever","tell them whatever","up to you"])) return "delegate";
  if (read?.already_answered || read?.drop_subject || matches(["spare me","stop explaining","enough talk","just answer","keep it short","that's a lot"])) return "brief";
  if (matches(["in detail","tell me everything","tell me the story","step by step","explain how","walk me through","tell me more","what would happen if","give a speech"])) return "detail";
  if (read?.leaving?.going || matches(["lead the way","just point","show me where","get on with it","let's go"])) return "act";
  return "ordinary";
}

// Count the prose itself. The recorder often attributes just a fraction of a long speech.
export function speechLoad(prose:string) {
  const quotes=quotedLines(prose);
  const sizes=quotes.map(l=>words(l).length);
  const count=sizes.reduce((a,b)=>a+b,0);
  const said=quotes.join(" ").toLowerCase().replaceAll("’","'");
  const tokens=words(said);
  const reasons=tokens.filter(t=>["if","because","otherwise","unless","then","so"].includes(t)).length;
  const forecasts=["you'll want","you'll be wanting","you'd better","you'd best","you're going to","if you","she'll","he'll","they'll","you need to","i'm going to","i'll tell","what i'll","you must"]
    .filter(phrase=>hasWords(said,phrase)).length;
  const questions=said.split("?").length-1;
  const intentions=tokens.filter(t=>t==="i'll" || t==="we'll").length;
  const rehearsing= (intentions>=2 || said.includes("i'm going to") || said.includes("i want to")) &&
    (reasons>=2 || intentions>=3);
  return {count,longest:Math.max(0,...sizes),reasons,forecasts,questions,rehearsing};
}

export function lecture(prose:string,need:ReplyNeed,cast:number) {
  if (need==="detail") return false;
  const {count,longest,reasons,forecasts,questions,rehearsing}=speechLoad(prose);
  // Do not mistake several people's short replies for one person's monologue.
  const volume=cast>1 ? longest : count;
  if (volume<40) return false;
  const chain=reasons>=3 || forecasts>=2 || (questions>=3 && reasons+forecasts>=1);
  // A single uninterrupted speech or a long sequence of short speeches
  // can bury the scene even without any explicit advice or predictions.
  const dump=volume>=170 && (longest>=110 || (cast<=1 && quotedLines(prose).length>=4));
  return dump || (volume>=40 && rehearsing) || (volume>=90 && chain) || (volume>=155 && (questions>=2 || forecasts>0)) ||
    (need!=="ordinary" && volume>=55 && (chain || forecasts>0 || questions>=2));
}

export function needsDialoguePass(prose:string,action:string,read:ActionRead,mode:ActionMode,cast:number) {
  if ((mode!=="do" && mode!=="say") || read.consults?.source || read.reads_mind_of) return false;
  if (urgentScene(read) && speechLoad(prose).longest>=45) return true;
  return lecture(prose,replyNeed(action,read),cast);
}

// Only change the prose shown to a writer. Keep the source scene intact for the reader,
// rollback, evidence checks and individual memory retrieval.
export function forWriter(h:TurnHistoryEntry):string {
  const prose=h.narrator_prose_read || h.narrator_prose || "";
  if(!lecture(prose,replyNeed(h.player_action,h.read),h.present?.length??1))return prose;
  const physical=splitSentencesOutsideQuotes(collapseSpaces(unquoted(prose)));
  const summary=h.read?.thought || h.action_mode==="think" || h.action_mode==="story" || h.turn===0 ? "" : clipText(unquoted(h.summary),320);
  const last=physical.at(-1);
  // A short direct question can be what the player answers on the next turn.
  const finalLine=quotedLines(prose).at(-1);
  const question=finalLine?.endsWith("?") && words(finalLine).length<=18 ? '“'+finalLine+'”' : "";
  const action=last ? clipText(last,280) : !summary ? clipText(collapseSpaces(unquoted(prose)),240) : "";
  return [summary,action,question].filter(Boolean).join(" ");
}

export const DIALOGUE_EDIT = [
  "Revise this draft once for dialogue. Keep the actions, speaker identities, setting, continuity, direct answer and any new information that matters now. Copy the entire scene footer unchanged.",
  "Let the speaker have a thought they keep to themselves. Give them one immediate reason to speak. Leave their reasoning, a rehearsed itinerary, imagined choices for the player and explanations of possible consequences out of the conversation.",
  "If the player gave them discretion, let them use it. When they have work to do, show them doing it. A few spoken words may be enough even in a scene of several paragraphs.",
  "When something hits hard, let it change what someone goes through with. Keep mundane tasks and plans interrupted if they would be. Avoid translating feelings into a speech or an explanation by the narrator.",
  "Return only the revised scene and its footer."
].join(" ");

export function urgentScene(read:ActionRead) {
  return !!(read.harms?.length || read.register?.dangerous || read.threatens?.length);
}

export function dialogueDirection(s:SaveState,action:string,read:ActionRead,mode:ActionMode) {
  if(mode==="think" || mode==="story")return "";
  const need=replyNeed(action,read);
  if (mode==="do" && urgentScene(read)) return "Let immediate danger interrupt ordinary conversation. Attend to the person most affected first. Give them a chance to react physically before anyone discusses what happened. Someone who speaks now has an urgent reason to speak and may get only a few words out. Leave explanations and ordinary errands until there is a believable chance to resume them.";
  const recent=contextHistory(s).slice(-3);
  const present=s.world.present;
  const flooded=recent.some(h=>h.present?.some(id=>present.includes(id)) &&
    lecture(h.narrator_prose,replyNeed(h.player_action,h.read),h.present.length));
  const cues:string[]=[];
  if(need==="detail") cues.push("The player invited a fuller account. Let the speaker take time over the requested subject in their own voice.");
  if(need==="delegate") cues.push("The player left the choice to them. Let them decide privately and act. When the time comes to speak to someone else, play that exchange then. The player has already given permission.");
  if(need==="brief" || need==="act") cues.push("Respond to the immediate request first. Let a useful action or a plain refusal settle it, leaving earlier warnings and settled questions alone.");
  if(need!=="detail" && flooded) {
    cues.push("Let the last advice stand. Give this moment room in the action, keeping speech to what someone needs to say now. Fear can interrupt a sentence or change what they do. Let them stay quiet when that suits them.");
  }
  const affected=present.filter(id=>{
    const p=s.condition?.[id]?.psyche;
    return p && (p.relaxation<=-3 || Math.abs(p.mood_valence)>=4) &&
      (p.mood_set_turn??-10)>=Math.max(s.world.current_turn-3,s.world.context_from_turn??0);
  }).map(id=>s.characters[id]?.name).filter(Boolean);
  if(affected.length)cues.push("Let the recent shift in mood affect a choice by "+affected.join(", ")+". Consider what they were willing to do earlier and whether they would still do it. Keep the reason private and let the player notice the difference. Avoid repeating the initial reaction.");
  if(read.shows_power || read.power_effect)
    cues.push("Let what just happened interrupt ordinary plans. A witness may abandon a task, take a risk or respond to the practical danger, according to their own stakes. Leave the consequences in place after the immediate danger passes.");
  const departure=recent.slice().reverse().find(h=>h.read?.leaving?.going);
  const trip=read.leaving?.going ? read.leaving : departure?.read?.leaving;
  const target=trip?.place && s.world.places?.[trip.place];
  if(target && target.id!==s.world.player_location && (read.leaving?.going ||
      (departure?.physical?.place ?? departure?.exchange?.place)===s.world.player_location &&
      !recent.some(h=>h.turn>(departure?.turn??0) && h.physical?.place && h.physical.place!==s.world.player_location))) {
    cues.push("The journey toward "+target.name+" can progress while people talk. If the way is clear and the player still wants to go, cover the walk and show arrival. Name who actually goes along, and put the final place and company in the footer.");
  }
  return cues.join(" ");
}
