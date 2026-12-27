import { CONVERSATION_STYLE, replayHistory, subjects, writerHistory } from "./conversation";
/** One narrator contract for plain and directed play. The scene planner picks
 * the immediate job. Chat history is a transport choice, never a second policy. */
import type {scenePlan} from "./scenePlan";
import { buildChatlogMessages } from "../llm";
import { clipText, words } from "./text";
import { POWER_RULE, POWER_SCENE } from "./power";
import { fearOf } from "./fear";
import { liveChapters } from "./chapters";
import type { SaveState, Identity, ActionMode, SocialEdge, EpisodicMemory } from "./types";
import { buildMessages } from "../llm";
import { contextHistory } from "./context";
import { detectWorldPronoun } from "./coerce";
import { retrieve } from "./memory";
import { populationOf } from "./population";
import { OPENING_SYSTEM, SCENE_FOOTER_INSTRUCTION, voiceCardsOn } from "./prompts";
import { selfStatedLine } from "./own";

const STORY_PROSE_BUDGET = 4800;
const PLAYER_LINES = 3;
const MEMORIES_PER_PERSON = 4;

export const PLAIN_NARRATOR_SYSTEM = `Continue this scene in present tense. Address the player as "you" and write other people in third person. The player’s line has already been said, so begin with the response without repeating it. Add no actions, words, decisions or inner thoughts for the player. In an action, only double quotes are spoken. Keep private thought, writing directions and unspoken intent outside everyone's knowledge. Leave the player's next decision to them.

The story itself is the final word on past events when older notes disagree. Apply the current action and any resolved outcome first. Keep each fact with the person who saw it, heard it or learned it. Respect barriers, distance, the senses and what each person is wearing. Carry changes forward until something actually alters them.

Character notes are private. When someone is clenched, their attention narrows to what feels unsafe. Let emotion change what they are willing to risk, say or finish. Give only what the player can perceive, without explaining the reasoning afterward.

${CONVERSATION_STYLE}`;

/* ─────────────────────────────── helpers ─────────────────────────────── */

const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

function warmthWords(w: number, who: string): string {
  if (w >= 70) return `loves ${who}`;
  if (w >= 45) return `is fond of ${who}`;
  if (w >= 20) return `likes ${who}`;
  if (w >= 5) return `is mildly well disposed toward ${who}`;
  if (w > -5) return `has no strong feeling about ${who} yet`;
  if (w > -20) return `is cool toward ${who}`;
  if (w > -45) return `dislikes ${who}`;
  return `resents ${who}`;
}

function trustWords(t: number): string {
  if (t >= 50) return "trusts them";
  if (t >= 20) return "is starting to trust them";
  if (t >= 0) return "is still deciding whether to trust them";
  if (t > -25) return "is wary of them";
  return "doesn't trust them at all";
}

/** Where someone is on the open-to-clenched range, as a description of the person. */
export function opennessWords(relaxation: number): string {
  const r = relaxation ?? 0;
  if (r <= -7) return "badly clenched: braced against everything, attention narrowed to the threat, running on old defences";
  if (r <= -3) return "tense and guarded: taking things carefully, quick to hear a threat, giving less than they're asked for";
  if (r < 3) return "in the middle: neither braced nor especially at ease";
  if (r < 7) return "fairly relaxed: attention wide, taking things as they come, easy to talk to";
  return "completely at ease: unguarded, joking, not watching what they say";
}

function edgeLine(e: SocialEdge | undefined, name: string, playerName: string): string {
  if (!e) return `${name} hasn't dealt with ${playerName} before.`;
  const roles = (e.roles ?? []).filter(Boolean);
  const bits = [
    // roles are what `from` is to `to`: Veth's "co-worker" means Veth is Rabi's co-worker
    roles.length ? `${name} is ${playerName}'s ${roles.join(" and ")}.` : "",
    `${name} ${warmthWords(e.warmth ?? 0, playerName)}, and ${trustWords(e.trust ?? 0)}.`,
    e.notes?.trim() ? `Lately: ${clean(e.notes)}` : "",
  ];
  return bits.filter(Boolean).join(" ");
}

