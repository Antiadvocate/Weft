export type Voice = "he/him" | "she/her" | "they/them"
export type State = "well" | "burning" | "injured" | "frozen" | "dead" | "gone"
export type Mode = "Make happen" | "Act" | "Speak" | "Travel" | "Wait" | "Create"
export interface Command {
  mode: Mode
  text: string
  target?: string
  place?: number
  minutes?: number
  person?: SeedPerson
}
export interface Place {
  exits?: number[]
  traces?: { at: number; detail: string }[]
  name: string
  scene: string
}
export interface SeedPerson {
  name: string
  role: string
  pronouns: Voice
  goal: string
  location: number
  destination: number
  work: string
  line: string
}
export interface Incident {
  due: number
  location: number
  actor: number
  action: string
  blocked: string
  done?: boolean
  after?: string
}
export interface Seed {
  commonKnowledge?: string
  art?: "harbour" | "orbit"
  landscape?: string
  event?: Incident
  name: string
  premise: string
  opening: string
  places: Place[]
  people: SeedPerson[]
}
export type Detail = "near" | "regional" | "distant"
export interface Person extends SeedPerson {
  consideredAt?: number
  decision?: { at: number; until: number; place: number; activity: string; detail: Detail; model: string }
  id: string
  state: State
  fear: number
  trust: number
  next: number
  belief?: string
  localNews?: { turn: number; account: string; source?: string }[]
  memories: string[]
  trips: number
}
export interface Fact {
  turn: number
  text: string
  targets: string[]
  place: number
  witnesses: string[]
  active: boolean
  channel?: string
  state?: State
}
export interface Journey {
  kind: "outside" | "aboard" | "airborne"
  vehicle?: string
  scene: string
}
export interface Moment {
  journey?: Journey
  belongings?: string[]

  clock: number
  place: number
  stopped: boolean
  people: Person[]
  places: Place[]
  focus: string[]
  weather: string
  moons: number
  event?: Incident
}
export interface Entry {
  pending?: boolean
  conversation?: boolean
  needsReply?: boolean
  reply?: string
  offscreen?: { attempted: number; applied: number }
  perception?: Record<string, string>
  command?: Command
  clock: number
  place: number
  lines: string[]
  voice?: string
  model?: string
  notice?: string
  before?: Moment
  witnesses: string[]
  targets: string[]
  fact?: Fact
  retired?: number[]
  automatic?: string[]
  moved?: boolean
  journey?: Journey
}
export interface World extends Moment {
  commonKnowledge?: string
  art?: "harbour" | "orbit"
  version: 2
  id: string
  revision: number
  name: string
  premise: string
  player: string
  known?: string
  landscape?: string
  journal: Entry[]
  updated: number
}
export const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x))
export const time = (n: number) =>
  String(Math.floor(n / 60) % 24).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0")
export const day = (n: number) => Math.floor(n / 1440) + 1
export const view = (w: Moment): Place => {
  const place = w.places[w.place],
    j = w.journey
  if (!j) return place
  return {
    name:
      j.kind === "airborne"
        ? "Above " + place.name
        : j.kind === "aboard"
          ? "Aboard the " + j.vehicle
          : "Outside " + place.name,
    scene: j.scene,
  }
}
export const here = (w: Moment) =>
  w.journey ? [] : w.people.filter((p) => p.location === w.place && p.state !== "gone")
export const awake = (p: Person) => p.state === "well" || p.state === "injured"
export const facts = (w: World) => w.journal.flatMap((e) => (e.fact?.active ? [e.fact] : []))
export const label = (p: Person) =>
  p.state !== "well"
    ? p.state
    : p.fear >= 55
      ? "afraid"
      : p.fear >= 20
        ? "wary"
        : p.trust > 20
          ? "friendly"
          : "calm"
export function moment(w: Moment): Moment {
  const { clock, place, people, places, focus, weather, stopped, moons, event, journey, belongings } = w
  return copy({ clock, place, people, places, focus, weather, stopped, moons, event, journey, belongings })
}
export const clean = (s: unknown, max = 400) => (typeof s === "string" ? s.trim().slice(0, max) : "")

