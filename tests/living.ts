import assert from "node:assert/strict"
import test from "node:test"
import {
  begin,
  copy,
  facts,
  harbour,
  here,
  moment,
  orbital,
  validateSeed,
  voice,
  type World,
} from "../src/world"
import { play, undo } from "../src/engine"
import { context, enrich, generate } from "../src/writer"
import { imported } from "../src/store"

const start = () => begin(harbour)
const cause = (w: World, text: string, target?: string) => play(w, { mode: "Make happen", text, target })
const wait = (w: World, minutes: number) => play(w, { mode: "Wait", minutes, text: "wait" })
const travel = (w: World, text: string) => play(w, { mode: "Travel", text })
const say = (w: World, text: string, target?: string) => play(w, { mode: "Speak", text, target })
const snap = "I snap my fingers and set her ablaze. And go back to my music."
const group = "I set all of them on fire. Using my god like power."
const config = { key: "test", online: true, model: "deepseek/fixture" }
const provider = (result: unknown) => async () =>
  Response.json({ model: "deepseek/reported", choices: [{ message: { content: JSON.stringify(result) } }] })

test("the market sequence binds individual and group, including after reload", () => {
  const initial = start()
  const a = cause(say(initial, "Do you have change?", "p0"), snap)
  assert.equal(a.people[0].state, "burning")
  assert.equal(initial.people[0].state, "well")
  assert.deepEqual(a.journal.at(-1)?.targets, ["p0"])
  assert.equal(a.people[1].fear, 70)
  assert.equal(a.people[3].memories.length, 0)
  const b = cause(imported(a), group)
  assert.deepEqual(
    b.people.map((p) => p.state),
    ["burning", "burning", "burning", "well", "well", "well"],
  )
  assert.equal(facts(b).at(-1)?.text, group)
  assert.deepEqual(moment(undo(b)), moment(a))
  assert.deepEqual(facts(undo(b)), facts(a))
  const c = cause(b, "I restore all of them to life.")
  assert.ok(c.people.every((p) => p.state === "well"))
  assert.equal(facts(c).length, 1)
  assert.equal(wait(a, 2).people[0].state, "injured")
})
test("names, explicit target, speech and distant action are distinct", () => {
  assert.equal(say(start(), "I set everyone on fire.").people[1].state, "well")
  const remote = cause(start(), "I freeze Father Tomas")
  assert.equal(remote.people[3].state, "frozen")
  assert.equal(remote.people[0].memories.length, 0)
  assert.equal(cause(start(), "I kill him", "p5").people[5].state, "dead")
  assert.equal(cause(start(), "I turn the square to glass", "world").journal.at(-1)?.targets.length, 0)
  const gone = cause(start(), "I banish Marta")
  assert.ok(!here(gone).some((p) => p.id === "p0"))
  assert.equal(cause(gone, "I bring Marta back").people[0].state, "well")
})
test("no clock ticks inside stopped time, old laws retire and undo restores them", () => {
  const paused = cause(start(), "I freeze time.")
  const w = wait(paused, 1440)
  assert.equal(w.clock, paused.clock)
  assert.deepEqual(w.people, paused.people)
  const next = cause(w, "Time resumes.")
  assert.equal(next.stopped, false)
  assert.equal(facts(next).length, 1)
  assert.deepEqual(facts(undo(next)), facts(w))
  const rain = cause(next, "I make it rain.")
  assert.equal(rain.weather, "Rain")
  assert.equal(cause(rain, "I create a second moon.").moons, 2)
})
test("ferry branches even when the player is away, and the actor must actually arrive", () => {
  const good = wait(start(), 15)
  assert.match(good.places[2].scene, /empty/)
  assert.ok(good.people[0].memories.includes(good.event!.action))
  assert.ok(!good.journal.at(-1)!.lines.includes(good.event!.action))
  const late = wait(cause(start(), "I freeze Ivar."), 15)
  assert.match(late.places[2].scene, /tied/)
  assert.ok(
    travel(late, "North Quay")
      .journal.at(-1)
      ?.lines.some((x) => x.includes("tied")),
  )
  const orbitalArrival = wait(begin(orbital), 15)
  assert.ok(orbitalArrival.event?.done)
})
test("fear propagates through a meeting without passing on secret details", () => {
  const w = wait(cause(start(), snap), 2)
  const priest = w.people[3]
  assert.ok(priest.fear > 0)
  assert.match(priest.memories.join(" "), /warned me/)
  assert.ok(!priest.memories.includes("Saw: " + snap))
})
test("speaking for 36 turns moves the world, then undo stops at the history limit", () => {
  let w = start()
  for (let n = 0; n < 36; n++) w = say(w, "Hello")
  assert.equal(w.clock, start().clock + 36)
  assert.ok(w.people.every((p) => p.trips > 0))
  assert.ok(w.people.every((p) => p.memories.length <= 12))
  for (let i = 0; i < 13; i++) w = undo(w)
  assert.throws(() => undo(w))
})
test("generated priest and group identities are stable and do not rewrite everyone", () => {
  assert.equal(voice("Father John", "Priest", "she/her"), "he/him")
  assert.equal(voice("Jan", "Church boy", "she/her"), "he/him")
  assert.equal(voice("Church boys", "group", "she/her"), "they/them")
  assert.equal(voice("Ari", "Pilot", "they/them"), "they/them")
  const raw = copy(harbour)
  raw.people[3].pronouns = "she/her"
  const w = begin(validateSeed(raw))
  assert.equal(w.people[3].pronouns, "he/him")
  assert.equal(w.people[0].pronouns, "she/her")
  assert.throws(() => validateSeed({ people: [] }))
  assert.throws(() => imported({ version: 1 }))
})
test("a model can never veto a saved move, including the three reported denials", async (t) => {
  const base = cause(start(), snap)
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const fixtures = [
    provider({ detail: "Nothing happens." }),
    provider({ detail: "Nothing comes of it." }),
    provider({ detail: "Nothing catches." }),
    provider({ detail: "The town is quiet.", words: "It doesn't work." }),
    async () => Response.json({ choices: [{ message: { content: "", reasoning: "hidden" } }] }),
    async () => new Response("no", { status: 503 }),
    async () => {
      throw Error("network failure")
    },
  ]
  for (const fn of fixtures) {
    globalThis.fetch = fn
    const result = await enrich(base, config, new AbortController().signal)
    assert.deepEqual(moment(result), moment(base))
    assert.deepEqual(facts(result), facts(base))
    assert.ok(result.journal.at(-1)?.notice)
    assert.ok(!result.journal.at(-1)?.automatic)
  }
})
test("one call to the selected writer, no second judge or private bystander context", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  let calls = 0
  const s = start()
  s.people[2].goal = "Secret from the other side of town"
  const base = say(s, "How much?", "p0")
  assert.doesNotMatch(JSON.stringify(context(base)), /Secret from/)
  globalThis.fetch = async (_, options) => {
    calls++
    assert.equal(JSON.parse(String(options!.body)).model, config.model)
    return provider({
      words: "Three.",
      next: "Pack for the crossing.",
      state: "dead",
      pronouns: "he/him",
      trust: 900,
    })()
  }
  const w = await enrich(base, config, new AbortController().signal)
  assert.equal(calls, 1)
  assert.equal(w.people[0].goal, "Pack for the crossing.")
  assert.equal(w.people[0].trust, 5)
  assert.equal(w.people[0].state, "well")
  assert.equal(w.people[0].pronouns, "she/her")
  assert.equal(w.journal.at(-1)?.model, "deepseek/reported")
  assert.match(w.journal.at(-1)?.automatic?.[0] || "", /Three/)
})
test("forge and nonstandard changes retain the player's actual brief", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  globalThis.fetch = provider(harbour)
  const s = begin(await generate(config, "All walls are made of glass", "Zed", new AbortController().signal))
  const w = cause(s, "From now on every coin is a tiny sun.")
  assert.match(w.premise, /walls are made of glass/)
  const next = say(w, "Do you like that?")
  assert.ok(context(next).established.includes("From now on every coin is a tiny sun."))
})
test("an ordinary favor and an authored event preserve the player’s chosen identity", () => {
  const w = begin(harbour, "A journeyman carpenter")
  const paid = play(w, { mode: "Act", text: "I hand her three coins." })
  assert.equal(facts(paid).length, 0)
  assert.ok(paid.people[0].trust > 0)
  const boat = cause(paid, "The ferry arrives early.")
  assert.equal(boat.player, "A journeyman carpenter")
  assert.match(boat.places[2].scene, /moored/)
  assert.ok(boat.people.every((p) => p.fear === 0))
  const rain = cause(w, "It starts raining.")
  assert.ok(rain.people.every((p) => p.trust === 0 && p.fear === 0))
  assert.equal(rain.weather, "Rain")
  assert.ok(rain.people[0].memories.includes("Witnessed event: It starts raining."))
})