/** Off means off. The plain narrator used to send the whole voice card, example lines included,
 *  whatever the Voice cards setting said, and the forge writes those lines in a voice nobody has:
 *  one save's wife got three fifty-word run-ons as her reference and talked in lectures. The rule is
 *  the directed narrator's, voiceCardsOn: a card the player wrote by hand (locked) still goes. */
function voiceBlock(state: SaveState, c: Identity): string {
  if (!voiceCardsOn(state, c)) return "";
  const v = c.voice;
  const samples=(v?.example_lines??[]).filter(l=>typeof l==="string" && l.trim());
  const short=samples.filter(l=>words(l).length<=24);
  const verbose=!c.voice_locked && samples.length>0 && !short.length;
  const lines: string[] = [];
  if (v?.diction) lines.push(`Words: ${clean(v.diction)}`);
  if (!verbose && v?.syntax) lines.push(`Sentences: ${clean(v.syntax)}`);
  if (v?.rhythm) lines.push(`Rhythm: ${clean(v.rhythm)}`);
  if (!verbose && v?.tics?.length) lines.push(`Habits of speech: ${v.tics.map(clean).join("; ")}`);
  if (v?.never_says?.length) lines.push(`Won't talk about: ${v.never_says.map(clean).join("; ")}`);
  const examples=c.voice_locked ? samples : short.slice(0,1);
  if (examples.length) lines.push(`Sounds like: ${examples.map((l) => `"${clean(l).replace(/^"|"$/g, "")}"`).join(" / ")}`);
  if (!verbose && !lines.length && c.speech_pattern) lines.push(clean(c.speech_pattern));
  return lines.length ? `How ${c.name} talks:\n  ${lines.join("\n  ")}` : "";
}

function list(label: string, xs: unknown): string {
  const arr = Array.isArray(xs) ? xs.map(clean).filter(Boolean) : clean(xs) ? [clean(xs)] : [];
  return arr.length ? `${label}: ${arr.join("; ")}` : "";
}

function memoryLines(state: SaveState, id: string, query: string): string {
  const mem = state.memory?.[id];
  if (!mem) return "";
  const turn = state.world.current_turn;
  const out: string[] = [];
  const count=Math.max(1,Math.min(MEMORIES_PER_PERSON,state.model_settings.context_memories_k ?? MEMORIES_PER_PERSON));
  const episodes = retrieve(mem, query, turn, count) as EpisodicMemory[];
  // in the order they happened, so a sequence reads as one
  episodes.sort((a, b) => (a.event_turn ?? a.turn ?? 0) - (b.event_turn ?? b.turn ?? 0));
  for (const m of episodes) out.push(`- ${m.when_label ? `${m.when_label}: ` : ""}${clean(m.content)}`);
  const facts = (mem.facts ?? []).filter((f) => !f.superseded_by).slice(-3);
  for (const f of facts) out.push(`- (takes as fact) ${clean(f.content)}`);
  const beliefs = (mem.beliefs ?? []).slice(-2);
  for (const b of beliefs) out.push(`- (believes) ${clean((b as { content?: string }).content ?? b)}`);
  return out.length ? `What ${state.characters[id]?.name} remembers:\n${Array.from(new Set(out)).map(x=>clipText(x,260)).join("\n")}` : "";
}