export function person(seed: SeedPerson, index: number, clock: number): Person {
  return {
    ...seed,
    id: "p" + index,
    state: "well",
    trust: 0,
    fear: 0,
    next: clock + 6 + index * 3,
    memories: [],
    trips: 0,
  }
}
export function begin(seed: Seed, player = "A stranger", known = ""): World {
  const clock = 17 * 60 + 40
  return {
    version: 2,
    id: "save_v2_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10),
    revision: 0,
    updated: Date.now(),
    name: seed.name,
    art: seed.art,
    commonKnowledge: seed.commonKnowledge,
    premise: seed.premise,
    player,
    known,
    landscape: seed.landscape,
    belongings: [],
    clock,
    place: 0,
    weather: "",
    moons: 1,
    event: seed.event ? copy(seed.event) : undefined,
    stopped: false,
    focus: [],
    places: copy(seed.places),
    people: seed.people.map((p, i) => person(p, i, clock)),
    journal: [
      { clock, place: 0, lines: seed.opening.split(/\n+/).filter(Boolean), witnesses: [], targets: [] },
    ],
  }
}

const cast = (
  name: string,
  role: string,
  pronouns: Voice,
  location: number,
  destination: number,
  goal: string,
  work: string,
  line: string,
): SeedPerson => ({ name, role, pronouns, location, destination, goal, work, line })
export const harbour: Seed = {
  commonKnowledge: "A northern fishing town before electric light. The ferry leaves on the evening bell.",
  art: "harbour",
  name: "Greyhaven",
  event: {
    due: 17 * 60 + 55,
    location: 2,
    actor: 1,
    after: "The ferry berth is empty. A wake laps at the steps.",
    action: "Ivar casts off. The ferry dwindles to a green speck out in the sound.",
    blocked: "The departure bell rings. With no one at the tiller, the ferry stays tied to the quay.",
  },
  premise:
    "A small fishing town on the northern sound, long before electric light. The ferry leaves on the evening bell. A boat from the salt islands is three days late.",
  opening:
    "The tide has reached the bottom step of the market cross. A boy in a coat too big for him is fishing coins out of the water with a bent spoon.\nMarta has a hand on the last basket of apples. Across the square, the ferryman holds up two fingers. She shakes her head.\n“Three,” she calls. Then she sees you looking. “Have you got change for a silver piece?”",
  places: [
    {
      name: "Market Square",
      exits: [1, 2],
      scene: "Salt runs white between the cobbles. A row of stalls backs onto the sea wall.",
    },
    {
      name: "Old Chapel",
      exits: [0, 3],
      scene: "Wet coats hang along the west wall. The bell rope reaches almost to the flags.",
    },
    {
      name: "North Quay",
      exits: [0, 3],
      scene: "A green ferry knocks against the piles. Empty lobster pots line the steps.",
    },
    {
      name: "The Lantern",
      exits: [1, 2, 4],
      scene: "There’s a seat by the stove. The rest of the benches are stacked on the tables.",
    },
    { name: "Salt Mill", exits: [3], scene: "The mill wheel churns dark water under a narrow footbridge." },
  ],
  people: [
    cast(
      "Marta",
      "Orchard keeper",
      "she/her",
      0,
      2,
      "Get her apples on the ferry before the bell",
      "balances the basket against one hip",
      "Three coppers. He’s had them off me twice this week already.",
    ),
    cast(
      "Ivar",
      "Ferryman",
      "he/him",
      0,
      2,
      "Leave on time and keep a berth for his missing brother",
      "winds the mooring rope around one arm",
      "Last crossing’s at the bell. You coming?",
    ),
    cast(
      "Pelle",
      "Chapel boy",
      "he/him",
      0,
      1,
      "Find a coin for his sister",
      "wipes a bent spoon on his sleeve",
      "That one’s mine. I saw it first.",
    ),
    cast(
      "Father Tomas",
      "Parish priest",
      "he/him",
      1,
      3,
      "Find news of the missing boat",
      "folds a page of names into quarters",
      "Have you come across the sound today?",
    ),
    cast(
      "Frida",
      "Innkeeper",
      "she/her",
      3,
      4,
      "Collect a sack of flour before supper",
      "brushes flour from the front of her apron",
      "There’s stew if you can wait.",
    ),
    cast(
      "Erik",
      "Miller",
      "he/him",
      4,
      0,
      "Trade flour for lamp oil",
      "hoists a sack onto the cart",
      "Give me a hand with this end.",
    ),
  ],
}
export const orbital: Seed = {
  commonKnowledge: "A research outpost on the nightside of a tidally locked planet.",
  art: "orbit",
  name: "Pale Meridian",
  event: {
    due: 17 * 60 + 52,
    location: 2,
    actor: 0,
    action: "Ari brings the shuttle alongside on manual thrust. The docking clamps bite.",
    blocked: "The unmanned controls flash red. The shuttle drifts past its docking window.",
  },
  premise:
    "A research outpost on the nightside of a tidally locked planet. One shuttle a year. Tonight its approach beacon is off course.",
  opening:
    "A cup slides across the table and drops into your lap. The coffee stays where it was, a brown sphere turning slowly in the air.\n“Lost spin again,” says Ari. The lights on the docking board go green one by one.\nSomebody on the other side of the hatch knocks twice.",
  places: [
    { name: "Mess Hall", exits: [1, 3], scene: "Magnetic cups line the serving rail." },
    { name: "Airlock", exits: [0, 2], scene: "An amber lamp pulses over the outer hatch." },
    { name: "Flight Deck", exits: [1], scene: "The screens show a thin white crescent." },
    { name: "Hydroponics", exits: [0], scene: "Roots trail through a fine warm mist." },
  ],
  people: [
    cast(
      "Ari",
      "Pilot",
      "they/them",
      0,
      2,
      "Bring the shuttle in manually",
      "clips a tether to the rail",
      "I need somebody on the other stick.",
    ),
    cast(
      "Jun",
      "Botanist",
      "he/him",
      0,
      3,
      "Protect the seed bank",
      "snaps the lid onto a sample case",
      "Can you feel that vibration?",
    ),
    cast(
      "Sora",
      "Engineer",
      "she/her",
      1,
      2,
      "Restart the spin motors",
      "tests a seal with a gloved thumb",
      "Pressure’s good on this side.",
    ),
    cast(
      "Hale",
      "Medic",
      "he/him",
      2,
      0,
      "Check the crew for hypoxia",
      "counts out oxygen masks",
      "How many fingers?",
    ),
  ],
}

