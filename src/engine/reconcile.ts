import { contextHistory } from "./context";
import { OFFSCENE } from "./places";
import { living } from "./resolution";
import { hasWords, unquoted, words } from "./text";
import type { SaveState, TurnHistoryEntry } from "./types";

const parts = (v: string) => words(v.toLowerCase()).filter(w => w !== "the");

/** Bridge one missing presence entry only. A shared last word, an old
 * acquaintance or a named location elsewhere is insufficient. */
export function returningRole(s: SaveState, name: string, prior: TurnHistoryEntry | undefined, omit?: string) {
  const title = parts(name);
  if (title.length < 2 || !prior || (prior.physical?.place ?? prior.exchange?.place) !== s.world.player_location ||
      !hasWords(unquoted(prior.narrator_prose), title.join(" "))) return;
  const matches = Object.keys(s.characters).filter(id => {
    if (id === omit || id === "char_player" || !living(s,id)) return false;
    const label = parts(s.characters[id].name);
    return label.at(-1) === title.at(-1) && title.every(w => label.includes(w));
  });
  if (matches.length !== 1) return;
  const id = matches[0], c = s.characters[id];
  if (c.location === OFFSCENE && !c.held && prior.present?.includes(id) &&
      (c.offscene_since == null || c.offscene_since === prior.turn)) return id;
}

// A single import can repair several people. Preserve array identities
// while applying the planned redirects, including the place rosters.
function removeOccupant(s: SaveState, id: string) {
  for (const p of Object.values(s.world.places)) {
    p.contains ??= [];
    for (let i=p.contains.length-1; i>=0; i--) if (p.contains[i]===id) p.contains.splice(i,1);
  }
  for (let i=s.world.present.length-1; i>=0; i--) if (s.world.present[i]===id) s.world.present.splice(i,1);
}

export function placeReturning(s: SaveState, id: string) {
  const c = s.characters[id];
  c.location = s.world.player_location;
  c.location_since = s.world.current_time;
  delete c.offscene_since;
  removeOccupant(s,id);
  s.world.places[c.location].contains.push(id);
  if (!s.world.present.includes(id)) s.world.present.push(id);
}

type Repair = {detail: string; apply: () => void};

function errand(s: SaveState, id: string): Repair | undefined {
  const c = s.characters[id];
  if (id === "char_player" || !c.provisional || c.central || c.status !== "dead" ||
      !c.exit_note?.includes("forced-death detector") || c.exit_turn == null || s.condition[id]?.injuries?.length) return;
  const h = contextHistory(s).find(t => t.turn === c.exit_turn);
  if (!h || !hasWords(unquoted(h.narrator_prose), c.name+" is gone before") ||
      !hasWords(h.summary,"sent "+c.name+" running") || h.read?.harms?.length ||
      !h.shifts?.includes(c.name+" is dead.") || s.retcons?.some(r => hasWords(r.text,c.name))) return;
  const later = s.history.filter(row => row.turn > h.turn);
  if (later.some(row => hasWords(row.narrator_prose,c.name) || hasWords(row.summary,c.name))) return;
  const danger = words((h.narrator_prose+" "+h.summary).toLowerCase());
  if (danger.some(w => ["death","dead","killed","dies","died","slain","corpse","lifeless","fatal"].includes(w))) return;
  return {detail:c.name+" left on an errand on turn "+h.turn+". Removed an automatic death entry.", apply() {
    delete c.status; delete c.exit_note; delete c.exit_turn;
    c.tracked = true;
    c.location = OFFSCENE;
    c.offscene_since = h.turn;
    c.location_since = h.time_label;
    s.world.retired_names = s.world.retired_names?.filter(n => n.toLowerCase() !== c.name.toLowerCase());
    h.shifts = h.shifts!.filter(v => v !== c.name+" is dead.");
    removeOccupant(s,id);
    s.world.places[OFFSCENE]?.contains.push(id);
  }};
}

