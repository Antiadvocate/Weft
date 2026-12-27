import { tickPrivate } from "./autonomy";
/**
 * CONTINUITY — the world does not need you.
 *
 *   simulateForward(state, days)  — pure deterministic world-advance, no tokens:
 *       drives tick (and complete), rumors cascade to saturation, psyche drifts
 *       home, traits fade, conditions heal, clocks fill and FIRE, due
 *       consequences come due. Returns a report of everything that moved.
 *
 *   runInterlude(...)             — ONE LLM call turns the report into 2–3
 *       paragraphs of world-scale passage-of-time prose + grounded memories.
 *
 *   embodyCharacter(state, id)    — the player leaves their vessel and steps
 *       into another. Full id-swap across every ledger: you inherit their
 *       memories, bonds, wounds, traits, wants. Your old self remains in the
 *       world as a person the world remembers.
 */
import { skippedEvents } from "./resolution";
import { keepsAway } from "./rejection";
import type { SaveState, TurnTelemetry, Identity, CharMemory, AcquiredTrait } from "./types";
import { absMinutes, advance } from "./time";
import { consolidateBackground, consolidateTraits, decayTraits, diffuseRumors, tickDrives, tickPsyche, tickBonds } from "./social";
import { runLifeEvents } from "./lifeevents";
import { regenerateDrives } from "./drives";
import { syncPresence } from "./turn";
import { buildMessages, complete, safeJson } from "../llm";
import { stablePrefix } from "./prompts";
import { pushSnapshot, uid } from "./state";
import { relevance } from "./memory";
import { clipText } from "./text";
import { clamp } from "./num";
import { isPermanentLoss } from "./body";


export interface ForwardReport {
  days: number;
  drive_log: string[];        // progress + completions
  rumor_log: string[];        // diffusion notes
  clocks_fired: string[];     // consequences unleashed
  clocks_moved: string[];
  consequences_due: string[]; // pending things now at the door
  conditions_healed: string[];
  traits_faded: string[];
}