function stateNow(state: SaveState, id: string, fear=0): string {
  const cond = state.condition?.[id];
  if (!cond) return "";
  const p = cond.psyche;
  const bits: string[] = [];
  if (p) {
    if (fear<30 || p.relaxation<=-3) bits.push(`Right now ${state.characters[id]?.name} is ${opennessWords(p.relaxation)}.`);
    if (clean(p.mood)) bits.push(`Mood: ${clean(p.mood)}.`);
    if (p.active_states?.length) bits.push(`Carrying: ${p.active_states.map(clean).join(", ")}.`);
    if (p.state === "broken" || p.state === "shattered") bits.push(`They're at the end of what they can hold together.`);
    else if (p.state === "fracturing") bits.push(`They're starting to come apart under a long strain.`);
  }
  const body: string[] = [];
  if (cond.fatigue && cond.fatigue !== "fresh") body.push(cond.fatigue);
  if (cond.hunger && cond.hunger !== "fed") body.push(cond.hunger);
  if (cond.conditions?.length) body.push(...cond.conditions.map(clean));
  if (cond.injuries?.length) body.push(...cond.injuries.map((i) => clean((i as { description?: string }).description ?? JSON.stringify(i))));
  if (body.length) bits.push(`Body: ${body.join(", ")}.`);
  if (cond.wearing?.length) bits.push(`Wearing: ${cond.wearing.map(clean).join(", ")}.`);
  if (cond.inventory?.length) bits.push(`Has with them: ${cond.inventory.map((x) => clean(x.name)).join(", ")}.`);
  return bits.join(" ");
}

function personCard(state: SaveState, id: string, query: string, topic: string, background=false): string {
  const c = state.characters[id];
  if (!c) return "";
  const playerName = state.characters.char_player?.name ?? "the player's character";
  const edge = state.world.edges.find((e) => e.from === id && e.to === "char_player");
  const a = c.attachment;
  const available=subjects(c,topic,contextHistory(state).at(-1)?.narrator_prose ?? "");
  const want = clean(c.drive?.goal) || clean(c.current_goal);
  // What someone does under threat is only sent while they're tense. Sent every turn, a relaxed
  // wife's "asks Rabi directly whether he is upset" came out as a counsellor check-in at the till.
  const fear=fearOf(state,id);
  const underStrain = fear>=30 || (state.condition?.[id]?.psyche?.relaxation ?? 0) <= -3;
  const plan=state.world.plans?.[id];
  const privateAim=want || clean(plan?.goal);
  const doubt=clean(plan?.suspicion);
  if(background) return [c.name, stateNow(state,id,fear),fear>=30 ? "afraid of "+playerName : ""].filter(Boolean).join(" · ");
  const parts = [
    `### ${c.name} (${c.pronouns || "they/them"}, ${c.age ?? "age unknown"})`,
    clean(c.appearance_now) ? `Looks: ${clean(c.appearance_facts)} Right now: ${clean(c.appearance_now)}` : clean(c.appearance_facts) ? `Looks: ${clean(c.appearance_facts)}` : "",
    clean(c.background) ? `Background: ${clipText(clean(c.background),400)}` : "",
    list("What they're like", c.core_traits),
    list("What matters to them", c.values),
    list("Their ordinary life", available.texture), list("Their skills", available.skills),
    voiceBlock(state, c),
    a && underStrain ? `Under pressure: ${clean(a.under_threat)}${a.when_that_fails ? ` If that doesn't work: ${clean(a.when_that_fails)}` : ""}${a.soothed_by ? ` What settles them: ${clean(a.soothed_by)}` : ""}` : "",
    privateAim ? `Private motive, shown through choices: ${privateAim}${c.drive?.blocker ? ` (in the way: ${clean(c.drive.blocker)})` : ""}` : "",
    doubt ? `A private suspicion, possibly mistaken: ${doubt}` : "",
    c.knows_player_name === false ? `Doesn't know ${playerName}'s name.` : "",
    edgeLine(edge, c.name, playerName),
    fear>=10 ? `${c.name} is ${fear>=60 ? "terrified of" : fear>=30 ? "afraid of" : "uneasy around"} ${playerName}. Let that affect how much they risk or reveal.` : "",
    stateNow(state, id, fear),
    memoryLines(state, id, query),
  ];
  return parts.filter(Boolean).join("\n");
}

