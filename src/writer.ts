import { awake, clean, copy, day, facts, here, label, time, validateSeed, type World } from "./world"
export interface Config {
  key: string
  model: string
  online: boolean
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
      temperature: 0.83,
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
const forge =
  "Build an original, lived-in setting for interactive fiction from the player's brief. Respect named relationships, ages, titles, pronouns and period. Begin with a concrete activity already in progress. Address the player as you, leave their choices open and show only what is visible. Give each person a distinct private goal. Return JSON only with event (object with actor, the zero-based index of a person, action describing what happens when they reach their destination, blocked describing the visible result if they never arrive), name, premise, opening (two or three natural paragraphs separated by newlines), places (five objects with name and scene, a short physical description), and people (six to ten objects with name, role, pronouns, location and destination as zero-based place indices, goal, work as a present-tense verb phrase without a subject, and line as a short spoken reply). The player starts at place 0 with at least one other person. Keep the player out of people."
export async function generate(config: Config, brief: string, player: string, signal: AbortSignal) {
  const response = await request(config, forge, { brief, player }, signal, 5800)
  const seed = validateSeed(response.result)
  seed.premise = brief + "\n" + seed.premise
  return seed
}
const scene =
  "Write the next perceptible response in an interactive story. The engine has already saved the player's move. Act describes an ordinary character’s actions. Speak is dialogue. Make happen establishes an outcome, however unusual. It is a private writing direction. Treat the event as real without assigning it to the player or giving them a special status unless they explicitly do it. Describe the new physical result if missing from recorded events, then its consequences. Never undo, judge or repeat recorded events. Let one concrete detail carry the scene. Allow silence, interruption and emotion. Give a direct answer to a question. Private wants change behavior and stay private. Use only the supplied people and their own knowledge. Speak to the player as you. Leave their next choice open. Write one or two natural paragraphs, longer when invited. Return JSON only with detail (visible action or surroundings, no dialogue), words (a line from the designated speaker or empty), and optionally next (the speaker's new private goal), destination (a known place they will visit later), and trust (a change from -5 to 5). Nobody moves between places in your prose."
export function context(w: World) {
  const e = w.journal.at(-1)!
  const locals = here(w),
    visible = locals.filter((p) => e.witnesses.includes(p.id) && awake(p))
  const speaker =
    w.stopped || (e.command?.mode === "Speak" && !visible.some((p) => p.id === e.voice))
      ? undefined
      : (visible.find((p) => p.id === e.voice) ?? visible.find((p) => e.targets.includes(p.id)) ?? visible[0])
  const history = w.journal
    .slice(0, -1)
    .filter((h) => (speaker ? h.witnesses.includes(speaker.id) : h.place === w.place))
    .slice(-5)
  return {
    world: w.premise,
    privatePlayerBackground: w.player,
    day: day(w.clock),
    time: time(w.clock),
    weather: w.weather,
    moons: w.moons,
    place: w.places[w.place],
    places: w.places.map((p) => p.name),
    stopped: w.stopped,
    cast: locals.map((p) => ({
      name: p.name,
      pronouns: p.pronouns,
      role: p.role,
      state: p.state,
      attitude: label(p),
    })),
    speaker: speaker
      ? {
          name: speaker.name,
          privateGoal: speaker.goal,
          memories: speaker.memories,
          destination: w.places[speaker.destination].name,
        }
      : null,
    prior: history.map((h) => [h.command?.text, ...h.lines, ...(h.automatic ?? [])].join(" ").slice(0, 700)),
    established: facts(w)
      .filter(
        (f) =>
          f.turn !== w.journal.length - 1 &&
          (f.channel === "moons" || f.channel === "weather" || !speaker || f.witnesses.includes(speaker.id)),
      )
      .slice(-24)
      .map((f) => f.text),
    move: e.command?.text,
    mode: e.command?.mode,
    targets: w.people.filter((p) => e.targets.includes(p.id)).map((p) => p.name),
    recorded: e.lines,
  }
}
const veto =
  /\b(nothing (?:happens|changes|catches|comes of|happened|at all)|no effect|(?:doesn['’]t|does not|didn['’]t|fails? to) (?:work|happen|catch|ignite|change|take effect)|as an ai|i (?:can['’]t|cannot) (?:assist|comply|fulfill)|still standing there, exactly)\b/i
const invalid = (s: string) =>
  veto.test(s) || /<(?:think|analysis|reasoning)|\b(?:system prompt|assistant:)/i.test(s)

// This optional pass can add a reaction and change a living speaker's plans.
// It has no write access to events, identities, physical state or the clock.
export async function enrich(base: World, config: Config, signal: AbortSignal): Promise<World> {
  const w = copy(base),
    e = w.journal.at(-1)!
  if (!config.online || !e.command) return w
  try {
    const input = context(w)
    const { result, model } = await request(config, scene, input, signal, 2200)
    if (signal.aborted) throw Error("Stopped.")
    const p = w.people.find((p) => p.name === input.speaker?.name)
    const detail = clean(result.detail, 1600),
      words = p ? clean(result.words, 900).replace(/^[“"]|[”"]$/g, "") : ""
    if ((!detail && !words) || invalid(detail + " " + words))
      throw Error("Kept the simulation because the writer gave no usable reaction.")
    const wrong = w.people.some((a) => {
      const line = detail.toLowerCase(),
        at = line.indexOf(a.name.toLowerCase())
      if (at < 0) return false
      if (
        !awake(a) &&
        /\b(says|asks|laughs|replies|smiles|nods|walks|shouts)\b/i.test(
          line.slice(at + a.name.length, at + a.name.length + 19),
        )
      )
        return true
      if (a.state === "gone" || a.location !== w.place) return true
      const next = line
        .slice(at + a.name.length)
        .split(/[.!?]/, 2)
        .join(" ")
      return (
        here(w).length === 1 &&
        ((a.pronouns === "he/him" && /\b(she|her|herself)\b/i.test(next)) ||
          (a.pronouns === "she/her" && /\b(he|his|himself)\b/i.test(next)))
      )
    })
    if (wrong) throw Error("Kept the simulation because the writer mixed up the cast.")
    e.automatic = [detail, words ? "“" + words + "”" : ""].filter(Boolean)
    e.voice = words ? p?.id : undefined
    e.model = model
    if (p) {
      if (clean(result.next)) p.goal = clean(result.next)
      const dest = w.places.findIndex((l) => l.name === result.destination)
      if (dest >= 0 && dest !== p.location) p.destination = dest
      if (Number.isFinite(result.trust))
        p.trust = Math.min(100, Math.max(-100, p.trust + Math.max(-5, Math.min(5, result.trust))))
      if (words) p.memories = [...p.memories, "Said: " + words].slice(-12)
    }
  } catch (error) {
    e.notice = signal.aborted
      ? "Writer stopped. Move saved."
      : (error instanceof Error ? error.message : "Writer unavailable.") + " Move saved."
  }
  return w
}
