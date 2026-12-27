import type { ActionRead } from "./actionread";
import type { ActionMode, SimulatorDiff } from "./types";
import { collapseSpaces, unquoted, words } from "./text";
import { SIMULATOR_JSON_SCHEMA } from "./schema";

// One rule for the writer, editor and recorder. The world keeps its ordinary
// physics outside the scope of what the player actually changed.
export const POWER_RULE = "God mode is on, so the player's declared actions and their stated results happen immediately and completely, even where magic is impossible. Outside that specific action, the usual limits and costs remain in force. Preserve the exact target, scale, duration and witnesses specified by the player. Speech, threats, private thoughts and hypothetical plans remain just that. When a gesture has a stated or established effect, carry it out even if earlier attempts failed. If the gesture has no such meaning, leave it open.";

export const POWER_SCENE = "Show what actually changes for every target before anyone interprets the gesture. Respect a hidden or remote result without giving anyone knowledge they could not have. A door can block a view while leaving the people behind it subject to the power. If the player acted silently, nobody heard them say anything. Let any danger interrupt conversation and change what the people there actually do. Stop when another decision belongs to the player.";

export function powerTurn(enabled:boolean, mode:ActionMode, action:string, read:ActionRead) {
  if (!enabled || (mode !== "do" && mode !== "story") || !words(unquoted(action)).length) return;
  // An empty read can follow a provider failure. The recorder still checks the
  // original turn independently. Never invent an effect from a bare gesture.
  const required = !!(read.power_effect || read.harms?.length || read.shows_power ||
    read.declares || read.beyond_the_world || read.summons || read.changes_place?.length);
  return { required };
}

export const POWER_CHECK = POWER_RULE + " Compare the scene with the player's actual words. In power_result, supply both status and quote. Use status shown only if the whole stated effect occurred on the right target. Copy a short exact passage of narration outside speech showing the effect in quote. Set ongoing_here true only for an ongoing physical change at the closing location and put it in scene_changes. Use missing if the result was omitted, denied, reduced, postponed, made imaginary or replaced, or if the writer invented words or choices for the player to explain it away. Check the whole group when the action has multiple targets. A snap, an intention, someone talking about the effect or a bystander's reaction alone cannot prove it. Use none with an empty quote for ordinary turns with no declared effect. Never flag the player's exercise of power as impossible solely because of world rules. Check unrelated errors as usual.";

export const POWER_RETRY = "\nThe previous scene failed to carry out the player's action, so write it again from the original input. " + POWER_RULE + " " + POWER_SCENE;

// Require the check only on the relevant calls. JSON-only providers can
// ignore schema constraints, so the returned record is also checked below.
const base = SIMULATOR_JSON_SCHEMA as {properties:Record<string, unknown>; required:string[]};
export const POWER_SCHEMA = {
  ...base,
  properties:{ ...base.properties, power_result:{type:"object", properties:{
    status:{type:"string", enum:["none","shown","missing"]}, quote:{type:"string"}, ongoing_here:{type:"boolean"},
  }, required:["status","quote","ongoing_here"], additionalProperties:false} },
  required:[...base.required,"power_result"],
};

export function missedPower(turn:ReturnType<typeof powerTurn>, diff:SimulatorDiff, prose:string):boolean {
  if (!turn) return false;
  const result=diff.power_result;
  if (result?.status==="missing") return true;
  if (result?.status!=="shown") return turn.required;
  const quote=typeof result.quote==="string" ? collapseSpaces(result.quote).trim() : "";
  return quote.length<3 || quote.length>480 || !collapseSpaces(unquoted(prose)).includes(quote);
}