// Only redirect structural IDs. Never search/replace narrative, descriptions,
// player text, snapshot blobs or keys in other characters' private records.
function duplicate(s: SaveState, id: string): Repair | undefined {
  const stub = s.characters[id], m = s.memory[id], cond = s.condition[id];
  if (!stub.provisional || stub.central || stub.held || !living(s,id) || !s.world.present.includes(id) ||
      !String(stub.background).startsWith("INCOMPLETE RECORD") || stub.core_traits?.length || stub.aliases?.length ||
      s.traits?.[id]?.length || s.habits?.[id]?.length || cond?.injuries?.length || cond?.conditions?.length ||
      cond?.inventory?.length || cond?.wearing?.length || m?.core?.length || m?.facts?.length || m?.beliefs?.length ||
      m?.knows?.length || s.retcons?.some(r => hasWords(r.text,stub.name))) return;
  const rows = contextHistory(s), last = rows.at(-1), prior = rows.at(-2);
  if (!last || !prior || last.turn !== s.world.current_turn-1 || prior.turn !== last.turn-1 ||
      (last.physical?.place ?? last.exchange?.place) !== s.world.player_location ||
      !last.present?.includes(id) || !last.shifts?.includes(stub.name+" entered the story.") ||
      !hasWords(unquoted(last.narrator_prose),stub.name) || rows.slice(0,-1).some(r => r.present?.includes(id))) return;
  const keep = returningRole(s,stub.name,prior,id);
  if (!keep || last.present.includes(keep) || !s.memory[keep]) return;
  const c = s.characters[keep];
  if (!s.integrity?.fires?.some(f => f.turn === last.turn && f.kind === "arrival" &&
      f.detail.startsWith(c.name+" was placed ")) || !s.condition[keep]?.injuries?.some(i => i.turn === prior.turn)) return;

  // If any references are outside the known schema, leave both records intact.
  const changes: (()=>void)[] = [];
  const keyed = new Set<unknown>([s.characters,s.memory,s.condition,s.traits,s.habits,s.speech_silence]);
  const lists = ["present","present_prev","contains","cast","knowers","witnesses"];
  function scan(obj: unknown, field = ""): boolean {
    if (!obj || typeof obj !== "object") return true;
    if (Array.isArray(obj)) {
      if (obj.includes(id)) {
        if (!lists.includes(field) || (obj.includes(keep) && field !== "knowers" && field !== "witnesses")) return false;
        changes.push(() => {
          const index = obj.indexOf(id);
          if (index < 0) return;
          if (obj.includes(keep)) obj.splice(index,1);
          else obj[index] = keep;
        });
      }
      return obj.every(v => scan(v,field));
    }
    const row = obj as Record<string, unknown>;
    for (const [k,v] of Object.entries(row)) {
      if (k === id && keyed.has(obj)) { changes.push(() => { delete row[k]; }); continue; }
      if (k.includes(id)) return false;
      if (v === id) {
        if (k !== "to" && k !== "from" && k !== "who") return false;
        changes.push(() => { row[k] = keep; });
      } else if (!scan(v,k)) return false;
    }
    return true;
  }
  if (!scan(s)) return;
  return { detail:"Reunited "+stub.name+" with "+c.name+" after a blocked return on turn "+last.turn+".", apply() {
    changes.forEach(change => change());
    c.aliases = [...new Set([...(c.aliases ?? []),stub.name])];
    s.memory[keep].episodic.push(...(m?.episodic ?? []));
    last.shifts = last.shifts!.filter(x => x !== stub.name+" entered the story.");
    placeReturning(s,keep);
  }};
}

export function repairPlan(s: SaveState): Repair[] {
  if (s.skip_legacy_repair) return [];
  const fixes: Repair[] = [];
  for (const id of Object.keys(s.characters)) {
    const fix = errand(s,id) ?? duplicate(s,id);
    if (fix) fixes.push(fix);
  }
  return fixes;
}

export function logRepair(s: SaveState, detail: string) {
  s.continuity_log = [...(s.continuity_log ?? []),{turn:s.world.current_turn,detail}].slice(-12);
}