/** Pure, deterministic, zero tokens. One call advances the world `days` days. */
export function simulateForward(state: SaveState, days: number, rng: () => number = Math.random): ForwardReport {
  const report: ForwardReport = {
    days, drive_log: [], rumor_log: [], clocks_fired: [], clocks_moved: [],
    consequences_due: [], conditions_healed: [], traits_faded: [],
  };
  const turn = state.world.current_turn;

  // nobody stands in one room for a week — the scene disperses
  state.world.present = [];

  const rounds = Math.max(1, Math.round(days * 2)); // two world-rounds per day
  for (let r = 0; r < rounds; r++) {
    for (const id of Object.keys(state.condition)) tickPsyche(state.condition[id].psyche); // kernel drift, per character
    // Each round is one half-day of the skip, and offstage wants advance against that — a week away
    // finishes a week's worth of other people's business. See MINUTES_PER_WANT.
    report.drive_log.push(...tickDrives(state, rng, (days * 24 * 60) / rounds));
    report.drive_log.push(...regenerateDrives(state, rng)); // tracked idle NPCs get fresh wants across the days
    report.rumor_log.push(...diffuseRumors(state, rng));
    report.drive_log.push(...tickBonds(state, rng)); // offscreen same-place pairs drift closer/cooler
    report.drive_log.push(...runLifeEvents(state, rng, (days * 24 * 60) / rounds)); // and some of that drift arrives somewhere
  }
  // psyche valence resettles
  for (const id of Object.keys(state.condition)) {
    const ps = state.condition[id].psyche;
    ps.mood_valence = Math.round(ps.relaxation);
  }

  // bodies recover across days
  for (const [id, c] of Object.entries(state.condition)) {
    c.fatigue = "fresh"; c.hunger = "fed";
    // "all transient conditions resolve over multi-day spans" — and nothing checked that any of
    // them were transient. Two days off the page wiped the whole array, amputations included, so a
    // long journey grew somebody's arms back. What fades is what can fade. See body.lossKey.
    const healed = c.conditions.filter((x) => !isPermanentLoss(x));
    if (days >= 2 && healed.length) {
      report.conditions_healed.push(...healed.map((h) => `${state.characters[id]?.name}: ${h}`));
      const kept = c.conditions.filter((x) => isPermanentLoss(x));
      const ages: Record<string, number> = {};
      for (const k of kept) if (c.condition_age?.[k] !== undefined) ages[k] = c.condition_age[k];
      c.conditions = kept; c.condition_age = ages;
    }
    // non-permanent injuries close over a week+
    if (days >= 7) {
      const closed = c.injuries.filter((i) => !i.permanent);
      if (closed.length) report.conditions_healed.push(...closed.map((i) => `${state.characters[id]?.name}: ${i.type} (healed)`));
      c.injuries = c.injuries.filter((i) => i.permanent);
    }
  }

  // traits fade with disuse, and long stretches can consolidate deeply-held ones into identity
  for (const id of Object.keys(state.traits)) {
    const { kept, log } = decayTraits(state.traits[id] ?? [], turn + Math.ceil(days / 2));
    state.traits[id] = kept;
    report.traits_faded.push(...log.map((l) => `${state.characters[id]?.name}: ${l}`));
    if (state.characters[id]) {
      const { kept: ck, log: clog } = consolidateTraits(state.characters[id], state.traits[id], turn);
      state.traits[id] = ck;
      report.traits_faded.push(...clog);
      if (state.memory[id]) report.traits_faded.push(...consolidateBackground(state.characters[id], state.memory[id]));
    }
  }

  // faction clocks fill on their own schedule: one segment per ~2 days
  for (const c of state.world.clocks) {
    if (c.status !== "running") continue;
    const fill = Math.floor(days / 2) + (rng() < (days % 2) / 2 ? 1 : 0);
    if (fill > 0) {
      c.filled = clamp(c.filled + fill, 0, c.segments);
      report.clocks_moved.push(`${c.faction}: ${c.filled}/${c.segments} toward "${c.objective}"`);
      if (c.filled >= c.segments) {
        c.status = "fired";
        report.clocks_fired.push(`${c.faction} ACHIEVED IT: ${c.consequence}`);
      }
    }
  }

  // the calendar moves
  const newTime = advance(state.world.current_time, days * 24 * 60);

  // consequences whose moment arrives inside the skip come due NOW.
  // time-scheduled ones fire when the post-skip clock has reached their fire_time;
  // legacy turn-only ones fall back to the turn floor.
  for (const cq of state.world.consequences) {
    if (cq.status !== "pending") continue;
    const arrived = cq.fire_time
      ? absMinutes(newTime) >= absMinutes(cq.fire_time)
      : cq.fire_turn <= turn + 1;
    if (arrived) {
      report.consequences_due.push(cq.description);
      // Crossing the deadline only makes it due. The next scene can confirm the outcome.
    }
  }

  state.world.current_time = newTime;
  if(tickPrivate(state))syncPresence(state);
  state.world.scene_started_time = newTime; // a skip always starts a fresh scene on the scene clock
  return report;
}

const INTERLUDE_SYSTEM = `You're the narrator, writing a passage about time going by in a simulated world. The player has skipped ahead in time. You're given a fixed report of what actually happened (people pursuing what they want, faction clocks, rumours, healing). Write from it, adding detail but never contradicting it.

Memories are personal, and this is important. Each character's memory holds only what that character lived through themselves, or would realistically have heard about where they were during these days. A character doesn't remember a faraway event, like a faction's clock running out three towns away or a rumour spreading somewhere they weren't, unless they were there or someone believable brought them the news. A companion who spent these days with the player remembers ordinary days with the player. Don't give a character a memory of something they'd have no way of knowing. When you're unsure, give them the small, local, personal version: what they did, where they were, and who they were with. Events on the scale of the whole world go in the passage itself, which is told by a narrator who sees everything, while an individual's memory only holds what reached that individual.

Reply with only strict JSON:
{"interlude":"two or three paragraphs of prose on the scale of the world: days going by, the small seasons of life, and the events in the report landing among real people. Don't include the player's inner thoughts, because they weren't there. End with the player coming back, and where they are as the world comes back into focus.",
"events":["three to six one-line things that happened, taken from the report and stated plainly"],
"memories":[{"char_id":"","content":"what this character personally lived through in these days, local and firsthand, and never a faraway event they couldn't know about","importance":4}],
"character_updates":[{"char_id":"","line":"one plain sentence about what this character has been doing or where their head is at after these days (firsthand and local)","new_location":"OPTIONAL place name if they moved","drive_nudge":"OPTIONAL short new want that came out of these days"}],
"present_on_return":["names of zero to three characters who could plausibly be near the player when play starts again"],
"weather":"the weather on the day they come back"}`;

