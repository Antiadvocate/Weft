import {
  activity,
  awake,
  clean,
  day,
  label,
  remember,
  time,
  traces,
  type Detail,
  type Person,
  type World,
} from "./world"

const levels = {
  near: { interval: 5, tokens: 360, history: 5, limit: 240, places: 12, people: 6 },
  regional: { interval: 20, tokens: 220, history: 2, limit: 130, places: 6, people: 3 },
  distant: { interval: 60, tokens: 140, history: 1, limit: 75, places: 3, people: 1 },
}
export function capacity(n?: number) {
  return n === 0 || n === 1 || n === 4 ? n : 2
}

function routes(w: World) {
  const graph = w.places.map(() => new Set<number>())
  w.places.forEach((pl, i) => {
    for (const j of pl.exits ?? [])
      if (graph[j] && i !== j) {
        graph[i].add(j)
        graph[j].add(i)
      }
  })
  return graph
}
export function distances(w: World) {
  const graph = routes(w)
  const distance = w.places.map(() => Infinity)
  if (w.journey?.kind === "airborne") return distance
  const queue = [w.place]
  distance[w.place] = w.journey ? 1 : 0
  for (const i of queue)
    for (const j of graph[i]) {
      if (distance[j] !== Infinity) continue
      distance[j] = distance[i] + 1
      queue.push(j)
    }
  return distance
}

export function candidates(w: World, limit?: number) {
  const entry = w.journal.at(-1)
  if (!entry?.command || entry.pending || entry.offscreen || w.stopped || !capacity(limit)) return []
  const distance = distances(w)
  return w.people
    .flatMap((p) => {
      const d = distance[p.location]
      if (entry.voice === p.id || !d || !awake(p) || p.fear >= 55 || activity(w, p)) return []
      const detail: Detail = d <= 1 ? "near" : d === 2 ? "regional" : "distant"
      const { interval, tokens } = levels[detail]
      if (p.consideredAt !== undefined && w.clock - p.consideredAt < interval) return []
      return [{ p, detail, tokens, distance: d }]
    })
    .sort((a, b) => (a.p.consideredAt ?? -1) - (b.p.consideredAt ?? -1) || a.distance - b.distance)
    .slice(0, capacity(limit))
}

const task =
  "Choose a concrete activity for yourself here, consistent with your experience, goals and time available. Other people decide for themselves. Return JSON {activity,minutes,destination,goal}. Activity is a visible present-tense verb phrase without subject or final punctuation. Give the minutes spent before moving to a listed place ID, or use your current ID to stay. Goal is private. Keep each field brief."
const more =
  " You may also return belief (your private impression), tell (one present person's ID) with words (only what you actually tell them), or trace (one small visible physical result of your own work that remains here, without attributing motives)."
const simple = " Keep the entire reply under 55 words. Omit goal if unchanged."

// Each request gets a separate, bounded point of view. No raw moves, private
// world brief, global facts, or other actors' intentions enter this projection.
export function perspective(w: World, p: Person, detail: Detail) {
  const { limit, history, places, people } = levels[detail]
  const compact = (x: unknown) => clean(x, limit)
  const neighbors = routes(w)[p.location]
  const placesInReach = [...new Set([p.location, p.destination, ...neighbors, ...w.places.keys()])].slice(
    0,
    places,
  )
  const present = w.people.filter((q) => q !== p && q.location === p.location && awake(q)).slice(0, people)
  const observed: string[] = []
  for (let i = w.journal.length - 1; i >= 0 && observed.length < history; i--) {
    const e = w.journal[i]
    if (e.perception?.[p.id]) {
      observed.push(compact(e.perception[p.id]))
      if (e.voice === p.id && e.automatic && detail === "near") observed.push(compact(e.automatic.join(" ")))
    }
  }
  const here = w.places[p.location]
  return {
    setting: compact(w.commonKnowledge),
    commitment:
      w.event && !w.event.done && w.people[w.event.actor] === p
        ? { place: compact(w.places[w.event.location].name), time: time(w.event.due) }
        : undefined,
    day: day(w.clock),
    time: time(w.clock),
    self: {
      name: compact(p.name),
      role: compact(p.role),
      state: label(p),
      goal: compact(p.goal),
      belief: compact(p.belief),
      lastActivity: p.decision ? compact(p.decision.activity) : undefined,
      work: detail === "near" ? compact(p.work) : undefined,
    },
    location: p.location,
    scene: compact(here.scene),
    visible: traces(w, p.location).map(compact),
    destinations: placesInReach.map((id) => ({ id, name: clean(w.places[id].name, 50) })),
    plannedDestination: p.destination,
    minutesUntilDeparture: p.next - w.clock,
    present: present.map((q) => ({
      id: q.id,
      name: compact(q.name),
      doing: detail === "near" ? activity(w, q) : undefined,
    })),
    news: p.localNews?.slice(-history).map((n) => ({ account: compact(n.account), from: compact(n.source) })),
    observationsNewestFirst: observed,
  }
}
type Ask = (
  system: string,
  context: unknown,
  signal: AbortSignal,
  budget: number,
) => Promise<{ result: any; model: string }>

export async function live(w: World, limit: number | undefined, signal: AbortSignal, ask: Ask) {
  const batch = candidates(w, limit)
  if (!batch.length || signal.aborted) return
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener("abort", cancel, { once: true })
  const timer = setTimeout(cancel, 18000)
  const e = w.journal.at(-1)!
  const record = (p: Person, account: string, from?: string) =>
    remember(w, p, account, from, w.journal.length - 1)
  try {
    // All actors see the same instant. Apply in simulation order, never network order.
    const decisions = await Promise.allSettled(
      batch.map(async ({ p, detail, tokens }) => {
        const input = perspective(w, p, detail)
        const { result, model } = await ask(
          task + (detail === "distant" ? simple : more),
          input,
          controller.signal,
          tokens,
        )
        const doing = clean(result?.activity, levels[detail].limit)
        if (
          controller.signal.aborted ||
          !doing ||
          !Number.isInteger(result.minutes) ||
          result.minutes < 1 ||
          !input.destinations.some((x) => x.id === result.destination)
        )
          throw Error("Invalid activity.")
        return { doing, result, model, listeners: input.present.map((x) => x.id) }
      }),
    )
    if (signal.aborted) return
    let applied = 0
    decisions.forEach((answer, i) => {
      const { p, detail } = batch[i]
      p.consideredAt = w.clock
      if (answer.status !== "fulfilled") return
      const { doing, result, model, listeners } = answer.value
      const size = levels[detail].limit
      p.destination = result.destination
      p.next = w.clock + Math.min(120, result.minutes)
      p.decision = { at: w.clock, until: p.next, place: p.location, activity: doing, detail, model }
      if (clean(result.goal)) p.goal = clean(result.goal, size)
      record(p, p.name + " " + doing + ".")
      for (const witness of w.people)
        if (witness !== p && witness.location === p.location && awake(witness))
          record(witness, p.name + " " + doing + ".")
      if (detail !== "distant") {
        if (clean(result.belief)) p.belief = clean(result.belief, size)
        const words = clean(result.words, size)
        const listener = w.people.find((q) => q.id === result.tell && listeners.includes(q.id))
        if (words && listener) {
          record(listener, words, p.name)
          record(p, "Told " + listener.name + ": " + words)
        }
        const trace = clean(result.trace, size)
        const place = w.places[p.location]
        if (trace) place.traces = [...(place.traces ?? []), { at: w.clock, detail: trace }].slice(-2)
      }
      applied++
    })
    e.offscreen = { attempted: batch.length, applied }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener("abort", cancel)
  }
}
