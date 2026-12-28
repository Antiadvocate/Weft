import {
  awake,
  clean,
  here,
  view,
  type World,
  type Entry,
  type State,
  type Person,
  type Command,
} from "./world"

// IDs, bounded quantities and state enums only. Free text is never a game opcode.
export interface Reading {
  kind?: "speech" | "action" | "mixed"
  view: string
  targets?: string[]
  observations?: { id: string; seen: string; heard?: string; fear?: number }[]
  speaker?: string | null
  movement?: {
    kind: "ground" | "outside" | "aboard" | "airborne"
    place?: number
    vehicle?: string
    companions?: string[]
  }
  items?: string[]
  state?: State
  weather?: string
  moons?: number
  stopped?: boolean
  minutes?: number
  lasting?: boolean
  retire?: number[]
}
export function targets(w: World, c: Command): Person[] {
  const local = here(w).filter((p) => c.mode !== "Speak" || awake(p))
  if (c.target === "all") return local
  if (c.target === "world") return []
  const choices = c.mode === "Make happen" ? w.people : local
  if (c.target) return choices.filter((p) => p.id === c.target)
  return []
}

export function resolve(w: World, e: Entry, r: Reading) {
  const c = e.command!
  if (
    !r ||
    typeof r !== "object" ||
    (r.kind !== "speech" && typeof r.view !== "string") ||
    !Array.isArray(r.observations)
  )
    throw Error("The model didn’t return a usable turn.")
  const physical = c.mode !== "Speak" && !(c.mode === "Act" && r.kind === "speech")
  if (!physical) e.conversation = true
  const present = here(w)
  const allowed = c.mode === "Make happen" ? w.people : present
  const selected = c.target
    ? targets(w, c)
    : allowed.filter((p) => Array.isArray(r.targets) && r.targets.includes(p.id))
  if (
    !c.target &&
    r.targets !== undefined &&
    (!Array.isArray(r.targets) || r.targets.some((id) => !selected.some((p) => p.id === id)))
  )
    throw Error("Unknown or unavailable target.")
  e.targets = selected.map((p) => p.id)
  const minutes = Number.isFinite(r.minutes) ? Math.min(1440, Math.max(1, Math.round(r.minutes!))) : 1
  const movement = physical ? r.movement : undefined
  const dest = movement?.place
  const validPlace = Number.isInteger(dest) && !!w.places[dest!]
  if (movement && !["ground", "aboard", "airborne", "outside"].includes(movement.kind))
    throw Error("The move needs a valid viewpoint.")
  if (movement?.kind === "ground" && !validPlace) throw Error("That destination is missing from the map.")
  if (
    physical &&
    r.state !== undefined &&
    r.state !== null &&
    !["well", "burning", "injured", "dead", "gone", "frozen"].includes(r.state)
  )
    throw Error("Unknown physical state.")
  if (physical && r.state && !selected.length)
    throw Error("The affected person wasn’t identified. Pick a target and try again.")

  const visible = physical ? clean(r.view, 1700) : ""
  if (physical && !visible && !r.observations.some((o) => clean(o?.heard)))
    throw Error("Missing the result of the move.")
  if (visible) e.lines.push(visible)
  e.perception = {}
  const witnesses = present.filter(awake)
  if (!w.stopped)
    for (const p of witnesses) {
      const report = r.observations.find((o) => o?.id === p.id)
      if (!report) continue
      const seen = physical ? clean(report.seen, 380) : ""
      const heard = clean(report.heard, 3000)
      const evidence = [seen, heard && "Heard: " + heard].filter(Boolean).join(" ")
      if (!evidence) continue
      e.witnesses.push(p.id)
      e.perception[p.id] = evidence
      p.memories = [...p.memories, evidence].slice(-12)
      const fear = Number.isFinite(report.fear) ? Math.max(-30, Math.min(100, report.fear!)) : 0
      p.fear = Math.min(100, Math.max(0, p.fear + fear))
      if (p.fear >= 55) p.next = w.clock + minutes + 2
    }

  if (physical) {
    if (typeof r.stopped === "boolean") w.stopped = r.stopped
    if (clean(r.weather)) w.weather = clean(r.weather, 80)
    if (Number.isInteger(r.moons) && r.moons! >= 0 && r.moons! <= 3) w.moons = r.moons!
    if (Array.isArray(r.items))
      w.belongings = r.items
        .slice(0, 60)
        .map((i) => clean(i, 120))
        .filter(Boolean)
    if (r.state)
      for (const p of selected) {
        if (p.decision) p.decision.until = Math.min(w.clock, p.decision.until)
        p.state = r.state
        p.next = w.clock + minutes + (r.state === "burning" ? 2 : 8)
      }
    if (movement) {
      const companions = present.filter(
        (p) =>
          awake(p) && !w.stopped && Array.isArray(movement.companions) && movement.companions.includes(p.id),
      )
      if (validPlace) w.place = dest!
      if (movement.kind === "ground") {
        delete w.journey
        for (const p of companions) {
          if (p.decision) p.decision.until = Math.min(w.clock, p.decision.until)
          p.destination = p.location
          p.location = w.place
          p.next = w.clock + minutes + 10
        }
      } else {
        w.journey = {
          kind: movement.kind,
          vehicle: clean(movement.vehicle, 90),
          scene: visible || w.landscape || "You’re beyond earshot.",
        }
      }
      e.moved = true
      if (!visible) e.lines.push(view(w).scene)
      w.focus = w.journey ? [] : companions.map((p) => p.id)
    }
    if (c.mode === "Make happen" || r.lasting === true || r.state) {
      const channel = r.state
        ? "body"
        : typeof r.stopped === "boolean"
          ? "time"
          : clean(r.weather)
            ? "weather"
            : Number.isInteger(r.moons)
              ? "moons"
              : undefined
      e.fact = {
        turn: w.journal.length,
        text: c.text,
        place: w.place,
        targets: e.targets,
        witnesses: e.witnesses,
        active: true,
        channel,
        state: r.state,
      }
    }
    if (Array.isArray(r.retire))
      for (const i of r.retire) {
        const f = Number.isInteger(i) && i >= 0 ? w.journal[i]?.fact : undefined
        if (f?.active) {
          f.active = false
          ;(e.retired ??= []).push(i)
        }
      }
  }
  if ((!e.moved || movement?.kind === "ground") && !w.stopped) {
    const witnessesHere = here(w).filter(
      (p) => awake(p) && e.witnesses.includes(p.id) && (!c.target || physical || selected.includes(p)),
    )
    const heard = witnessesHere.filter((p) => r.observations?.some((o) => o?.id === p.id && clean(o.heard)))
    const speaker =
      witnessesHere.find((p) => p.id === r.speaker) ??
      heard.find((p) => selected.includes(p)) ??
      heard.find((p) => w.focus.includes(p.id)) ??
      (heard.length === 1 ? heard[0] : undefined)
    if (speaker) {
      e.voice = speaker.id
      w.focus = [speaker.id]
    } else if (selected.length) w.focus = e.targets
  }
  if (e.conversation && !e.voice) {
    if (c.mode === "Act" && witnesses.length && !w.stopped)
      throw Error("The writer missed who heard your words.")
    e.lines.push(w.stopped ? "Time is stopped." : "No one is within earshot.")
  }
  return minutes
}
