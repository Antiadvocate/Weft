import {
  awake,
  activity,
  traces,
  remember,
  clean,
  copy,
  facts,
  here,
  moment,
  person,
  type Command,
  type Entry,
  type World,
  type Person,
} from "./world"
import { resolve, targets, type Reading } from "./resolution"
const names = (people: Person[]) => people.map((p) => p.name).join(", ")
// Process departures in clock order, so two people can actually meet during a long wait.
function advance(w: World, minutes: number, lines: string[]) {
  if (w.stopped) return
  const end = w.clock + minutes
  const visible: string[] = []
  const event = w.event
  for (; w.clock < end; ) {
    w.clock = Math.min(end, event && !event.done ? event.due : end, ...w.people.map((p) => p.next))
    for (const p of w.people.filter((p) => p.next <= w.clock)) {
      if (p.decision && p.decision.until > w.clock) p.decision.until = w.clock
      if (p.state === "burning") {
        p.state = "injured"
        p.fear = 95
        p.next += 3
        if (p.location === w.place)
          visible.push(
            p.name + " rolls on the ground until the flames go out. The burns make it hard to stand.",
          )
        remember(w, p, "Survived the fire.")
        continue
      }
      if (!awake(p)) {
        p.next = end + 8
        continue
      }
      const fleeing = p.fear >= 55
      if (fleeing) {
        p.destination = (p.location + 1) % w.places.length
        p.fear = 45
      } else p.fear = Math.max(0, p.fear - 8)
      const from = p.location
      p.location = p.destination
      p.destination = p.trips % 3 === 1 ? (from + 2) % w.places.length : from
      if (p.location === p.destination) p.destination = (p.location + 1) % w.places.length
      if (p.location === from) {
        p.next += 12
        continue
      }
      p.trips++
      p.next += 12 + (Number(p.id.slice(1)) % 5) * 3
      const there = w.places[p.location].name
      remember(w, p, "Went to " + there + ".")
      if (from === w.place && p.location !== from)
        visible.push(p.name + (fleeing ? " flees toward " : " leaves for ") + there + ".")
      if (p.location === w.place && from !== w.place)
        visible.push(p.name + " comes in from " + w.places[from].name + ".")
      if (fleeing) {
        const listener = w.people.find((a) => a !== p && a.location === p.location && awake(a))
        if (listener) {
          remember(w, listener, p.name + " arrived frightened and warned me of danger.", p.name)
          listener.fear = Math.max(25, listener.fear)
          if (p.location === w.place) visible.push(p.name + " whispers a warning to " + listener.name + ".")
        }
      }
    }
    if (event && !event.done && event.due <= w.clock) {
      const p = w.people[event.actor]
      const success = awake(p) && p.location === event.location && p.fear < 55
      const outcome = success ? event.action : event.blocked
      event.done = true
      const place = w.places[event.location]
      delete place.traces
      place.scene = outcome
      for (const witness of w.people.filter((a) => a.location === event.location && awake(a)))
        remember(w, witness, outcome)
      if (w.place === event.location) visible.push(outcome)
      if (success && event.after) place.scene = event.after
    }
  }
  if (visible.length > 5) {
    const present = here(w)
    lines.push(
      present.length ? "When you look around again, you see " + names(present) + "." : "The place has emptied.",
    )
  } else lines.push(...visible)
}

