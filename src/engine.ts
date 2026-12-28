import {
  awake,
  groupName,
  clean,
  copy,
  facts,
  here,
  moment,
  person,
  type Command,
  type Entry,
  type Person,
  type State,
  type World,
} from "./world"

const names = (people: Person[]) => people.map((p) => p.name).join(", ")
function remember(p: Person, s: string) {
  p.memories = [...p.memories, s].slice(-12)
}
const normalized = (text: string) =>
  " " +
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim() +
  " "
const mentions = (text: string, name: string) => normalized(text).includes(normalized(name))
const revive =
  /\b(resurrect|revive|restore|heal|unfreeze|thaw|bring .+ (?:back|to life)|extinguish|put out|save|cure)\b/i
function effect(t: string): State | undefined {
  if (/\b(not|never|don't|won't|if|imagine|pretend|almost)\b/i.test(t)) return
  if (revive.test(t)) return "well"
  if (/\b(kill|die[sd]?|dead|disintegrate|annihilate|slay|incinerate|erase .+ from existence)\b/i.test(t))
    return "dead"
  if (/\b(ignite|ablaze|aflame|on fire|into flames|catch fire|combust|burst into flames?)\b/i.test(t))
    return "burning"
  if (/\b(banish|vanish|disappear|exile)\b/i.test(t)) return "gone"
  if (/\b(freeze|petrify|turn .+ (?:to|into) stone)\b/i.test(t) && !/\btime\b/i.test(t)) return "frozen"
  if (/\b(wound|injure|hurt|stab|shoot)\b/i.test(t)) return "injured"
}
export function targets(w: World, c: Command): Person[] {
  const locals = here(w),
    talk = c.mode === "Speak",
    t = c.text
  const pool = talk ? locals.filter(awake) : w.people
  const present = locals.filter((p) => (talk ? awake(p) : p.state !== "dead" || revive.test(t)))
  if (c.target === "world") return []
  if (c.target === "all") return present
  if (c.target) return pool.filter((p) => p.id === c.target)
  const named = pool.filter((p) => mentions(t, p.name) || mentions(t, p.role))
  if (named.length) return named
  const role = pool.filter((p) => p.name.startsWith("Father ") && mentions(t, "Father"))
  if (role.length === 1) return role
  const focus = pool.filter((p) => w.focus.includes(p.id))
  if (/\b(all of them|everyone|everybody|all here|the crowd|them all|all these people)\b/i.test(t))
    return present.length ? present : focus
  if (/\bthem\b/i.test(t)) return focus.length ? focus : present
  const gender = /\b(her|she)\b/i.test(t) ? "she/her" : /\b(him|he)\b/i.test(t) ? "he/him" : ""
  if (gender) {
    const match = focus.find((p) => p.pronouns === gender) ?? present.find((p) => p.pronouns === gender)
    return match ? [match] : []
  }
  if (talk) return [focus[0] ?? present[0]].filter(Boolean)
  if (effect(t) && focus.length === 1 && /\b(you|the stranger)\b/i.test(t)) return focus
  return []
}