function playerCard(state: SaveState): string {
  const c = state.characters.char_player;
  if (!c) return "";
  const parts = [
    `### ${c.name}: the player's character, written as "you" (${c.pronouns || "they/them"}, ${c.age ?? "age unknown"})`,
    clean(c.appearance_now) ? `Looks: ${clean(c.appearance_facts)} Right now: ${clean(c.appearance_now)}` : clean(c.appearance_facts) ? `Looks: ${clean(c.appearance_facts)}` : "",
    clean(c.background) ? `Background (nobody in the world knows any of this unless the player's character has told them or it has happened in the story): ${clean(c.background)}` : "",
    list("What they're like", c.core_traits),
    list("Their ordinary life", c.texture),
    c.speech_pattern && voiceCardsOn(state, c) ? `How they talk: ${clean(c.speech_pattern)}` : "",
    selfStatedLine(state),
    stateNow(state, "char_player"),
  ];
  return parts.filter(Boolean).join("\n");
}

function worldBlock(state: SaveState): string {
  const wb = state.world_bible ?? ({} as SaveState["world_bible"]);
  const field = (label: string, v: unknown) => (clean(v) ? `${label}: ${clean(v)}` : "");
  const pro = detectWorldPronoun(state.world.canon);
  const playerPro = clean(state.characters.char_player?.pronouns);
  const pronounNote = pro
    ? `Pronouns: the people of this world use ${pro} for everyone, because their language has no other pronouns. That includes how they speak about the player's character${playerPro && playerPro !== pro ? `, even though the player's character uses ${playerPro}` : ""}. Nobody native to this world says he, him, his, she, her or hers.`
    : "";
  const themes = Array.isArray(wb.pressure_palette) && wb.pressure_palette.length
    ? `What life here tends to revolve around: ${wb.pressure_palette.map(clean).join("; ")}.` : "";
  const notMain = Array.isArray(wb.forbidden_as_primary) && wb.forbidden_as_primary.length
    ? `Never the main thing driving the story: ${wb.forbidden_as_primary.map(clean).join("; ")}.` : "";
  const parts = [
    `## The world: ${clean(wb.name) || "(unnamed)"}`,
    field("Era", wb.era),
    field("Technology", wb.technology_level),
    field(wb.god_mode ? "Ordinary magic rules (except the player)" : "Magic", wb.magic_rules),
    field("Peoples and languages", wb.cultures_and_languages),
    field("Land and climate", wb.climate_and_geography),
    field("Calendar and money", wb.calendar_and_currency),
    field("Politics", wb.political_situation),
    field("What people fear", wb.what_people_fear),
    field(wb.god_mode ? "Ordinary world restrictions (except declared effects)" : "Never in this world", wb.forbidden),
    field(wb.god_mode ? "Absent unless the player introduces it" : "Doesn't exist here", wb.absent),
    pronounNote,
    state.model_settings.narrator_style==="directed" ? themes : "",
    notMain,
    field("The player's standing direction for the story", wb.narrator_direction),
    field("Where the player wants the story to end up", wb.destination),
  ];
  const canon = Array.from(new Set((state.world.canon ?? []).map(clean).filter(Boolean))).flatMap(f=>{
    const record=state.world.canon_meta?.[f.toLowerCase()];
    if(!record)return [f];
    const witnesses=(record.witnesses??[]).filter(id=>state.world.present.includes(id) && id!=="char_player");
    if(!witnesses.length)return [];
    return [f+" (witnessed here by "+witnesses.map(id=>state.characters[id]?.name).filter(Boolean).join(", ")+")"];
  });
  if (canon.length) parts.push(`Established facts:\n${canon.map((f) => `- ${f}`).join("\n")}`);
  return parts.filter(Boolean).join("\n");
}

function placesBlock(state: SaveState, query: string): string {
  const places = Object.values(state.world.places ?? {}).filter((p) => p.id !== "loc_offscene");
  if (!places.length) return "";
  const here=state.world.places[state.world.player_location];
  const lines = places.filter(p=>p.id!==here?.id && (places.length<=10 || here?.site?.links?.includes(p.id) || query.toLowerCase().includes(p.name.toLowerCase()))).map((p) => `- ${p.name}${clean(p.identity) ? `: ${clean(p.identity)}` : ""}`);
  if (!lines.length) return "";
  return `## Places in this world\n${lines.join("\n")}\nA new place is only added when the story really goes somewhere that isn't part of any of these.`;
}