export async function runInterlude(state: SaveState, days: number, ev: { onPhase: (p: string) => void }): Promise<void> {
  const t0 = Date.now();
  const turn = state.world.current_turn;
  await pushSnapshot(state);

  ev.onPhase("world-turning");
  const report = simulateForward(state, days);

  ev.onPhase("interlude");
  const spanLabel = days === 1 ? "a day passes" : days < 7 ? `${days} days pass` : days === 7 ? "a week passes" : `${days} days pass`;
  const events=skippedEvents(state,report.consequences_due);
  const reportText = [
    events.instruction,
    `SPAN: ${spanLabel} (now ${state.world.current_time})`,
    report.drive_log.length ? `DRIVES:\n${report.drive_log.slice(0, 10).join("\n")}` : "",
    report.clocks_fired.length ? `CLOCKS FIRED (these HAPPENED):\n${report.clocks_fired.join("\n")}` : "",
    report.clocks_moved.length ? `CLOCKS MOVING:\n${report.clocks_moved.join("\n")}` : "",
    report.consequences_due.length ? `NOW AT THE DOOR:\n${report.consequences_due.join("\n")}` : "",
    report.rumor_log.length ? `TALK SPREADING:\n${report.rumor_log.slice(0, 6).join("\n")}` : "",
    report.conditions_healed.length ? `HEALED: ${report.conditions_healed.slice(0, 6).join("; ")}` : "",
  ].filter(Boolean).join("\n\n");

  let interlude = "";
  let usage = { prompt_tokens: 0, completion_tokens: 0 };
  let parsed: {event_outcomes?:import("./types").SimulatorDiff["event_outcomes"]; interlude?: string; events?: string[]; memories?: { char_id: string; content: string; importance?: number }[]; character_updates?: { char_id: string; line?: string; new_location?: string; drive_nudge?: string }[]; present_on_return?: string[]; weather?: string } = {};
  try {
    const msgs = buildMessages(INTERLUDE_SYSTEM, stablePrefix(state), reportText, state.model_settings.simulator_model);
    const res = await complete(msgs, state.model_settings.simulator_model, state.model_settings.fallback_model, true, 2500);
    usage = res.usage;
    parsed = safeJson(res.text, {});
    interlude = parsed.interlude ?? "";
    if (interlude && !res.truncated) events.settle(interlude,parsed.event_outcomes);
  } catch { /* deterministic fallback below */ }
  if (!interlude) {
    const uniq = [...new Set([...report.clocks_fired, ...report.drive_log])].slice(0, 4);
    interlude = `${spanLabel[0].toUpperCase()}${spanLabel.slice(1)}. ${uniq.join(" ")}`.trim()
      || `${spanLabel[0].toUpperCase()}${spanLabel.slice(1)}. The world carried on without you.`;
  }

  // apply grounded memories — with a deterministic guard against the model handing a character a
  // memory of a distant event they couldn't know (a companion who was beside the player "remembering"
  // a faction battle three towns over). If the memory names a faction, clock, or thread the character
  // has no recorded connection to, and they weren't co-located with that event, drop it. World-scale
  // events live in the interlude prose, not in an individual's head.
  const factionNames = new Set(state.world.clocks.map((c) => c.faction.toLowerCase()));
  const threadTitles = state.world.threads.map((t) => String(t.title ?? "").toLowerCase());
  for (const m of parsed.memories ?? []) {
    const id = state.characters[m.char_id] ? m.char_id
      : Object.entries(state.characters).find(([, c]) => c.name.toLowerCase() === String(m.char_id).toLowerCase())?.[0];
    if (!id || !m.content) continue;
    const content = String(m.content).toLowerCase();
    // does this memory reference a distant faction/thread event?
    const namesDistantEvent = [...factionNames].some((f) => f && content.includes(f))
      || threadTitles.some((t) => t && t.length > 6 && content.includes(t));
    if (namesDistantEvent) {
      // allow it only if this character has a prior recorded source for that subject (already has a
      // memory/fact mentioning it) — otherwise they have no way to know it happened.
      const mem = state.memory[id];
      const hasSource = !!mem && [...(mem.episodic ?? []), ...(mem.facts ?? [])].some((e) => {
        const txt = String((e as any).content ?? (e as any).fact ?? "").toLowerCase();
        return [...factionNames].some((f) => f && txt.includes(f) && content.includes(f))
          || threadTitles.some((t) => t && content.includes(t) && txt.includes(t));
      });
      if (!hasSource) {
        console.warn(`[interlude] dropped a memory for ${state.characters[id].name} referencing a distant event they have no source for: "${String(m.content).slice(0, 60)}"`);
        continue;
      }
    }
    state.memory[id]?.episodic.push({
      turn, content: m.content, importance: clamp(m.importance ?? 4, 1, 10),
      emotional_charge: "", last_accessed_turn: turn,
      source: "inferred", // written by the passage-of-time pass; the character lived it offscreen, not witnessed in play
    });
  }
  // per-character vignettes: a line of what they were up to, an optional move, an optional new want.
  // Applied under the same "first-hand / local" spirit as memories — these are things the character
  // themselves lived, so they're always self-sourced (inferred = offscreen but personally experienced).
  for (const cu of parsed.character_updates ?? []) {
    const id = state.characters[cu.char_id] ? cu.char_id
      : Object.entries(state.characters).find(([, c]) => c.name.toLowerCase() === String(cu.char_id).toLowerCase())?.[0];
    if (!id || state.characters[id].status === "dead" || state.characters[id].status === "departed") continue;
    // a move: only to a place that exists (don't invent geography here)
    if (cu.new_location) {
      const pid = Object.entries(state.world.places).find(([, p]) => p.name.toLowerCase() === String(cu.new_location).toLowerCase())?.[0];
      if (pid) state.characters[id].location = pid;
    }
    // a new want that grew over the days — only if they don't already have a live drive
    if (cu.drive_nudge && !state.characters[id].drive?.goal) {
      state.characters[id].drive = { goal: clipText(cu.drive_nudge, 220), progress: 0, updated_turn: turn } as any;
    }
    // a first-hand memory of their own days (self-sourced, personally lived → inferred/offscreen)
    if (cu.line && state.memory[id]) {
      state.memory[id].episodic.push({
        turn, content: clipText(cu.line, 320), importance: 3,
        emotional_charge: "", last_accessed_turn: turn, source: "inferred",
      });
    }
  }
  if (parsed.weather) state.world.weather = parsed.weather;
  const back = (parsed.present_on_return ?? [])
    .map((nm) => Object.entries(state.characters).find(([id, c]) => id !== "char_player" && c.name.toLowerCase() === String(nm).toLowerCase())?.[0])
    .filter((x): x is string => !!x && state.characters[x].status !== "dead" && state.characters[x].status !== "departed")
    // Not someone held elsewhere, and not someone the player turned away. See rejection.ts.
    .filter((x) => !keepsAway(state, x));
  // present is DERIVED from co-location everywhere else in the engine. Setting present without
  // moving anyone meant the very next turn's syncPresence wiped this list. Move the returners
  // to the player's location, then derive the scene the normal way.
  for (const id of new Set(back)) state.characters[id].location = state.world.player_location;
  syncPresence(state);

  const shifts = [
    ...report.clocks_fired.map((c) => `While you were away: ${c}`),
    ...report.consequences_due.filter(c=>state.world.consequences.some(e=>e.status==="pending" && e.description===c)).map((c) => `Waiting for you: ${c}`),
  ].slice(0, 8);

  state.history.push({
    turn, kind: "interlude", span_label: spanLabel,
    player_action: `— ${spanLabel} —`, action_mode: "story",
    narrator_prose: interlude,
    summary: `Interlude: ${spanLabel}.`,
    shifts,
    offscreen: (parsed.events ?? report.drive_log).slice(0, 6),
    weather: state.world.weather,
    time_label: state.world.current_time,
  });

  const tel: TurnTelemetry = {
    turn, pressure: 1, pressure_source: `interlude — ${spanLabel}`,
    narrator_tokens_in: 0, narrator_tokens_out: 0,
    simulator_tokens_in: usage.prompt_tokens, simulator_tokens_out: usage.completion_tokens,
    reflection_tokens: 0, duration_ms: Date.now() - t0,
    word_count: interlude.split(/\s+/).filter(Boolean).length,
    player_mood_valence: state.condition["char_player"]?.psyche.mood_valence ?? 0,
    present: [...state.world.present], time_label: state.world.current_time,
    edge_snapshot: state.world.edges
      .filter((e) => e.to === "char_player" && state.characters[e.from])
      .map((e) => ({ pair: state.characters[e.from].name, warmth: e.warmth, trust: e.trust })),
  };
  state.telemetry.push(tel);
  state.pressure_trace.push(1);
  state.world.current_turn++;
}