// Process departures in clock order, so two people can actually meet during a long wait.
function advance(w: World, minutes: number, lines: string[]) {
  if (w.stopped) return
  const end = w.clock + minutes
  const visible: string[] = []
  const event = w.event
  for (; w.clock < end; ) {
    w.clock = Math.min(end, event && !event.done ? event.due : end, ...w.people.map((p) => p.next))
    for (const p of w.people.filter((p) => p.next <= w.clock)) {
      if (p.state === "burning") {
        p.state = "injured"
        p.fear = 95
        p.next += 3
        if (p.location === w.place)
          visible.push(
            p.name + " rolls on the ground until the flames go out. The burns make it hard to stand.",
          )
        remember(p, "Survived the fire.")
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
      p.trips++
      p.next += 12 + (Number(p.id.slice(1)) % 5) * 3
      const there = w.places[p.location].name
      remember(p, "Went to " + there + ".")
      if (from === w.place && p.location !== from)
        visible.push(p.name + (fleeing ? " flees toward " : " leaves for ") + there + ".")
      if (p.location === w.place && from !== w.place)
        visible.push(p.name + " comes in from " + w.places[from].name + ".")
      if (fleeing) {
        const listener = w.people.find((a) => a !== p && a.location === p.location && awake(a))
        if (listener) {
          remember(listener, p.name + " arrived frightened and warned me of danger.")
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
      place.scene = outcome
      for (const witness of w.people.filter((a) => a.location === event.location && awake(a)))
        remember(witness, outcome)
      if (w.place === event.location) visible.push(outcome)
      if (success) {
        p.goal = "Check that everyone made it through safely"
        if (w.name === "Greyhaven" && p.name === "Ivar") {
          place.scene = "The ferry berth is empty. A wake laps at the steps."
          if (w.people[0].location === event.location && awake(w.people[0])) {
            w.people[0].goal = "Collect payment for the apples on the return trip"
            w.people[0].work = "counts the money from the crossing"
          }
        }
      }
    }
  }
  if (visible.length > 5) {
    const present = here(w)
    lines.push(
      present.length ? "When you look around again, you see " + names(present) + "." : "The place has emptied.",
    )
  } else lines.push(...visible)
}
function speech(w: World, p: Person, text: string): string {
  const prev = p.memories.filter((x) => x.startsWith("Heard: ")).length
  if (p.fear >= 50) return p.name + " backs away. “Stay there.”"
  if (/\b(who are you|your name)\b/i.test(text))
    return "“" + p.name + ". I’m the " + p.role.toLowerCase() + ".”"
  if (/\b(where are you going|headed|where to)\b/i.test(text))
    return "“" + w.places[p.destination].name + ". Why?”"
  if (/\b(remember|what happened|what did you see)\b/i.test(text))
    return p.memories.some((x) => x.startsWith("Saw: ") || x.startsWith("Witnessed event: "))
      ? p.name + " nods. “I saw it happen.”"
      : "“I wasn’t there.”"
  if (/\b(leave|go away|goodbye|bye)\b/i.test(text)) {
    p.next = w.clock + 2
    return p.name + " gives you a nod and turns to go."
  }
  if (/\b(thank|thanks|help|yes|of course|here you go)\b/i.test(text)) {
    p.trust = Math.min(100, p.trust + 15)
    return p.name + " smiles. “I owe you one.”"
  }
  if (/\b(threaten|kill|hurt|burn)\b/i.test(text)) {
    p.fear = 65
    p.next = w.clock + 3
    return p.name + " takes a step back. “What?”"
  }
  if (/\b(where|when|ferry|boat|crossing)\b/i.test(text) && w.name === "Greyhaven") {
    if (w.event?.done && p.memories.includes(w.event.action)) return "“You missed it. Try again tomorrow.”"
    return "“North Quay. Follow the sea wall.”"
  }
  if (!prev) return "“" + p.line + "”"
  if (prev % 3 === 1) return p.name + " " + p.work + ". “You’ll have to walk with me.”"
  if (prev % 3 === 2) {
    p.next = w.clock + 2
    return p.name + " checks the time."
  }
  return p.name + " pauses. “Go on.”"
}
function bindingResult(people: Person[], change: State) {
  const who = names(people)
  const plural = people.length > 1 || groupName(people[0].name)
  switch (change) {
    case "burning":
      return "Fire engulfs " + who + "."
    case "dead":
      return who + (plural ? " fall still." : " falls still.") + " No pulse remains."
    case "gone":
      return who + (plural ? " vanish." : " vanishes.")
    case "well":
      return who + (plural ? " draw" : " draws") + " a deep breath. Every injury is gone."
    case "frozen":
      return who + (plural ? " freeze" : " freezes") + " in place."
    case "injured":
      return who + (plural ? " stumble" : " stumbles") + ", injured."
  }
}
function bind(w: World, e: Entry, c: Command, people: Person[], witnesses: Person[]) {
  const t = c.text,
    change = effect(t)
  const remote = people.length && people.every((p) => p.location !== w.place)
  const violent = !!change && change !== "well"
  e.fact = {
    turn: w.journal.length,
    text: t,
    place: w.place,
    targets: e.targets,
    witnesses: e.witnesses,
    active: true,
  }
  if (w.name === "Greyhaven" && /\bferry\b/i.test(t) && /\b(arrives?|docks?|returns?|comes? in)\b/i.test(t)) {
    e.fact.channel = "ferry"
    const quay = w.places.find((l) => l.name === "North Quay")
    if (quay)
      quay.scene = "The ferry is moored at the steps. A pair of deckhands are unloading the last crates."
    e.lines.push("A horn sounds from the quay. The green ferry noses in against the steps.")
    const marta = w.people[0]
    if (marta?.name === "Marta" && witnesses.includes(marta) && awake(marta)) {
      e.lines.push("Marta scoops up the basket. An apple spills out and rolls past your foot.")
      marta.next = w.clock + 2
    }
  } else if (/\b(stop|freeze|pause|halt)\s+(?:all |the )?time\b|\btime (stops|stands still)\b/i.test(t)) {
    e.fact.channel = "time"
    w.stopped = true
    e.lines.push("Time stops. Everything around you holds its position.")
  } else if (/\b(resume|restart|unfreeze|restore|start)\s+time\b|\btime (resumes|starts|moves)\b/i.test(t)) {
    e.fact.channel = "time"
    w.stopped = false
    e.lines.push("Time moves again.")
  } else if (
    /\b(rain|rains|raining|snow|snows|snowing|storm|sunshine|clear skies)\b/i.test(t) &&
    !people.length
  ) {
    e.fact.channel = "weather"
    w.weather = /\b(clear|sunshine|stop|end)\b/i.test(t)
      ? "Clear"
      : /snow/i.test(t)
        ? "Snow"
        : /storm/i.test(t)
          ? "Storm"
          : "Rain"
    e.lines.push(
      (
        {
          Snow: "Snow gathers on the ground.",
          Clear: "The sky clears.",
          Storm: "Thunder cracks overhead.",
          Rain: "Rain sweeps across " + w.places[w.place].name + ".",
        } as Record<string, string>
      )[w.weather],
    )
  } else if (/\bmoon(s)?\b/i.test(t) && !people.length) {
    e.fact.channel = "moons"
    w.moons = /\b(remove|erase|destroy|vanish|no moon)\b/i.test(t)
      ? 0
      : /\b(three|third)\b/i.test(t)
        ? 3
        : /\b(second|another|two|extra)\b/i.test(t)
          ? 2
          : 1
    e.lines.push(
      [
        "The last patch of moonlight goes out.",
        "A moon hangs above the horizon.",
        "Two moons share the sky. Every shadow has a faint twin.",
        "Three moons rise in a line.",
      ][w.moons],
    )
  } else if (change && people.length) {
    e.lines.push(bindingResult(people, change))
    for (const p of people) {
      p.state = change
      p.fear = violent ? 90 : 0
      if (!violent && c.mode === "Act" && witnesses.includes(p)) p.trust = Math.min(100, p.trust + 25)
      p.next = w.clock + (change === "burning" ? 3 : 8)
      if (change === "well") remember(p, "Recovered.")
    }
    e.fact.channel = "body"
    for (const f of facts(w))
      if (f.targets.length && f.targets.every((id) => e.targets.includes(id)) && effect(f.text)) {
        f.active = false
        ;(e.retired ??= []).push(f.turn)
      }
  } else {
    const place = w.places.findIndex((pl) => mentions(t, pl.name))
    if (place >= 0 && /\b(teleport|transport|send|move|summon|take)\b/i.test(t)) {
      if (people.length)
        for (const p of people) {
          p.location = place
          p.next = w.clock + 10
        }
      else w.place = place
      e.lines.push((people.length ? names(people) : "You") + " — " + w.places[place].name + ".")
    }
  }
  const channel = e.fact.channel
  if (channel && channel !== "body")
    for (const f of facts(w))
      if (f.channel === channel) {
        f.active = false
        ;(e.retired ??= []).push(f.turn)
      }
  if (w.stopped) return
  for (const p of witnesses) {
    remember(p, (c.mode === "Make happen" ? "Witnessed event: " : "Saw: ") + t)
    if (!people.includes(p) && violent) {
      p.fear = Math.min(100, p.fear + 70)
      p.next = w.clock + 3
    }
  }
  if (remote) return
  const others = witnesses.filter((p) => p.location === w.place && awake(p) && !people.includes(p))
  if (change === "burning" && people.length && !remote) {
    const burning = people.find((p) => p.location === w.place)
    if (burning)
      e.lines.push(
        burning.name +
          (groupName(burning.name) ? " drop" : " drops") +
          " to the ground, trying to smother the flames.",
      )
  }
  if (violent && others.length) {
    e.lines.push(
      others[0].name +
        (groupName(others[0].name)
          ? change === "burning"
            ? " shout for water."
            : " recoil."
          : change === "burning"
            ? " shouts for water."
            : " recoils and looks for a way out."),
    )
    if (others.length > 1) e.lines.push(others[1].name + " ducks behind cover.")
  } else if (!e.lines.length && !remote) {
    const actor = people.find((p) => p.location === w.place && witnesses.includes(p) && awake(p)) ?? others[0]
    if (actor && /\b(crash|explosion|earthquake|thunder|screams?|danger)\b/i.test(t)) {
      actor.fear = Math.min(90, actor.fear + 50)
      actor.next = w.clock + 3
      e.lines.push(actor.name + " takes cover.")
    }
  }
}

export function play(previous: World, input: Command): World {
  const w = copy(previous),
    c = { ...input, text: clean(input.text, 3000) }
  if (!c.text) throw Error("Write a move first.")
  if (
    c.mode === "Act" &&
    /\b(walk|run|go|head|travel|return|ride|sail|drive) (?:over |back )?(?:to|into|towards?)\b/i.test(c.text)
  ) {
    const destination = w.places.find((l) => mentions(c.text, l.name))
    if (destination) return play(previous, { mode: "Travel", text: destination.name })
  }
  const before = moment(w)
  const people = ["Make happen", "Speak", "Act"].includes(c.mode) ? targets(w, c) : []
  if (c.target && !["world", "all"].includes(c.target) && !people.length)
    throw Error("Choose someone who can hear you.")
  const remote = c.mode !== "Speak" && people.length && people.some((p) => p.location !== w.place)
  const witnesses =
    w.stopped || /\b(secretly|unseen|invisible to|without anyone noticing)\b/i.test(c.text)
      ? []
      : (remote ? w.people.filter((p) => people.some((t) => t.location === p.location)) : here(w)).filter(awake)
  const e: Entry = {
    before,
    command: c,
    clock: w.clock,
    place: w.place,
    lines: [],
    witnesses: witnesses.map((p) => p.id),
    targets: people.map((p) => p.id),
  }
  let minutes = 1
  switch (c.mode) {
    case "Travel": {
      const i = w.places.findIndex((l) => l.name === c.text)
      if (i < 0) throw Error("That place is missing.")
      minutes = 5
      w.place = i
      w.focus = []
      e.lines.push(w.places[i].scene)
      break
    }
    case "Wait":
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
        w.places.push({ name: c.text, scene: "You arrive at " + c.text + "." })
        e.lines.push(c.text + " takes shape beyond " + w.places[w.place].name + ".")
      }
      break
    }
    case "Make happen":
      bind(w, e, c, people, witnesses)
      if (people.length) w.focus = e.targets
      break
    case "Speak": {
      const speaker = people.find(awake)
      if (w.stopped || !speaker)
        e.lines.push(w.stopped ? "Your voice hangs in the still air." : "Nobody here can answer.")
      else {
        w.focus = [speaker.id]
        e.voice = speaker.id
        e.automatic = [speech(w, speaker, c.text)]
        for (const p of witnesses) remember(p, "Heard: " + c.text)
      }
      break
    }
    case "Act": {
      if (people.length) w.focus = e.targets
      if (
        people.length &&
        effect(c.text) &&
        !/\b(try|attempt|wish|wonder|consider|threaten|ask|say|think)\b/i.test(c.text)
      )
        bind(w, e, c, people, witnesses)
      else {
        for (const p of witnesses) remember(p, "Saw: " + c.text)
        const other = people.find(awake) ?? witnesses[0]
        if (!w.stopped && other && /\b(give|hand|pay|offer|help|share)\b/i.test(c.text)) {
          const money = /\b(coins?|coppers?|change|money|silver)\b/i.test(c.text)
          other.trust = Math.min(100, other.trust + 12)
          e.lines.push(other.name + (money ? " counts the coins twice. “Thank you.”" : " accepts with a nod."))
          if (money && other.name === "Marta" && w.name === "Greyhaven") {
            other.goal = "Pay Ivar for the ferry and load the fruit"
            other.line = "I have the fare now. Could you take the other end?"
            other.next = w.clock + 2
          }
        } else if (/\b(look|watch|observe|inspect|listen)\b/i.test(c.text)) {
          e.lines.push(w.places[w.place].scene)
          const p = people.find(awake) ?? witnesses[0]
          if (p && !w.stopped) e.lines.push(p.name + " " + p.work + ".")
        }
      }
      break
    }
  }
  // A reply at the door comes before departure.
  if (e.voice) {
    const p = w.people.find((p) => p.id === e.voice)!
    if (p.next <= w.clock + minutes) {
      e.lines.push(...(e.automatic ?? []))
      delete e.automatic
    }
  }
  advance(w, minutes, e.lines)
  if (c.mode === "Travel") {
    const locals = here(w)
    e.lines.push(locals.length ? "Here: " + names(locals) + "." : "The place is empty.")
  }
  if (!e.lines.length && !e.automatic && !e.fact)
    e.lines.push(
      w.stopped
        ? "The clock stays still."
        : c.mode === "Wait"
          ? minutes + " minutes pass."
          : "A minute passes in " + w.places[w.place].name + ".",
    )
  // Physical facts are historical once the body has changed without a new cause.
  for (const f of facts(w))
    if (
      f.channel === "body" &&
      f.targets.every((id) => w.people.find((p) => p.id === id)?.state !== effect(f.text))
    ) {
      f.active = false
      ;(e.retired ??= []).push(f.turn)
    }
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
  Object.assign(w, last.before)
  for (const i of last.retired ?? []) {
    const f = w.journal[i]?.fact
    if (f) f.active = true
  }
  w.revision++
  w.updated = Date.now()
  return w
}