/** The story so far: recent turns as full prose, older ones as their one-line summaries. */
function storyWindow(state: SaveState, pairs?:{user:string;assistant:string}[]): string {
  const hist = writerHistory(state,contextHistory(state).slice(-32)).filter((h) => clean(h.narrator_prose) || clean(h.player_action));
  const playerName = state.characters.char_player?.name ?? "the player";
  const full: string[] = [];
  let used = 0;
  let cut = hist.length;
  const window=Math.min(10,Math.max(1,state.model_settings?.history_window ?? 5),pairs ? Math.max(2,state.model_settings.iframe_cadence || 6) : 10);
  const budget=state.model_settings?.token_budget || 0;
  const limit=budget>0 ? Math.min(STORY_PROSE_BUDGET,Math.max(800,budget)) : STORY_PROSE_BUDGET;
  for (let i = hist.length - 1; i >= Math.max(0,hist.length-window); i--) {
    const h = hist[i];
    if(h.physical?.place && h.physical.place!==state.world.player_location)break;
    const act = clean(h.player_action);
    const excerpt=clipText(h.narrator_prose || "",limit);
    const chunk = `${h.time_label ? `[${h.time_label}] ` : ""}${act ? `${playerName}: ${act}\n\n` : ""}${excerpt}`;
    if (used + chunk.length > limit && used) break;
    if (pairs && h.narrator_prose) pairs.unshift({user:act || "(continue)",assistant:excerpt});
    else full.unshift(chunk);
    used += chunk.length;
    cut = i;
  }
  const past=hist.slice(0,cut);
  const older = (past.length>18 ? [...past.slice(0,2),...past.slice(-16)] : past)
    .map(h=>clipText(`- ${h.time_label ? h.time_label+": " : ""}${clean(h.summary) || clean(h.player_action)}`,210));
  const chapters = liveChapters(state).filter((c) => (c.to_turn ?? 0) < (hist[cut]?.turn ?? Infinity));
  const parts: string[] = ["## The story so far"];
  if (chapters.length) parts.push(chapters.slice(-3).map((c) => `${c.title}: ${clipText(clean(c.summary),360)}`).join("\n"));
  if (older.length) parts.push(`Earlier, in short:\n${older.join("\n")}`);
  if (full.length) parts.push(full.join("\n\n---\n\n"));
  else if (!hist.length) parts.push("(The story begins now.)");
  return parts.join("\n\n");
}

export function storyBlock(state:SaveState):string { return storyWindow(state); }

function sceneBlock(state: SaveState, query:string, personal:boolean): string {
  const w = state.world;
  const place = w.places?.[w.player_location];
  const playerName = state.characters.char_player?.name ?? "the player's character";
  const present = (w.present ?? []).filter((id) => id !== "char_player" && state.characters[id]);
  const pop = populationOf(place);
  const others = Object.entries(state.characters)
    .filter(([id, c]) => id !== "char_player" && c.status !== "dead" && c.status !== "departed" && !present.includes(id) && c.location && query.toLowerCase().includes(c.name.toLowerCase()))
    .map(([, c]) => `${c.name} (${c.location === "loc_offscene" ? "somewhere else" : w.places?.[c.location!]?.name ?? "somewhere else"})`);
  const threads = (w.threads ?? []).filter((t) => t.status === "active");
  const parts = [
    `## Now`,
    `${clean(w.current_time)}${clean(w.weather) ? `, ${clean(w.weather)}` : ""}.`,
    place ? `Where: ${place.name}.${clean(place.identity) ? ` ${clean(place.identity)}` : ""}${clean(place.description_facts) ? ` ${clean(place.description_facts)}` : ""}` : "",
    pop && !personal ? `Ordinarily around here: ${clean(pop.who)}. They're background people with no names or stories of their own.` : "",
    present.length
      ? `Here with ${playerName}: ${present.map((id) => state.characters[id].name).join(", ")}. Nobody else is here unless you write them arriving.`
      : `${playerName} is alone here.`,
    others.length ? `Not here (they can't see or hear this scene): ${others.join(", ")}.` : "",
    !personal && threads.length ? `Things going on in the world:\n${threads.slice(-4).map((t) => `- ${clean(t.title)}`).join("\n")}` : "",
  ];
  return parts.filter(Boolean).join("\n");
}