/**
 * NEW-CHAPTER CONDENSATION — carry who a character BECAME into the next chapter.
 *
 * The new-chapter flow used to drop acquired traits entirely and replace each character's
 * whole memory with a single line of background. This distills the real thing: a character's
 * traits, the heaviest episodic memories, their formed beliefs, and any accreted life_history
 * are folded into (a) a compact durable BACKGROUND paragraph and (b) a small set of preserved
 * high-self-weight traits — the parts of identity that are load-bearing enough to persist a
 * time-skip. Deterministic, zero tokens; the prose recap stays the player-facing layer, this is
 * the mechanical inheritance underneath it.
 */
/**
 * APPEND A CHAPTER NOTE TO A CHARACTER RECORD — without letting it become a verdict.
 *
 * `background_addition` is glued onto the end of a paragraph and stays for the rest of the game,
 * and the narrator reads the whole accumulated thing every turn as WHO THIS PERSON IS. One save's
 * player record started as two sentences the player typed about themselves — an electrical
 * engineer, ADHD, introspective, self-deprecating, socially awkward — and grew FOUR appended
 * paragraphs, one per chapter fork, each restating the same three facts with more contempt:
 *
 *   "…bored, self-loathing, casually lethal, still ruled by his private hunger … and still
 *    incapable of connecting without power or transaction in the way."
 *   "…remains a lonely, self-loathing man … incapable of wanting anyone who isn't afraid of him."
 *   "…three months deeper into a boredom that has curdled to rot … still cannot want anyone who
 *    isn't afraid of him, and still, in private, is undone by …"
 *   "Three months entombed as weeping stone did not kill you or cure you; you have surfaced again,
 *    still god, still bored to rot, still killing when the mood takes you…"
 *
 * Every character in that world then met a man whose own card said he was a monster who could not
 * be loved, and behaved accordingly — and the player spent a long time asking why nobody would warm
 * to him. The last addition had even switched to the second person and was telling him what three
 * months had failed to cure.
 *
 * Three gates, because the prompt rule alone is what failed for `tone` and `narrator_direction`
 * before this: a record about a person is never addressed TO them; an addition that restates what
 * the record already says adds nothing but contempt; and the additions cannot grow without end.
 */
