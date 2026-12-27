/**
 * SIMULATOR DIFF SCHEMA — for provider-side constrained decoding (structured outputs).
 * Everything optional except scene_summary/elapsed_minutes, mirroring the optional-key
 * contract. Kept permissive (`additionalProperties: true` at the root) so a model that
 * emits an extra harmless key doesn't get its whole diff rejected — the engine ignores
 * unknown keys anyway. Providers that don't support json_schema fall back to json_object
 * automatically inside `complete()`.
 */
const S = (props: Record<string, object>, required: string[] = []): object =>
  ({ type: "object", properties: props, required, additionalProperties: true });
const A = (items: object): object => ({ type: "array", items });
const str = { type: "string" }, num = { type: "number" }, strA = A({ type: "string" });

export const SIMULATOR_JSON_SCHEMA: object = S({
  scene_summary: str,
  elapsed_minutes: num,
  scene_changes: A(S({quote:str,resolves:str},["quote"])),
  scene_roles: A(S({name:str,quote:str,goal:str,actor_id:str,age:num,at_end:{type:"boolean"}},["name","quote"])),
  travel_quote: str,
  event_outcomes: A(S({id:str, outcome:{type:"string",enum:["occurred","cancelled"]},quote:str},["id","outcome","quote"])),
  unexplained: S({what:str,witnesses:strA},["what","witnesses"]),
  weather: str,
  player_location: str,
  locations: A(S({ char_id: str, place: str, said: str }, ["char_id", "place", "said"])),
  money: str,
  present: strA,
  facts: A(S({ char_id: str, injury_id: str, field: { type: "string", enum: ["fatigue","hunger","thirst","slept","condition_add","condition_remove","inventory_add","inventory_remove","wearing_add","wearing_remove","injury","injury_remove"] }, value: str }, ["char_id", "field", "value"])),
  psyche: A(S({ char_id: str, relaxation_delta: num, mood: str, states_add: strA, states_remove: strA }, ["char_id"])),
  edges: A(S({ from: str, to: str, warmth_delta: num, trust_delta: num, power_delta: num, attraction_delta: num, fear_delta: num, note: str, roles_set: strA }, ["from", "to"])),
  stations: A(S({ char_id: str, place: str, rank: num }, ["char_id", "rank"])),
  faults: A(S({ character: str, toward: str, about: str }, ["character", "toward", "about"])),
  aliases_add: A(S({ id: str, alias: str }, ["id", "alias"])),
  memories: A(S({ char_id: str, content: str, importance: num, emotional_charge: str, scheduled_time: str, anchor: str, core: { type: "boolean" }, when_label: str, anchor_rel: str }, ["char_id", "content"])),
  facts_learned: A(S({ char_id: str, fact: str, quote: str }, ["char_id", "fact"])),
  memory_recohere: A(S({ char_id: str, source_char: str, about: str, added_detail: str }, ["char_id", "about", "added_detail"])),
  traits: A(S({ char_id: str, label: str, origin: str, behavioral_impact: str, intensity: num }, ["char_id", "label"])),
  appearance: A(S({ char_id: str, value: str, permanent: { type: "boolean" } }, ["char_id", "value"])),
  drives_update: A(S({ char_id: str, goal: str, approach: str, progress: num, blocker: str, priority: num }, ["char_id", "goal"])),
  canon_add: strA,
  becoming_progress: A(S({ claim: str, moved: { type: "boolean" }, how: str, opposed: { type: "boolean" } })),
  track: strA,
  promises_new: A(S({ from: str, to: str, text: str, weight: num, due_time: str }, ["from", "to", "text"])),
  promises_resolved: A(S({ id: str, from: str, to: str, text: str, outcome: { type: "string", enum: ["kept", "broken"] } }, ["outcome"])),
  threads_update: A(S({ id: str, title: str, status: { type: "string", enum: ["active", "resolved"] }, description: str, tension: num }, ["title", "status"])),
  character_exits: A(S({ char_id: str, kind: { type: "string", enum: ["dead", "departed"] }, note: str }, ["char_id", "kind"])),
  texture_add: A(S({ char_id: str, item: str }, ["char_id", "item"])),
  player_self: strA,
  rumors_new: A(S({ content: str, truth: { type: "string", enum: ["true", "distorted", "false"] }, salience: num, origin_char: str, about_char: str, violent: { type: "boolean" } }, ["content"])),
  consequences_new: A(S({ requires_actor:str, description: str, fire_in_days: num, fire_in_hours: num, fire_in_turns: num, severity: { type: "string", enum: ["minor", "notable", "major"] }, source_char: str, location_trigger: str }, ["description"])),
  clocks_advance: A(S({ id: str, segments: num }, ["id"])),
  new_characters: A(S({ name: str, age: num, pronouns: str, height_cm: num, weight_kg: num, appearance_facts: str, background: str, core_traits: strA, values: strA, speech_pattern: str, texture: strA, gregariousness: num, capacity: num, attracted_to: str, taste: str, conscience: num, beauty: num, example_lines: strA, never_says: strA, attachment_style: str, under_threat: str, when_that_fails: str, soothed_by: str, drive_goal: str, drive_goals: strA, station: S({ place: str, rank: num }) }, ["name"])),
  rename: A(S({ who: str, new_name: str }, ["who", "new_name"])),
  bible_update: S({ political_situation: str, what_people_fear: str, technology_level: str, cultures_and_languages: str, magic_rules: str }),
  new_places: A(S({ name: str, description_facts: str }, ["name"])),
  places_update: A(S({ place: str, description_facts: str, note: str, population: S({ scale: num, who: str }, []) }, ["place", "description_facts"])),
  offscreen: strA,
  dialogue: A(S({ who: str, line: str }, ["who", "line"])),
  prose_check: S({
    story_starts: str,
    story_ends: str,
    not_story: strA,
    refused: { type: "boolean" },
    player_lines: strA,
    impossible: A(S({ who: str, sentence: str, why: str }, ["sentence"])),
    wiped: strA,
    overrun: { type: "string", enum: ["none", "preempt", "cascade"] },
    canned: strA,
    interior: strA,
    sayings: strA,
    stock: A(S({ phrase: str, sentence: str }, ["phrase"])),
    figures: strA,
    meta_talk: A(S({ who: str, line: str }, ["who", "line"])),
    narrated_back: strA,
    repeat_demand: str,
    missed_claim: S({ who: str, line: str }),
    body: A(S({ who: str, part: { type: "string", enum: ["penis", "vulva"] }, sentence: str }, ["who", "part"])),
    family: A(S({ who: str, relation: str, other: str, because: str, sentence: str }, ["who", "relation"])),
    player_third_person: strA,
    walked_in: A(S({ who: str, line: str }, ["who"])),
    declared_miss: S({ declaration: str, how: { type: "string", enum: ["hedged", "interrupted", "absent"] } }),
    setting: A(S({ sentence: str, motif: str, alone: { type: "boolean" } }, ["sentence"])),
  }),
}, ["scene_summary", "elapsed_minutes"]);