/** Pull what the player's character said out loud, in their own words, from recent turns. */
export function playerSpokenLines(state: SaveState, max = PLAYER_LINES): string[] {
  const out: string[] = [];
  const hist = replayHistory(state,contextHistory(state).slice(-32));
  for (let i = hist.length - 1; i >= 0 && out.length < max; i--) {
    const said = [...String(hist[i].player_action ?? "").matchAll(/["\u201c]([^"\u201c\u201d]{2,400})["\u201d]/g)].map((m) => clean(m[1])).filter(Boolean);
    for (let j = said.length - 1; j >= 0 && out.length < max; j--) out.unshift(said[j]);
  }
  return out;
}

/** Turn zero uses the same world, cast and location as play. There is no
 * player action to answer, earlier draft to replay or turn footer to record. */
export function openingMessages(state:SaveState, model:string) {
  const present = state.world.present.filter(id=>id!=="char_player" && state.characters[id]);
  const setting = [worldBlock(state), state.world_bible.tone, playerCard(state)].filter(Boolean);
  const scene = [
    sceneBlock(state,"",false),
    ...present.map(id=>personCard(state,id,"","")),
    "Keep motives private. Show what the player can perceive and leave their first action to them. Write just the opening scene.",
  ];
  return buildMessages(OPENING_SYSTEM,setting.join("\n\n"),scene.join("\n\n"),model);
}

/** Assemble the shared narrator request in the selected history format. */
export function plainNarratorMessages(state: SaveState, action: string, mode: ActionMode, worldNow: string[] = [], lifeNow = "", record = "", conversation = "", plan?: ReturnType<typeof scenePlan>): any[] {
  const present = (state.world.present ?? []).filter((id) => id !== "char_player" && state.characters[id]);
  const query = `${action} ${writerHistory(state,contextHistory(state).slice(-1))[0]?.narrator_prose ?? ""}`.slice(0, 2000);
  const stable = [
    worldBlock(state),
    placesBlock(state,query),
    `## The player's character\n${playerCard(state)}`,
  ].filter(Boolean).join("\n\n");
  const people = present.length
    ? `## The people here\n${present.map((id) => personCard(state,id,query,action,!!plan?.listener && plan.listener!==id)).join("\n\n")}`
    : "";
  const input = `## What the player does now\n${action}`;
  const happening = worldNow.length ? `## In the world this turn\n${worldNow.map((l) => `- ${l}`).join("\n")}` : "";
  // Near the end, beside the input: in the middle of the request a want reads as reference and
  // goes unwritten (see habitDirective).
  const life = lifeNow.trim() ? `## What the player has set going in these people's lives\n${lifeNow.trim()}` : "";
  // The record of a disputed night sits beside the input, where it is an instruction. See record.ts.
  const active = state.world_bible?.god_mode && (mode==="do" || mode==="story");
  const system = active ? PLAIN_NARRATOR_SYSTEM+"\n\n"+POWER_RULE : PLAIN_NARRATOR_SYSTEM;
  const chat=state.model_settings.narrator_style==="directed" && state.model_settings.context_mode==="chatlog";
  const pairs:{user:string;assistant:string}[]=[];
  const history=storyWindow(state,chat ? pairs : undefined);
  const volatile = [history, sceneBlock(state,query,plan?.kind==="exchange"), happening, people, life,
    record.trim(), conversation, active && (!plan || plan.kind==="effect" || plan.kind==="danger") ? POWER_SCENE : "", input]
    .filter(Boolean).join("\n\n") + SCENE_FOOTER_INSTRUCTION;
  if(chat)return buildChatlogMessages(system,stable,pairs,volatile,state.model_settings.narrator_model);
  return buildMessages(system, stable, volatile, state.model_settings.narrator_model);
}