/** How many chapter notes may sit under a record before the oldest starts falling off. The record
 *  the player wrote themselves is line one and is never one of them. */
export const MAX_BACKGROUND_ADDITIONS = 3;
/** Overlap at which an addition is the record said over again rather than news. See the note below. */
export const RESTATEMENT = 0.2;
/** The language of a verdict on a person, as opposed to a record of what happened to them. */
const VERDICT = /\b(self[- ]loathing|incapable of|cannot (?:want|love|connect|be loved)|unable to (?:want|love|connect)|bored to rot|curdled|undone by|hollow(?:ed)? (?:man|shell|out)|beyond mending|too broken|will never (?:be|have|find|love)|doomed to|and yet,? (?:he|she|they)|still (?:god|bored|killing|lethal|alone|empty|ruled|incapable|cannot)|emptiness|loneliness|monster he|the man he has become)\b/i;

export function appendBackground(existing: string, addition?: string): string {
  const base = String(existing ?? "").replace(/[ \t]+/g, " ").trim();
  const add = String(addition ?? "").replace(/\s+/g, " ").trim();
  if (!add) return base;
  // 1. SECOND PERSON. A record describes a person; it does not address them. "Three months
  //    entombed as weeping stone did not kill you or cure you" is not a biography, it is a verdict
  //    delivered to the reader's face, and it was sitting in a player's own character card.
  if (/\byou(r|rs|rself)?\b/i.test(add)) {
    console.warn(`[chapter] dropped a background addition written at the player: ${add.slice(0, 100)}`);
    return base;
  }
  // 2. VERDICT VOCABULARY. This field is one sentence on what CHANGED — a title taken, a city
  //    built, a person lost. It is not a diagnosis. Measured against the four real additions, the
  //    tell is a small vocabulary of emotional condition and permanence: self-loathing, incapable
  //    of, cannot want, bored to rot, curdled, undone by, and the "still …, still …, still …"
  //    construction that makes a chapter note a restatement of the last one with the screws
  //    tightened. None of it says anything about what happened in the chapter.
  if (VERDICT.test(add)) {
    console.warn(`[chapter] dropped a background addition that diagnoses rather than records: ${add.slice(0, 100)}`);
    return base;
  }
  // 3. RESTATEMENT. Measured on the real data: additions restating the record scored 0.26 and 0.37
  //    against it, while genuine chapter notes — the charter, the crusade at the gate, the crossing
  //    to Vismara — all scored 0.00, because events share no vocabulary with a description of a
  //    person. 0.20 sits in the gap with room on both sides.
  if (base && relevance(base, add) >= RESTATEMENT) {
    console.warn(`[chapter] dropped a background addition that restates the record: ${add.slice(0, 100)}`);
    return base;
  }
  // 4. ACCUMULATION. Chapter notes go on their own lines, so the player's own opening is always
  //    line one and is never what falls off. Legacy records are a single line and stay whole.
  const lines = base ? base.split("\n").map((x) => x.trim()).filter(Boolean) : [];
  const own = lines.slice(0, 1);
  const notes = [...lines.slice(1), add].slice(-MAX_BACKGROUND_ADDITIONS);
  return [...own, ...notes].join("\n").trim();
}

