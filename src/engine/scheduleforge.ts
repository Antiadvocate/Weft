import { worldLaws } from "./resolution";
/**
 * SCHEDULEFORGE — reading a person's week off the life they already have.
 *
 * The schedule model (engine/schedule.ts) is deliberately dumb: given hours and a place, it moves
 * people. What it cannot do is decide that the man whose background says "kept the ledgers for a
 * shipping house until the fire" is at a counting-house from seven, or that the woman whose drive is
 * "get the boy into the school before the term closes" is at the school gate on the days it admits.
 * Typing that in by hand is possible and is what the editor is for; asking for it is one cheap call.
 *
 * THIS IS A READING, NOT AN INVENTION, and that distinction is the whole design — the same one
 * traitforge is built on. A schedule generated freely produces a stranger: a barista with a gym
 * habit in a world with no coffee and no gyms, or a soldier who has acquired a second job the story
 * never gave him. What is wanted is the week that is ALREADY IMPLIED by the background, the drives,
 * the standing wants and the places the world actually contains — written down, with hours on it,
 * so the engine can act on it. If the card does not imply a job, the honest output is a short week
 * of ordinary obligations, or none at all.
 *
 * The weekday/weekend question is answered by the setting rather than assumed. A five-day week with
 * two off is an industrial arrangement; a fishing village has tides, a farm has seasons, a temple
 * has holy days. The prompt asks for whichever of those the world supports and the model gets an
 * explicit day-list to express it with.
 */
import { buildMessages, complete, safeJson } from "../llm";
import { hasAuthored, liveAuthored } from "./authored";
import { newBlock, normalizeDays, parseClock } from "./schedule";
import type { SaveState, Schedule, ScheduleBlock } from "./types";
import { clipText } from "./text";

const SCHEDULE_SYSTEM = `You write down the week that one character already has, using only what you were given.

Everything you write has to come from something you were given: their background, their work, what they want, their obligations, the world's technology and politics, and the places that exist. If their card doesn't say they have a job, they don't have one, so don't hand them a job just to fill in the form. Someone with no work still has a week: a meal they eat with someone, a duty, a market day, somewhere they always are at a certain time.

A block is somewhere this person has to be, at times that repeat. Leave out what they want, because that's somewhere else on their card, and don't write out a plan of their day. A block is something like a shift, a watch, a round, a religious service, lessons, or the hours they have to keep a shop open.

Write one to three blocks, and almost never four. Keep the week sparse. The story happens in the gaps, and the player can never reach a character whose week is completely full. If one block sums up their week, write one.

The shape of the week depends on the world. A five-day working week with two days off is an industrial arrangement, and it only belongs in a world that has one. Otherwise use whatever this world actually runs on: every day (a farm, a kitchen, a watch), particular named days (a market on Tuesdays and Fridays, a service on Sunday), or a rest day the setting has a name for. Choose "days" to match.

The hours have to fit the world too. Work before industry starts at first light and stops at dark, a night watch is at night, and an office keeps office hours. Don't write 09:00 to 17:00 into a world that has no clocks to tell that time.

"why" is the most important field. It says, in one plain sentence, why this is part of this person's life, based on their background or what they're trying to get. For example: "it is the only yard that took a man off the boats", "she is the only one in the house who can read the weights", or "he goes because his mother's name is on the roll and someone has to answer to it". Never write something like "because he is a blacksmith".

"where" has to name a place from the list when one fits, copied exactly. Only name a new one when the week really needs somewhere the world doesn't have yet, and then name it the way a person would say it out loud, as a whole place (a building, a yard, a stretch of road) and never as a room inside one.

"how" is how they get there, like the walk, the tram, the cart, or whose horse. Write one short phrase, the way the person would say it.

For "rigidity", use "mandatory" only when missing it would seriously hurt them (losing pay, rank, custody or freedom). "expected" is the normal case, and "optional" is something they do most days and can skip.

Fill in "stakes" only for mandatory blocks: what missing it actually does to them, in concrete terms, in a few words.

Reply with only this JSON:
{"home":"the place they go back to when nothing else needs them, using a name from the place list if one fits","note":"one short line about their week that the blocks can't express, or empty","blocks":[{"what":"","why":"","where":"","how":"","start":"HH:MM","end":"HH:MM","days":"daily | weekdays | weekends | [0-6 where 0=Sunday]","rigidity":"optional|expected|mandatory","stakes":""}]}`;

export interface ForgedSchedule {
  name: string;
  blocks: number;
  schedule: Schedule;
}