export function validateSeed(raw: any): Seed {
  if (!raw || !Array.isArray(raw.places) || !Array.isArray(raw.people))
    throw Error("The world needs places and people.")
  const required = (value: unknown, max = 250) => {
    const v = clean(value, max)
    if (!v) throw Error("A required world detail was missing.")
    return v
  }
  const places: Place[] = raw.places.slice(0, 8).map((p: any, i: number, all: any[]) => ({
    name: required(p.name, 36),
    scene: required(p.scene, 500),
    exits: Array.isArray(p.exits)
      ? p.exits.filter((x: unknown) => Number.isInteger(x) && Number(x) !== i && all[Number(x)]).slice(0, 8)
      : undefined,
  }))
  const index = (x: unknown, i: number) =>
    Number.isInteger(x) && Number(x) >= 0 && Number(x) < places.length ? Number(x) : i
  const people: SeedPerson[] = raw.people.slice(0, 16).map((p: any, i: number) => {
    const name = required(p.name, 36),
      role = required(p.role, 50),
      location = index(p.location, i % places.length)
    return {
      name,
      role,
      pronouns: p.pronouns === "he/him" || p.pronouns === "she/her" ? p.pronouns : "they/them",
      location,
      destination: index(p.destination, (location + 1) % places.length),
      line: required(p.line),
      work: required(p.work),
      goal: required(p.goal),
    }
  })
  for (const list of [places, people])
    if (list.length < 2 || list.length !== new Set(list.map((p) => p.name.toLowerCase())).size)
      throw Error("Use at least two distinct places and two distinct people.")

  const a = raw.event
  const event =
    a && Number.isInteger(a.actor) && people[a.actor] && clean(a.action) && clean(a.blocked)
      ? {
          actor: a.actor,
          location: people[a.actor].destination,
          due: 17 * 60 + 40 + 9 + a.actor * 3,
          action: clean(a.action),
          blocked: clean(a.blocked),
        }
      : undefined
  return {
    event,
    name: required(raw.name, 54),
    premise: required(raw.premise, 3000),
    commonKnowledge: clean(raw.commonKnowledge, 500),
    opening: clean(raw.opening, 2200),
    landscape: clean(raw.landscape, 600),
    places,
    people,
  }
}

export function activity(w: Moment, p: Person) {
  const d = p.decision
  return d && awake(p) && d.place === p.location && d.until > w.clock ? d.activity : undefined
}
export function traces(w: Moment, place: number) {
  return (
    w.places[place].traces?.filter((t) => t.at <= w.clock && w.clock - t.at < 240).map((t) => t.detail) ?? []
  )
}
export function remember(w: World, p: Person, account: string, source?: string, turn = w.journal.length) {
  p.localNews = [...(p.localNews ?? []), { turn, account, source }].slice(-8)
  p.memories = [...p.memories, account].slice(-12)
}
