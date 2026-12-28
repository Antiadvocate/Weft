import { begin, clean, copy, here, type Seed, type World } from "./world"

// The private character profile is not an input to the setting generator.
// Build the first page from the actual location and roster, never a generated plot.
function opening(w: World) {
  const place = w.places[w.place]
  const lines = [place.scene]
  const current = here(w).filter((p) => p.state === "well")
  for (const p of current.slice(0, 2)) if (p.work) lines.push(p.name + " " + p.work + ".")
  w.journal[0] = { place: w.place, clock: w.clock, lines, targets: [], witnesses: current.map((p) => p.id) }
}

// Only the player's own brief defines the setting. In particular, discard
// unsolicited introductions, backstory and quests even if the provider adds them.
export function arrivalSeed(source: Seed, brief: string): Seed {
  const seed = copy(source)
  seed.premise = brief
  delete seed.event
  seed.opening = ""
  const w = begin(seed)
  opening(w)
  seed.opening = w.journal[0].lines.join("\n")
  return seed
}

// Reuse a world without reusing a single conversation or overwriting the original.
export function freshArrival(source: World, place: number, player: string, known: string, brief: string) {
  const base = source.journal[1]?.before ?? source
  const places = source.places.map((p, i) => {
    const { name, scene, exits } = base.places[i] ?? p
    return { name, scene, exits }
  })
  if (!places[place]) throw Error("Choose a starting place.")
  const cast = source.people.map((current, i) => {
    const original = base.people[i] ?? current
    const { name, role, pronouns } = current
    const { goal, line, work, location, destination } = original
    return { name, role, pronouns, goal, line, work, location, destination }
  })
  const seed = arrivalSeed(
    {
      name: source.name,
      art: source.art,
      commonKnowledge: source.commonKnowledge,
      premise: brief,
      places,
      people: cast,
      opening: "",
      landscape: source.landscape,
    },
    brief,
  )
  const w = begin(seed, clean(player, 1200) || "A stranger", known)
  w.place = place
  opening(w)
  return w
}
