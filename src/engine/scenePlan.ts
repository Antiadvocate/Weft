import type { ActionMode, SaveState } from "./types";
import type { ActionRead } from "./actionread";
import type { AttemptFrame } from "./attempt";
import type { Beat } from "./pressure";
import type { Trip } from "./leaving";
import { conversationCue, ACT_NOW } from "./conversation";
import { dialogueDirection, replyNeed, urgentScene } from "./dialogue";
import { clipText } from "./text";

// Resolve priority in code. Scheduling a beat in the simulation doesn't give
// the writer permission to interrupt an action or answer on the player's behalf.
export interface SceneInput {
  mode: ActionMode;
  action: string;
  read: ActionRead;
  speaking: boolean;
  trip?: Trip | null;
  drop?: string;
  attempt?: AttemptFrame | null;
  beat?: Beat;
  directed?: boolean;
  waiting?: boolean;
  forced?: boolean;
  hasEffect?: boolean;
}

function opportunity(beat?:Beat) {
  if(!beat) return "";
  switch(beat.kind) {
    case "clock": return beat.signs?.length ? "A visible sign of "+beat.ref+" could be "+beat.signs[0] : "";
    case "thread": return "An open matter that can move forward here is "+beat.ref;
    case "agent": return beat.ref+" has a chance to pursue "+beat.goal;
    case "palette": return "Draw on this part of the setting if it fits. "+beat.ref;
    case "exogenous": return "Let an event already developing outside this scene reach it through a plausible channel.";
    default: return ""; // Due consequences have a single owner in sceneContract.
  }
}

export function scenePlan(s:SaveState, input:SceneInput) {
  const {mode,action,read,trip,drop,attempt,beat,speaking}=input;
  const focus = s.world.present.filter(id=>id!=="char_player" && s.characters[id]);
  const direct = focus.filter(id=>read.addresses?.includes(id));
  const listener = direct.length===1 ? direct[0] : focus.length===1 ? focus[0] : undefined;
  const say = (kind:string, cue:string, personal=false) => ({
    kind, cue, listener:personal ? listener : undefined,
    // Output headroom includes the scene footer. Never pad a turn to the cap.
    tokens: personal && listener && replyNeed(action,read)!=="detail" ? 1600 : 5000,
  });
  if(mode==="think") return say("private","Stay with the player's private experience. Leave the people nearby unaware of it.");
  if(mode==="story") return say("authored","Treat the player's story direction as established and show its immediate consequences.");
  const danger=mode==="do" && urgentScene(read);
  if(danger) return say("danger",[attempt?.summary,dialogueDirection(s,action,read,mode)].filter(Boolean).join(" "));
  if(input.hasEffect) return say("effect",""); // POWER_SCENE supplies the binding result rule.
  if(attempt) return say("attempt","The attempt is already resolved. "+attempt.summary);
  if(trip) return say("travel","Follow the player toward "+trip.toName+". Cover uneventful travel now and name who actually arrives.");
  if(drop) return say("closed","Leave the subject the player closed alone. Let the people here get on with something else.");
  const waiting = action===ACT_NOW || input.waiting;
  const directed = (input.directed && !speaking) || input.forced || waiting;
  const chance = directed && (s.model_settings.tension!==0 || input.forced || beat?.kind==="palette") ? opportunity(beat) : "";
  if(chance) return say("opportunity",clipText(chance,420));
  if(waiting) return say("wait",conversationCue(s,"do",false,ACT_NOW));
  const direction = dialogueDirection(s,action,read,mode);
  const pace = conversationCue(s,mode,speaking,action);
  if(speaking) {
    const speaker=listener ? s.characters[listener].name : "";
    const focusLine=speaker ? "Give "+speaker+" the reply, allowing a silent response if it fits." : "Only people with a reason to respond need to take a turn.";
    const need=replyNeed(action,read);
    const progress=need==="ordinary" && !read.already_answered && !read.drop_subject ? pace : "";
    return say("exchange",[focusLine,direction,progress].filter(Boolean).join(" "),true);
  }
  return say("action",direction);
}