/** Everything the model is allowed to reason from. Deliberately excludes the player: a week is a
 *  fact about someone's own life, and a schedule written with the protagonist in view is a schedule
 *  whose every hour turns out to be convenient. */
function brief(state: SaveState, id: string): string {
  const c = state.characters[id];
  const b = state.world_bible ?? ({} as SaveState["world_bible"]);
  const places = Object.values(state.world.places ?? {})
    .filter((p) => p.id !== "loc_offscene")
    .map((p) => `- ${p.name}${p.description_facts ? `: ${clipText(p.description_facts, 150)}` : ""}`)
    .join("\n");
  const wants = [
    c.drive?.goal,
    ...(c.drive_queue ?? []).map((d) => d?.goal),
    ...(hasAuthored(c) ? liveAuthored(c).map((a) => a.goal) : []),
  ].filter(Boolean).join("; ");
  const here = state.world.places[c.location ?? ""]?.name;

  return [
    `NAME: ${c.name}, age ${c.age}${c.pronouns ? ` (${c.pronouns})` : ""}`,
    `SETTING: ${b.name ?? ""} — ${b.era ?? ""}`,
    `WHAT THIS WORLD CAN DO: ${b.technology_level ?? ""}`,
    `HOW IT MEASURES TIME AND MONEY: ${b.calendar_and_currency ?? "unstated"}`,
    `CLIMATE AND GROUND: ${b.climate_and_geography ?? ""}`,
    `POLITICS: ${b.political_situation ?? ""}`,
    `BACKGROUND (this is where their week comes from): ${c.background ?? ""}`,
    c.life_history?.trim() ? `WHAT HAS HAPPENED TO THEM SINCE: ${clipText(c.life_history, 700)}` : "",
    `AS A PERSON: ${(c.core_traits ?? []).join("; ")}`,
    (c.values ?? []).length ? `HOLDS TO: ${(c.values ?? []).join(", ")}` : "",
    Object.keys(c.skills ?? {}).length ? `CAN DO: ${Object.entries(c.skills).map(([k, v]) => (v ? `${k} (${v})` : k)).join("; ")}` : "",
    wants ? `WHAT THEY ARE TRYING TO GET AT THE MOMENT (their week should leave room for this alongside everything else): ${wants}` : "",
    here ? `WHERE THEY ARE RIGHT NOW: ${here}` : "",
    `\nPLACES THAT EXIST (use these names exactly where one fits):\n${places}`,
    `\nIT IS NOW: ${state.world.current_time}${b.start_date ? ` (calendar starts ${b.start_date})` : " (no calendar is kept, so the week runs from Day 1)"}`,
  ].filter(Boolean).join("\n");
}

/**
 * Write one character's week. Returns null on any failure, leaving them exactly as they were —
 * a character with no schedule behaves the way every character behaved before this existed, so
 * failing closed costs nothing.
 */
export async function forgeSchedule(state: SaveState, charId: string, model: string): Promise<ForgedSchedule | null> {
  const c = state.characters?.[charId];
  if (!c || charId === "char_player") return null;

  let raw: { home?: string; note?: string; blocks?: Partial<ScheduleBlock>[] } = {};
  try {
    const msgs = buildMessages(SCHEDULE_SYSTEM, worldLaws(state.world_bible)+"\nCHARACTER:", brief(state, charId), model);
    const out = await complete(msgs, model, model, true, 1200);
    raw = safeJson<typeof raw>(out.text, {});
  } catch {
    return null;
  }

  const blocks = (raw.blocks ?? [])
    .filter((b) => String(b?.what ?? "").trim() && String(b?.where ?? "").trim())
    // Hours arrive as "HH:MM" strings; a block whose times cannot be read is dropped rather than
    // defaulted, because a silently-wrong hour puts somebody at work at midnight for the rest of the
    // save and looks exactly like the feature not working.
    .filter((b) => parseClock(b.start) !== null && parseClock(b.end) !== null)
    .map((b) => newBlock({ ...b, what: String(b.what), where: String(b.where), days: normalizeDays(b.days) }))
    .slice(0, 4);
  if (!blocks.length) return null;

  const schedule: Schedule = {
    blocks,
    home: clipText(raw.home, 110) || undefined,
    note: clipText(raw.note, 300) || undefined,
  };
  c.schedule = schedule;
  // A WEEK IS UPKEEP. An untracked character is one the engine spends nothing on — the same reason
  // authoring a want tracks somebody, and with more force here: an unfollowed character's schedule
  // would move them around a world nobody is watching, for nothing.
  c.tracked = true;
  return { name: c.name, blocks: blocks.length, schedule };
}