export function play(previous: World, input: Command, reading?: Reading | "pending") {
  if (previous.journal.at(-1)?.pending) throw Error("Retry interpretation or undo the pending move first.")
  const w = copy(previous),
    c = { ...input, text: clean(input.text, 3000) }
  if (!c.text) throw Error("Write a move first.")
  if (c.target && c.target !== "world" && c.target !== "all" && !targets(w, c).length)
    throw Error("That person is unavailable.")
  const e: Entry = {
    before: moment(w),
    command: c,
    place: w.place,
    clock: w.clock,
    lines: [],
    witnesses: [],
    targets: [],
  }
  // Older saves have no route graph. Capture their existing commutes once.
  if (!w.places.some((place) => place.exits?.length)) {
    for (const pl of w.places) pl.exits = []
    for (const p of w.people) if (p.location !== p.destination) w.places[p.location].exits!.push(p.destination)
  }
  let minutes = 1
  switch (c.mode) {
    case "Travel": {
      const i = c.place ?? -1
      if (!Number.isInteger(i) || !w.places[i]) throw Error("That place is missing.")
      minutes = 5
      w.place = i
      delete w.journey
      e.moved = true
      w.focus = []
      break
    }
    case "Wait":
      if (reading === "pending") e.pending = true
      minutes = Math.max(1, Math.min(1440, Math.round(c.minutes || 10)))
      break
    case "Create": {
      if (c.person) {
        if (w.people.some((p) => p.name.toLowerCase() === c.person!.name.toLowerCase()))
          throw Error("Choose a distinct name.")
        const p = person(c.person, w.people.length, w.clock)
        w.people.push(p)
        w.focus = [p.id]
        e.lines.push(p.name + " arrives in " + w.places[p.location].name + ".")
      } else {
        if (w.places.some((p) => p.name.toLowerCase() === c.text.toLowerCase()))
          throw Error("This place already exists.")
        w.places.push({ name: c.text, exits: [w.place], scene: "You arrive at " + c.text + "." })
        e.lines.push(c.text + " takes shape beyond " + w.places[w.place].name + ".")
      }
      break
    }

    default:
      if (reading === "pending") e.pending = true
      else if (reading) minutes = resolve(w, e, reading)
      else {
        e.targets = targets(w, c).map((p) => p.id)
        if (c.mode === "Make happen")
          e.fact = {
            turn: w.journal.length,
            text: c.text,
            targets: e.targets,
            place: w.place,
            witnesses: [],
            active: true,
          }
        e.notice = "Recorded offline. Connect a writer to interpret free-form moves."
      }
  }
  if (!e.pending) {
    advance(w, minutes, w.journey ? [] : e.lines)
    const locals = here(w)
    w.focus = w.focus.filter((id) => locals.some((p) => p.id === id && awake(p)))
    if (e.voice && !e.conversation && !w.focus.includes(e.voice)) delete e.voice
    if (c.mode === "Travel")
      e.lines.push(
        w.places[w.place].scene,
        locals.length ? "Here: " + names(locals) + "." : "The place is empty.",
      )
    if (e.moved && !w.journey) {
      e.lines.push(...traces(w, w.place))
      for (const p of locals) {
        const doing = activity(w, p)
        if (doing) e.lines.push(p.name + " " + doing + ".")
      }
    }
    if (c.mode === "Wait" && !e.lines.length)
      e.lines.push(w.stopped ? "The clock stays still." : minutes + " minutes pass.")
    for (const f of facts(w)) {
      const superseded = f.channel && f.channel !== "body" && e.fact?.channel === f.channel
      const ended = f.state && f.targets.every((id) => w.people.find((p) => p.id === id)?.state !== f.state)
      if (superseded || ended) {
        f.active = false
        ;(e.retired ??= []).push(f.turn)
      }
    }
  }
  e.journey = w.journey
  e.place = w.place
  e.clock = w.clock
  w.journal.push(e)
  const expired = w.journal.at(-14)
  if (expired) delete expired.before
  w.revision++
  w.updated = Date.now()
  return w
}
export function undo(previous: World): World {
  const w = copy(previous),
    last = w.journal.pop()
  if (!last?.before) throw Error("The earlier snapshot has expired.")
  delete w.journey
  delete w.belongings
  Object.assign(w, last.before)
  for (const i of last.retired ?? []) {
    const f = w.journal[i]?.fact
    if (f) f.active = true
  }
  w.revision++
  w.updated = Date.now()
  return w
}
