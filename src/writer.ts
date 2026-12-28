import { speech } from "./conversation"
import { arrivalSeed } from "./arrival"
import { candidates, live } from "./lives"
import { play } from "./engine"
import {
  activity,
  traces,
  clean,
  copy,
  day,
  facts,
  here,
  label,
  time,
  view,
  validateSeed,
  type World,
} from "./world"
export interface Config {
  key: string
  model: string
  online: boolean
  offscreen?: number
}
export const defaults: Config = { key: "", model: "", online: false }
async function request(config: Config, system: string, context: unknown, signal: AbortSignal, budget: number) {
  if (!config.key || !config.model) throw Error("Set your OpenRouter key and model in Settings.")
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + config.key, "X-Title": "Weft" },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: JSON.stringify(context) },
      ],
      max_tokens: budget,
      temperature: system === reader ? 0.25 : 0.83,
      reasoning: { enabled: false },
      response_format: { type: "json_object" },
    }),
    signal,
  })
  if (!response.ok)
    throw Error("OpenRouter returned " + response.status + ". Check your key, model and credit.")
  const data = await response.json()
  const visible = data.choices?.[0]?.message?.content
  const text = Array.isArray(visible)
    ? visible
        .filter((p) => p.type === "text")
        .map((p) => p.text)
        .join("")
    : clean(visible, 30000)
  if (!text) throw Error("The writer returned no visible text.")
  try {
    return { result: JSON.parse(text.trim()), model: clean(data.model) || config.model }
  } catch {
    throw Error("The writer returned an unreadable reply.")
  }
}
const forge = `Build a setting that exists before a visitor arrives. Describe the physical surroundings and the ordinary work residents are doing for themselves. Leave the visitor out of the cast, local history and everyone’s goals. Keep the player's brief authoritative. The player decides who they are, how they got here and whether to get involved.
Return JSON with name, commonKnowledge (only the era and ordinary local knowledge, excluding secrets and visitor details), landscape (terrain visible from a height), places (five objects with name, scene (a physical description in third person) and exits (neighboring zero-based place indices forming a connected map)) and people (six to ten objects with name, role, pronouns (he/him, she/her or they/them consistent with identity and group size), location and destination as zero-based place indices, goal, work as a present-tense verb phrase without a subject or final period, and line as a casual greeting to a stranger). Place 0 is the starting location. No opening story or assigned task.`
export async function generate(config: Config, brief: string, signal: AbortSignal) {
  const { result } = await request(config, forge, { brief }, signal, 5800)
  return arrivalSeed(validateSeed({ ...result, premise: brief, opening: "", event: undefined }), brief)
}