export function condenseForNewChapter(ident: Identity, mem: CharMemory | undefined, traits: AcquiredTrait[] | undefined): {
  carried_memory: CharMemory;      // the COMPLETE memory, carried intact — nothing dropped, nothing sanitized
  carried_traits: AcquiredTrait[]; // the COMPLETE trait list, carried intact
} {
  // A new chapter is a time-skip, not a personality wipe. Who a character BECAME — every memory,
  // every acquired trait, including the violent, the carnal, the dark, the appetites they developed
  // — is exactly what should persist. We carry the full memory and full traits forward UNCHANGED.
  // The only adjustment is resetting the trait reinforcement clock so decay measures from the new
  // chapter's start rather than instantly aging everything across the skip.
  const carried_traits = (traits ?? []).map((t) => ({ ...t, last_reinforced_turn: 1 }));
  const carried_memory: CharMemory = mem
    ? { ...mem, episodic: mem.episodic.map((m) => ({ ...m, last_accessed_turn: 1 })) }
    : { character_id: ident.character_id, core: [], episodic: [], beliefs: [], knows: [] };
  return { carried_memory, carried_traits };
}

export async function embodyCharacter(state: SaveState, targetId: string): Promise<{ ok: boolean; error?: string }> {
  if (targetId === "char_player") return { ok: false, error: "you're already playing as this character" };
  if (!state.characters[targetId]) return { ok: false, error: "no such character" };

  await pushSnapshot(state); // unravel-able, like everything else

  const turn = state.world.current_turn;
  const oldId = uid("char");
  const swap = (id: string): string =>
    id === "char_player" ? oldId : id === targetId ? "char_player" : id;

  const fromName = state.characters["char_player"].name;
  const toName = state.characters[targetId].name;

  // re-key the three per-character ledgers + identity card ids
  for (const map of [state.characters, state.condition, state.memory, state.traits] as Record<string, any>[]) {
    const a = map["char_player"], b = map[targetId];
    delete map["char_player"]; delete map[targetId];
    if (a !== undefined) map[oldId] = a;
    if (b !== undefined) map["char_player"] = b;
  }
  state.characters[oldId].character_id = oldId;
  state.characters["char_player"].character_id = "char_player";
  if (state.memory[oldId]) state.memory[oldId].character_id = oldId;
  if (state.memory["char_player"]) state.memory["char_player"].character_id = "char_player";
  // knows lists reference character ids — remap them
  for (const mem of Object.values(state.memory)) mem.knows = [...new Set((mem.knows ?? []).map(swap))];
  // theory-of-mind models are keyed by believer id and reference target ids — remap both.
  // Left stale, the new player body kept its old model of "the player" (now itself) and
  // every other mind kept modeling the wrong person.
  if (state.minds) {
    const remapped: typeof state.minds = {};
    for (const [mid, model] of Object.entries(state.minds)) {
      const nid = swap(mid);
      remapped[nid] = {
        character_id: nid,
        about: (model.about ?? [])
          .map((b) => ({ ...b, target: swap(b.target) }))
          .filter((b) => b.target !== nid), // nobody models themselves
      };
    }
    state.minds = remapped;
  }

  // the abandoned vessel becomes a full citizen: needs a social pulse + a want
  state.characters[oldId].gregariousness ??= 0.5;
  state.characters[oldId].drive ??= {
    goal: `work out what just happened to ${fromName}`, progress: 0, updated_turn: turn,
  };

  // every reference in the world graph
  for (const e of state.world.edges) { e.from = swap(e.from); e.to = swap(e.to); }
  // collapse any duplicate edges created by the swap (keep latest)
  const seen = new Set<string>();
  state.world.edges = state.world.edges.filter((e) => {
    const k = `${e.from}→${e.to}`;
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
  for (const r of state.world.rumors) {
    r.origin_char = swap(r.origin_char);
    if (r.about_char) r.about_char = swap(r.about_char);
    r.knowers = [...new Set(r.knowers.map(swap))];
    if (r.distorted) r.distorted = [...new Set(r.distorted.map(swap))];
  }
  for (const le of state.world.life_events ?? []) { le.a = swap(le.a); le.b = swap(le.b); }
  for (const cq of state.world.consequences) {
    if (cq.source_char) cq.source_char = swap(cq.source_char);
    if (cq.requires_actor) cq.requires_actor = swap(cq.requires_actor);
  }
  // the player now inhabits the target's body → the world's player_location is wherever that body is
  state.world.player_location = state.characters["char_player"].location ?? state.world.player_location;
  // rebuild room occupancy + scene from locations (shared derivation — filters the dead, honors sub-rooms)
  syncPresence(state);

  // both souls keep the moment — written neutrally; the fiction is yours to define
  state.memory["char_player"]?.episodic.push({
    turn, content: `A change of perspective: I now live as ${toName}. ${fromName} carries on elsewhere as their own person.`,
    importance: 7, emotional_charge: "vertigo", last_accessed_turn: turn,
  });
  state.memory[oldId]?.episodic.push({
    turn, content: `A strange gap in memory around this moment, and then ${fromName} is themselves again.`,
    importance: 7, emotional_charge: "unmoored", last_accessed_turn: turn,
  });

  (state.vessel_history ??= []).push({ turn, from_name: fromName, to_name: toName, time_label: state.world.current_time });
  return { ok: true };
}