const reader = `Interpret the complete move in context. Return only JSON. A new arrival has no assumed history or mission. Act can combine actions and speech. Distinguish actual deeds, speech, private thought, conditions and hypothetical examples. Make happen establishes the declared change. Honor directly performed extraordinary feats in Act too. Ability confers no rank, obligation or public knowledge.
Return {kind,view,targets,observations,speaker,minutes}. Set kind to speech for dialogue alone even in Act, mixed for speech with actions, or action. For speech use an empty view. Leave thoughts and private asides out of heard.
Continue from the current moment. The surroundings and earlier events are already on the page. In view give only new physical developments or details the player specifically examines. Skip recaps of the location, clothing, and bystanders. Use exact IDs for targets affected directly, respecting explicit selection. Give elapsed minutes. In view, show physical results from the player's final viewpoint in natural second person. Follow the full move including departures. Answer what they look for. Keep exact item identities here. Leave the player's decisions open. Leave dialogue and individual reactions to the next pass. Explicit target "all" means everyone here, "world" means the environment, an empty selection leaves targets to context.
observations is an array of {id,seen,heard,fear} for each conscious local who actually noticed something. Write only sensory evidence in their own era's terms. Separate a strange object's appearance from its name, function, ownership or cause. Only give each listener words actually heard. Account for concealment and attention. Fear is a signed change. For directed speech choose the addressed listener's ID as speaker. Otherwise choose one witness if a reaction fits, or null.
Include only applicable changes: movement:{kind:"ground"|"outside"|"aboard"|"airborne",place:map index if known,vehicle,companions:[IDs]} for final position, items (full list carried after a change), state (new physical condition of targets only: well, injured, frozen, burning, dead or gone), stopped (time frozen), weather, moons, lasting (persist a lasting change), retire (indices of prior facts superseded). Use the current state over old descriptions.`
const audience = `Identify the listener being addressed from the available people. Choose a single plausible respondent if speaking to a group. Return only JSON {"speaker":"person ID"}.`
const reaction = `Write one person's next observable response using only their own experience. They have a life here. Let surprise, fear or curiosity interrupt what they were doing when appropriate. A stranger owes them nothing. Respond directly to the latest words, including corrections or insults. Prior turns have already happened. Let the answer come first. Speech alone is often enough. Include physical detail only for a new, consequential gesture or change. Skip descriptions of the setting, repeated gestures and recaps of the exchange. If you choose silence, give a specific visible response. Keep private motives private and respect what they cannot know. Let their behavior carry the emotion. Stop when the player could respond.
Return JSON with detail (their visible behavior in third person), and words (just their speech). At least one must be present. Allow a few paragraphs when warranted. If their understanding changes, set belief to a short private impression in their own terms, preserving uncertainty. If their plans change, update next (their own private goal), destination (place index for a later trip), trust (change from -5 to 5).`
function situation(w: World) {
  const e = w.journal.at(-1)!
  return {
    setting: w.premise,
    shared: w.known,
    day: day(w.clock),
    time: time(w.clock),
    weather: w.weather,
    moons: w.moons,
    stopped: w.stopped,
    viewpoint: view(w).name,
    localReference: w.journey ? undefined : w.places[w.place].scene,
    visibleHere: w.journey ? undefined : traces(w, w.place),
    ongoing: here(w).flatMap((p) => (activity(w, p) ? [{ id: p.id, activity: activity(w, p) }] : [])),
    journey: w.journey,
    terrain: w.landscape,
    places: w.places.map((p) => p.name),
    inventory: w.belongings,
    people: w.people.map(({ id, name, role, state, location }) => ({ id, name, role, state, location })),
    here: here(w).map((p) => p.id),
    focus: w.focus,
    facts: facts(w)
      .slice(-24)
      .map(({ turn, text, targets }) => ({ index: turn, text, targets })),
    recent: w.journal
      .slice(-6, -1)
      .filter((h) => h.command)
      .map((h) => ({
        mode: h.command!.mode,
        move: h.command!.text.slice(0, 500),
        speaker: h.voice,
        reply: h.reply?.slice(0, 350),
        location: h.place,
      })),
    move: e.command,
  }
}
// Only the witness's own account crosses this boundary. Old journals and
// generic memories may contain unfiltered moves from earlier releases.
export function context(w: World) {
  const e = w.journal.at(-1)!
  // Speech takes place before this minute's departures. A person can answer on the way out.
  const at = e.conversation && e.before ? e.before : w
  const p = here(at).find((p) => p.id === e.voice)
  if (!p || !e.perception?.[p.id]) return
  const past = w.journal
    .slice(0, -1)
    .flatMap((h) => {
      const evidence = h.perception?.[p.id]
      return evidence
        ? [{ observed: evidence, response: h.voice === p.id ? (h.reply ?? h.automatic?.at(-1)) : undefined }]
        : []
    })
    .slice(-10)
  return {
    setting: w.commonKnowledge,
    localNews: p.localNews,
    knownAboutVisitor: w.known || (past.length ? undefined : "No prior acquaintance"),
    place: {
      name: at.places[p.location].name,
      visible: e.conversation ? undefined : traces(at, p.location),
    },
    places: w.places.map((x) => x.name),
    speaker: {
      name: p.name,
      pronouns: p.pronouns,
      role: p.role,
      goal: p.goal,
      belief: p.belief,
      work: activity(at, p) ?? (past.length ? undefined : p.work),
      mood: label(p),
      state: p.state,
      trust: p.trust,
    },
    past,
    perceived: e.perception[p.id],
  }
}
export async function enrich(
  base: World,
  config: Config,
  signal: AbortSignal,
  checkpoint?: (w: World) => Promise<void>,
) {
  let w = copy(base),
    e = w.journal.at(-1)!
  if (!config.online || !e.command || signal.aborted) return w
  if (e.needsReply) {
    const input = context(w)
    if (input) await respond(w, config, signal, input)
    return w
  }
  if (e.offscreen) return w
  const runResidents = () =>
    live(w, config.offscreen, signal, (system, input, ctrl, budget) =>
      request(config, system, input, ctrl, budget),
    )
  // For a long wait, give due actors the chance to change a scheduled outcome.
  // Commit one journal entry with the original snapshot even if a request fails.
  if (e.pending && e.command.mode === "Wait") {
    delete e.pending
    if (candidates(w, config.offscreen).length) await runResidents()
    w.journal.pop()
    w = play(w, e.command)
    w.revision = base.revision
    const final = w.journal.at(-1)!
    final.before = e.before
    final.offscreen = e.offscreen
    if (!e.offscreen && !signal.aborted) await runResidents()
    return w
  }
  const interpreting = e.pending
  if (interpreting) {
    try {
      const prior = copy(w)
      prior.journal.pop()
      const cmd = e.command
      const { result, model } =
        cmd.mode === "Speak"
          ? {
              model: undefined,
              result: await speech(prior, cmd, async (people) => {
                const choice = await request(
                  config,
                  audience,
                  { words: cmd.text, people: people.map(({ id, name, role }) => ({ id, name, role })) },
                  signal,
                  120,
                )
                return choice.result?.speaker
              }),
            }
          : await request(config, reader, situation(w), signal, 3000)
      if (signal.aborted) throw Error("Stopped.")
      if (!result || typeof result !== "object" || Array.isArray(result)) throw Error("Missing turn data.")
      w = play(prior, e.command, result)
      w.revision = base.revision
      e = w.journal.at(-1)!
      e.model = model
    } catch (err) {
      e.notice = signal.aborted
        ? "Stopped. Move saved."
        : (err instanceof Error ? err.message : "Writer unavailable.") + " Move saved."
      return w
    }
  }
  const input = interpreting ? context(w) : undefined
  if (!input && !candidates(w, config.offscreen).length) return w
  if (input) e.needsReply = true
  if (interpreting) await checkpoint?.(w)
  if (signal.aborted) return w
  await Promise.all([input ? respond(w, config, signal, input) : undefined, runResidents()])
  return w
}
async function respond(
  w: World,
  config: Config,
  signal: AbortSignal,
  input: NonNullable<ReturnType<typeof context>>,
) {
  const e = w.journal.at(-1)!
  try {
    const { result, model } = await request(config, reaction, input, signal, 1800)
    if (signal.aborted) throw Error("Stopped.")
    const p = w.people.find((p) => p.id === e.voice)!
    const detail = clean(result.detail, 1600),
      words = clean(result.words, 1100)
    if (!detail && !words) throw Error("Empty character response.")
    delete e.needsReply
    delete e.notice
    e.reply = words
    const line = words ? "“" + words + "”" : ""
    e.automatic = (e.conversation ? [line, detail] : [detail, line]).filter(Boolean)
    e.model = model
    if (clean(result.belief)) p.belief = clean(result.belief)
    if (clean(result.next)) p.goal = clean(result.next)
    if (
      Number.isInteger(result.destination) &&
      w.places[result.destination] &&
      result.destination !== p.location
    )
      p.destination = result.destination
    if (Number.isFinite(result.trust))
      p.trust = Math.min(100, Math.max(-100, p.trust + Math.max(-5, Math.min(5, result.trust))))
    if (words) p.memories = [...p.memories, "Said: " + words].slice(-12)
  } catch (err) {
    e.notice = signal.aborted
      ? "Writer stopped. Move saved."
      : (err instanceof Error ? err.message : "Reaction unavailable.") + " Move saved."
  }
}
