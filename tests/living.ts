import assert from "node:assert/strict"
import test from "node:test"
import { begin, copy, facts, harbour, here, moment, orbital, validateSeed, type World } from "../src/world"
import { play, undo } from "../src/engine"
import { context, enrich, generate } from "../src/writer"
import { imported } from "../src/store"

const start = () => begin(harbour)
const wait = (w: World, minutes: number) => play(w, { mode: "Wait", minutes, text: "wait" })
const say = (w: World, text: string, target?: string) => play(w, { mode: "Speak", text, target })
const snap = "I snap my fingers and set her ablaze. And go back to my music."
const group = "I set all of them on fire. Using my god like power."
const config = { offscreen: 0, key: "test", online: true, model: "deepseek/fixture" }
const provider = (result: unknown) => async () =>
  Response.json({ model: "deepseek/reported", choices: [{ message: { content: JSON.stringify(result) } }] })

test("ferry branches even when the player is away, and the actor must actually arrive", () => {
  const good = wait(start(), 15)
  assert.match(good.places[2].scene, /empty/)
  assert.ok(good.people[0].memories.includes(good.event!.action))
  assert.ok(!good.journal.at(-1)!.lines.includes(good.event!.action))
  const late = wait(
    play(
      start(),
      { mode: "Act", text: "I freeze Ivar." },
      { view: "Ivar stops.", targets: ["p1"], state: "frozen", observations: [] },
    ),
    15,
  )
  assert.match(late.places[2].scene, /tied/)
  assert.ok(
    play(late, { mode: "Travel", place: 2, text: "North Quay" })
      .journal.at(-1)
      ?.lines.some((x) => x.includes("tied")),
  )
  const orbitalArrival = wait(begin(orbital), 15)
  assert.ok(orbitalArrival.event?.done)
})
test("fear propagates through a meeting without passing on secret details", () => {
  const w = wait(
    play(
      start(),
      { mode: "Act", text: snap },
      { view: "Fire.", observations: [{ id: "p1", seen: "Flames.", fear: 80 }] },
    ),
    2,
  )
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
import { freshArrival } from "../src/arrival"
import { view } from "../src/world"

function market() {
  const s = copy(harbour)
  s.name = "The Market"
  s.opening = "Rabi, you came! You met Astrid at the gate. You have a spell to complete."
  s.premise = "Rabi lived here for 49 years."
  s.landscape = "Fields run down to the coast. A river bends east around the hill."
  s.places[0] = { name: "Market", scene: "Woodsmoke hangs over the stalls." }
  s.places[1] = { name: "Charm Stall", scene: "Red thread hangs from a pole." }
  Object.assign(s.people[0], {
    name: "Helga",
    goal: "Sell honey",
    line: "Hello.",
    work: "weighs a jar of honey",
    destination: 1,
  })
  Object.assign(s.people[3], {
    name: "Astrid",
    role: "Herbalist",
    pronouns: "she/her",
    location: 1,
    destination: 1,
  })
  return s
}
const act = (w: World, text: string) => play(w, { mode: "Act", text })
const exitLine =
  '"No. I’m not from here. I’m going to leave you all to your own problems." I start walking I. The opposite direction. I make myself a jet it flies itself. I climb into it. "Seriously I don’t even know why I was here to begin with"'
const flyLine = "I get I. The jet and then fire it. And head overhead to see the landscape"
test("world creation ignores an invented biography, age, hook and introduction", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  let raw = ""
  globalThis.fetch = async (_, options) => {
    raw = String(options?.body)
    return provider(market())()
  }
  const seed = await generate(config, "A coastal town in 950.", new AbortController().signal)
  const w = begin(seed, "Rabi, 49 years old")
  assert.equal(w.event, undefined)
  assert.doesNotMatch(raw, /Rabi|49 years/)
  assert.doesNotMatch(JSON.stringify(seed), /Rabi|49 years|purse|met Astrid|spell/)
  assert.match(w.journal[0].lines.join(" "), /Helga weighs a jar of honey/)
  assert.doesNotMatch(w.journal[0].lines.join(" "), /Astrid/)
  const old = begin(market(), "Rabi")
  const saved = act(old, '"Please leave."')
  const fresh = freshArrival(saved, 0, "Rabi", "", "A coastal town")
  assert.notEqual(saved.id, fresh.id)
  assert.equal(saved.journal.length, 2)
  assert.equal(fresh.journal.length, 1)
  assert.ok(fresh.people.every((p) => !p.memories.length))
  assert.doesNotMatch(JSON.stringify(fresh.journal), /Rabi|Please leave|purse/)
})
const signal = new AbortController().signal
const pending = (w: World, text: string) => play(w, { mode: "Act", text }, "pending")
const hand = "I make myself a gun. An hk 415. And I holster it on my hand. Just in case."
const report = {
  view: "The HK 415 rests in your hand.",
  observations: [{ id: "p0", seen: "A dark metal object appears in the stranger’s hand.", fear: 35 }],
  speaker: "p0",
  items: ["HK 415"],
}
test("same text permits distinct meanings. No hand-off, threat, gender or target guessed from prose", () => {
  const w = start()
  const text = "Father, I did not hand her a gun. 'Burn it' is what he said."
  const blank = act(w, text)
  assert.deepEqual(blank.people, w.people)
  const a = play(w, { mode: "Act", text }, { ...report, targets: ["p1"] })
  const b = play(w, { mode: "Act", text }, { ...report, targets: ["p0"] })
  assert.deepEqual(a.journal[1].targets, ["p1"])
  assert.deepEqual(b.journal[1].targets, ["p0"])
  const custom = market()
  Object.assign(custom.people[0], { name: "Father", pronouns: "they/them" })
  assert.equal(validateSeed(custom).people[0].pronouns, "they/them")
})
test("market: interrupted read retries once, commits before dialogue and keeps the raw move private", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const queued = [undefined, report, { words: "Where did that come from?", state: "dead" }]
  const calls: any[] = []
  let saved: World | undefined
  globalThis.fetch = async (_, options) => {
    calls.push(JSON.parse(String(options?.body)))
    if (calls.length === 3) assert.deepEqual(saved?.belongings, ["HK 415"])
    return provider(queued.shift())()
  }
  const w = start()
  w.player = "secret identity"
  w.people[0].memories = ["hidden legacy raw move"]
  const stage = pending(w, hand)
  assert.throws(() => wait(stage, 10))
  const retry = await enrich(stage, config, signal)
  assert.ok(retry.journal[1].pending)
  assert.equal(retry.clock, w.clock)
  const done = await enrich(retry, config, signal, async (next) => {
    saved = copy(next)
  })
  assert.equal(done.clock, w.clock + 1)
  assert.equal(done.journal.length, 2)
  assert.equal(done.journal[1].model, "deepseek/reported")
  assert.equal(done.people[0].state, "well")
  assert.deepEqual(
    calls.map((c) => c.model),
    Array(3).fill(config.model),
  )
  assert.doesNotMatch(JSON.stringify(calls), /secret identity/)
  assert.doesNotMatch(JSON.stringify(calls[2]), /415|gun|hidden legacy|just in case/i)
  assert.match(JSON.stringify(calls[2]), /dark metal/)
  const next = play(
    done,
    { mode: "Act", text: '"You know what this is?"' },
    { view: "", observations: [{ id: "p0", heard: "You know what this is?", seen: "" }], speaker: "p0" },
  )
  assert.doesNotMatch(JSON.stringify(context(next)), /415|gun/i)
  assert.match(JSON.stringify(context(next)), /Where did that come/)
  assert.deepEqual(moment(undo(done)), moment(w))
})
test("speech cannot mutate bodies, move the player or reach absentees", () => {
  const w = play(
    start(),
    { mode: "Speak", text: group },
    {
      ...report,
      state: "dead",
      targets: ["p0"],
      movement: { kind: "airborne" },
      speaker: "p3",
      observations: [{ id: "p3", seen: "", heard: group }],
    },
  )
  assert.deepEqual(w.people, start().people)
  assert.equal(context(w), undefined)
  assert.equal(w.journey, undefined)
  assert.throws(() => play(start(), { mode: "Act", text: snap }, { ...report, state: "dead", targets: ["p3"] }))
})
test("walk together, board, fly, reload and land. No response from the abandoned scene", async (t) => {
  let w = play(
    begin(market()),
    { mode: "Act", text: "I walk with her" },
    { ...report, movement: { kind: "ground", place: 1, companions: ["p0"] } },
  )
  assert.equal(w.people[0].location, 1)
  w = play(w, { mode: "Act", text: exitLine }, { ...report, movement: { kind: "aboard", vehicle: "jet" } })
  assert.deepEqual(here(w), [])
  let calls = 0
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  globalThis.fetch = async () => {
    calls++
    return provider({
      ...report,
      view: "The river curls below.",
      movement: { kind: "airborne", vehicle: "jet" },
    })()
  }
  w = imported(await enrich(pending(w, flyLine), config, signal))
  assert.equal(calls, 1)
  assert.equal(view(w).name, "Above Charm Stall")
  assert.equal(context(w), undefined)
  assert.deepEqual(w.journal.at(-1)?.lines, ["The river curls below."])
  const ground = play(w, { mode: "Travel", place: 0, text: "Market" })
  assert.equal(ground.journey, undefined)
  assert.equal(undo(ground).journey?.kind, "airborne")
})
test("structured one and many effects persist and undo without parsing names", () => {
  const w = play(
    start(),
    { mode: "Make happen", target: "p0", text: snap },
    { view: "Flames.", state: "burning", observations: [] },
  )
  assert.equal(w.people[0].state, "burning")
  const two = imported(
    play(
      w,
      { mode: "Make happen", target: "all", text: group },
      { view: "Flames.", state: "burning", observations: [] },
    ),
  )
  assert.ok(here(two).every((p) => p.state === "burning"))
  assert.deepEqual(moment(undo(two)), moment(w))
})
test("time freeze, replacement and undo use typed facts", () => {
  const w = play(
    start(),
    { mode: "Make happen", text: "pause" },
    { view: "Still.", stopped: true, observations: [] },
  )
  assert.equal(wait(w, 100).clock, w.clock)
  const next = play(
    w,
    { mode: "Make happen", text: "resume" },
    { view: "Again.", stopped: false, observations: [] },
  )
  assert.equal(facts(next)[0].text, "resume")
  assert.equal(facts(undo(next))[0].text, "pause")
})
test("each character keeps a private belief and goal outside the narrator and other characters", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const first = start()
  first.premise += " Unseen trapdoor."
  first.people[0].goal = "Find the unpublished letter"
  first.people[1].goal = "Meet the fugitive"
  const queue = [
    report,
    { words: "Where did you find that?", belief: "Maybe a smith made it", next: "Hide my keys" },
    { ...report, speaker: "p1", observations: [{ id: "p1", seen: "A stranger nods." }] },
    { words: "Evening." },
    { ...report, observations: [{ id: "p0", seen: "The stranger came back." }] },
    { words: "It's you." },
  ]
  const messages: string[] = []
  globalThis.fetch = async (_, opts) => {
    messages.push(JSON.parse(String(opts?.body)).messages[1].content)
    return provider(queue.shift())()
  }
  let w = first
  for (const line of [hand, "I nod at Ivar", "I return to Marta"])
    w = await enrich(pending(w, line), config, signal)
  for (const i of [0, 2, 4])
    assert.doesNotMatch(messages[i], /unpublished letter|Hide my keys|smith made it|fugitive/)
  assert.doesNotMatch(messages[1], /trapdoor|fugitive|HK 415/)
  assert.match(messages[1], /unpublished letter/)
  assert.match(messages[3], /fugitive/)
  assert.doesNotMatch(messages[3], /Hide my keys|smith made it|dark metal|trapdoor/)
  assert.match(messages[5], /Hide my keys/)
  assert.match(messages[5], /smith made it/)
  assert.equal(w.people[0].belief, "Maybe a smith made it")
})

import { candidates, distances, perspective } from "../src/lives"
import { activity, traces } from "../src/world"
const online = { ...config, offscreen: 2 }
const choice = {
  activity: "lights a candle",
  minutes: 10,
  destination: 3,
  goal: "Find the missing ledger",
  belief: "The boat turned back",
  trace: "Wax drips onto the chapel steps.",
}

test("map routes, frequency, payload size and token limits vary by proximity, including legacy saves", () => {
  const w = wait(start(), 1)
  assert.deepEqual(distances(w), [0, 1, 1, 2, 3])
  assert.deepEqual(
    candidates(w, 4).map((c) => [c.p.id, c.detail, c.tokens]),
    [
      ["p3", "near", 360],
      ["p4", "regional", 220],
      ["p5", "distant", 140],
    ],
  )
  assert.equal(candidates(w).length, 2)
  const p = w.people[3]
  p.localNews = Array.from({ length: 8 }, (_, turn) => ({ turn, account: "x".repeat(250) }))
  const sizes = (["near", "regional", "distant"] as const).map(
    (t) => JSON.stringify(perspective(w, p, t)).length,
  )
  assert.ok(sizes[0] > sizes[1] && sizes[1] > sizes[2])
  for (const a of w.people) a.consideredAt = w.clock
  assert.equal(candidates(w).length, 0)
  w.clock += 5
  assert.deepEqual(
    candidates(w).map((c) => c.detail),
    ["near"],
  )
  w.clock += 15
  assert.deepEqual(
    candidates(w, 4).map((c) => c.detail),
    ["near", "regional"],
  )
  w.clock += 40
  assert.equal(candidates(w, 4).length, 3)
  w.journey = { kind: "airborne", scene: "Clouds." }
  assert.ok(candidates(w, 4).every((c) => c.detail === "distant"))
  const old = start()
  for (const pl of old.places) delete pl.exits
  const restored = wait(imported(old), 1)
  assert.equal(distances(restored)[1], 1)
  const custom = market()
  custom.places[0].exits = [4, 40, -1]
  assert.deepEqual(validateSeed(custom).places[0].exits, [4])
})
test("private decisions produce observable work, lasting evidence and scheduled travel, with full undo", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const initial = start()
  initial.player = "SECRET NOTES"
  initial.premise += " PRIVATE BRIEF"
  initial.belongings = ["SECRET ITEM"]
  initial.people[4].goal = "SECRET FRIDA"
  initial.people[3].goal = "SECRET TOMAS"
  const saved = wait(initial, 1)
  const calls: any[] = []
  globalThis.fetch = async (_, opts) => {
    const request = JSON.parse(String(opts?.body))
    calls.push(request)
    return provider(calls.length === 1 ? choice : { activity: "boils soup", destination: 3, minutes: 8 })()
  }
  const w = await enrich(saved, online, signal)
  assert.deepEqual(
    calls.map((c) => [c.model, c.max_tokens]),
    [
      [config.model, 360],
      [config.model, 220],
    ],
  )
  assert.match(JSON.stringify(calls[0]), /SECRET TOMAS/)
  assert.match(JSON.stringify(calls[1]), /SECRET FRIDA/)
  assert.doesNotMatch(JSON.stringify(calls[0]), /SECRET FRIDA|PRIVATE BRIEF|SECRET NOTES|SECRET ITEM/)
  assert.doesNotMatch(JSON.stringify(calls[1]), /SECRET TOMAS/)
  assert.deepEqual(w.journal[1].offscreen, { attempted: 2, applied: 2 })
  assert.deepEqual(w.journal[1].lines, saved.journal[1].lines)
  assert.equal(w.people[3].goal, choice.goal)
  assert.equal(w.people[3].belief, choice.belief)
  assert.equal(activity(w, w.people[3]), choice.activity)
  assert.equal(w.people[3].decision?.model, "deepseek/reported")
  assert.deepEqual(moment(undo(w)), moment(initial))
  const back = play(imported(w), { mode: "Travel", place: 1, text: "Chapel" })
  const lines = back.journal.at(-1)!.lines.join(" ")
  assert.match(lines, /Tomas lights a candle/)
  assert.match(lines, /Wax drips/)
  assert.doesNotMatch(lines, /ledger|turned back/)
  const later = wait(back, 5)
  assert.equal(later.people[3].location, 3)
  assert.equal(activity(later, later.people[3]), undefined)
  assert.deepEqual(traces(wait(later, 240), 1), [])
  assert.deepEqual(traces(freshArrival(w, 1, "", "", "A town"), 1), [])
  await enrich(w, online, signal)
  assert.equal(calls.length, 2)
})
test("offscreen messages reach only the chosen local listener, with separate simultaneous perspectives", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const w = wait(start(), 1)
  w.people[4].location = 1
  w.people[5].location = 1
  const requests: any[] = []
  globalThis.fetch = async (_, opts) => {
    const input = JSON.parse(JSON.parse(String(opts?.body)).messages[1].content)
    requests.push(input)
    if (requests.length === 1) {
      await new Promise((resolve) => setTimeout(resolve, 15))
      return provider({ ...choice, tell: "p4", words: "Meet at the gate." })()
    }
    return provider({
      activity: "sets out bread",
      minutes: 3,
      destination: 1,
      tell: "p1",
      words: "Unreachable!",
    })()
  }
  const done = await enrich(w, online, signal)
  assert.doesNotMatch(JSON.stringify(requests[1]), /Meet at the gate|lights a candle/)
  assert.ok(
    done.people[4].localNews?.some((n) => n.source === "Father Tomas" && n.account === "Meet at the gate."),
  )
  assert.match(JSON.stringify(perspective(done, done.people[4], "near")), /Meet at the gate/)
  assert.doesNotMatch(JSON.stringify(done.people[5]), /Meet at the gate|missing ledger/)
  assert.match(JSON.stringify(done.people[5]), /lights a candle/)
  assert.doesNotMatch(JSON.stringify(done), /Unreachable!/)
  assert.equal(wait(done, 3).people[4].trips, w.people[4].trips)
})
test("budgets apply to long waits, malformed decisions fail independently and forced states take priority", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const w = wait(start(), 1)
  let count = 0
  globalThis.fetch = async () => {
    count++
    if (count === 1) throw Error("offline")
    if (count === 2) return provider({ ...choice, destination: 900 })()
    return provider({ ...choice, destination: 0, state: "dead", clock: 0 })()
  }
  for (const cfg of [{ ...online, online: false }, config]) await enrich(w, cfg, signal)
  const stopped = copy(w)
  stopped.stopped = true
  await enrich(stopped, online, signal)
  const disabled = copy(w)
  disabled.people[3].state = "dead"
  disabled.people[4].state = "frozen"
  disabled.people[5].fear = 90
  await enrich(disabled, online, signal)
  assert.equal(count, 0)
  const next = await enrich(w, { ...online, offscreen: 4 }, signal)
  assert.deepEqual(next.journal[1].offscreen, { attempted: 3, applied: 1 })
  assert.equal(next.people[3].next, w.people[3].next)
  assert.equal(next.people[4].destination, w.people[4].destination)
  assert.equal(next.people[5].state, "well")
  assert.equal(next.people[5].decision?.detail, "distant")
  assert.equal(next.clock, w.clock)
  assert.deepEqual(traces(next, 4), [])
  assert.equal(candidates(wait(next, 1)).length, 0)
  await enrich(wait(next, 1440), { ...online, offscreen: 1 }, signal)
  assert.equal(count, 4)
})
test("the player turn is saved before concurrent actor work, interrupted background work cannot reverse it", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const controller = new AbortController()
  let calls = 0,
    committed = false
  globalThis.fetch = async () => {
    calls++
    if (calls === 1) return provider(report)()
    assert.ok(committed)
    if (calls === 2) return provider({ words: "Keep away." })()
    controller.abort()
    return provider(choice)()
  }
  const w = await enrich(pending(start(), hand), online, controller.signal, async (saved) => {
    assert.deepEqual(saved.belongings, ["HK 415"])
    committed = true
  })
  assert.ok(committed)
  assert.deepEqual(w.belongings, ["HK 415"])
  assert.ok(!w.people.some((p) => p.decision))
  assert.equal(w.journal.length, 2)
})
test("a private choice before a long wait can change the offscreen ferry, with one undo and one request", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const w = start()
  w.place = 1
  // The others already have plans. Ivar is the only resident due for a decision.
  for (const p of w.people) if (p.id !== "p1") p.consideredAt = w.clock
  let calls = 0
  globalThis.fetch = async (_, opts) => {
    calls++
    const msg = JSON.parse(JSON.parse(String(opts?.body)).messages[1].content)
    assert.equal(msg.self.name, "Ivar")
    assert.equal(msg.commitment.place, "North Quay")
    assert.equal(msg.commitment.time, "17:55")
    return provider({ activity: "repairs a rope", minutes: 30, destination: 2 })()
  }
  const stage = play(w, { mode: "Wait", text: "15 minutes", minutes: 15 }, "pending")
  assert.equal(stage.clock, w.clock)
  const final = await enrich(imported(stage), online, signal)
  assert.equal(calls, 1)
  assert.equal(final.clock, w.clock + 15)
  assert.equal(final.journal.length, 2)
  assert.match(final.places[2].scene, /tied/)
  assert.match(wait(w, 15).places[2].scene, /empty/)
  assert.deepEqual(moment(undo(final)), moment(w))
  assert.deepEqual(final.journal[1].offscreen, { attempted: 1, applied: 1 })
})

import { partner } from "../src/conversation"

const speakOnline = (w: World, text: string, target?: string) =>
  enrich(play(w, { mode: "Speak", text, target }, "pending"), config, signal)
test("Sigtuna: dialogue in Act and consecutive Speak turns remain with Helga without replaying scenery", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const w = start()
  w.places[0] = { name: "Sigtuna", scene: "The scent of herbs and roasting meat fills the square." }
  w.people[0].name = "Helga"
  w.people[0].role = "town elder"
  w.journal[0].lines = [w.places[0].scene, "Helga walks through the crowd."]
  const opening =
    'I look around. "Ah I am here." I say to myself. I make an arcteryx jacket appear on me. I pull up the hood.'
  const question = '"Hi. Can you tell me where one might go find the current lord of this place?"'
  const followUp = '"Oh so it’s garbage. Ok cool. Can you point me to a real governance? Or a city?"'
  const hello = '"Hello?"'
  const requests: any[] = []
  const queue = [
    {
      kind: "mixed",
      view: "You draw the hood over your head.",
      observations: [{ id: "p0", seen: "The visitor pulls up a hood." }],
      speaker: null,
      items: ["Arcteryx"],
    },
    {
      kind: "speech",
      view: "The scent of herbs and roasting meat fills the square.",
      observations: [{ id: "p0", heard: question }],
      speaker: null,
    },
    { detail: "Helga stops mid-step.", words: "We have a reeve." },
    { words: "You can try Uppsala." },
    { words: "I said Uppsala." },
  ]
  globalThis.fetch = async (_, opts) => {
    requests.push(JSON.parse(JSON.parse(String(opts?.body)).messages[1].content))
    return provider(queue.shift())()
  }
  const jacket = await enrich(pending(w, opening), config, signal)
  const asked = await enrich(pending(jacket, question), config, signal)
  assert.deepEqual(asked.journal[2].lines, [])
  assert.equal(partner(asked)?.name, "Helga")
  const next = await speakOnline(imported(asked), followUp)
  const last = await speakOnline(next, hello)
  assert.deepEqual(
    last.journal.slice(2).map((e) => [e.voice, e.reply, e.lines]),
    [
      ["p0", "We have a reeve.", []],
      ["p0", "You can try Uppsala.", []],
      ["p0", "I said Uppsala.", []],
    ],
  )
  assert.equal(last.clock, w.clock + 4)
  assert.equal(requests.length, 5)
  assert.doesNotMatch(JSON.stringify(requests[1].recent), /herbs|draw the hood/)
  for (const r of requests.slice(2)) {
    assert.equal(r.speaker.name, "Helga")
    assert.doesNotMatch(JSON.stringify(r), /roasting meat|mid-step|Arcteryx|Ah I am here/)
  }
  assert.equal(requests[3].perceived, "Heard: " + followUp)
  assert.equal(requests[4].perceived, "Heard: " + hello)
  assert.match(JSON.stringify(requests[4].past), /try Uppsala/)
  assert.equal(last.people[1].memories.length, 0)
})
test("explicit and group audiences, semantic choice, stopped time and absence", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const inputs: any[] = []
  globalThis.fetch = async (_, opts) => {
    const input = JSON.parse(JSON.parse(String(opts?.body)).messages[1].content)
    inputs.push(input)
    return provider(input.people ? { speaker: "p1" } : { words: "Yes." })()
  }
  const w = start()
  const first = await speakOnline(w, "Is there a crossing?")
  assert.equal(first.journal[1].voice, "p1")
  assert.deepEqual(Object.keys(inputs[0]).sort(), ["people", "words"])
  const redirected = await speakOnline(first, "Can I ask you instead?", "p0")
  assert.equal(redirected.journal[2].voice, "p0")
  assert.deepEqual(redirected.journal[2].witnesses, ["p0"])
  const all = await speakOnline(redirected, "Can anyone hear me?", "all")
  assert.deepEqual(all.journal[3].witnesses, ["p0", "p1", "p2"])
  assert.equal(inputs.length, 4)
  w.stopped = true
  const frozen = await speakOnline(w, "Hello?")
  assert.equal(frozen.clock, w.clock)
  assert.equal(frozen.journal[1].voice, undefined)
  w.stopped = false
  w.journey = { kind: "airborne", scene: "Clouds." }
  const alone = await speakOnline(w, "Hello?")
  assert.deepEqual(alone.journal[1].lines, ["No one is within earshot."])
  assert.equal(inputs.length, 4)
})
test("a departing listener can reply before leaving. Retrying an empty reply never advances time twice", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  let calls = 0
  globalThis.fetch = async () => provider(++calls === 1 ? {} : { words: "I'm going to the quay." })()
  const w = start()
  w.people[0].next = w.clock + 1
  const failed = await speakOnline(w, "Where are you going?", "p0")
  assert.equal(failed.people[0].location, 2)
  assert.equal(failed.journal[1].needsReply, true)
  assert.equal(partner(failed), undefined)
  const before = failed.people.map((p) => p.trips)
  failed.journal[1].offscreen = { attempted: 1, applied: 1 }
  const retried = await enrich(imported(failed), { ...config, offscreen: 2 }, signal)
  assert.equal(calls, 2)
  assert.equal(retried.clock, w.clock + 1)
  assert.equal(retried.journal.length, 2)
  assert.deepEqual(
    retried.people.map((p) => p.trips),
    before,
  )
  assert.equal(retried.journal[1].reply, "I'm going to the quay.")
  assert.equal(retried.journal[1].needsReply, undefined)
  assert.equal(retried.journal[1].notice, undefined)
  assert.deepEqual(moment(undo(retried)), moment(w))
})
test("beta 3 saves continue after a missed reply without carrying old stage directions forward", async (t) => {
  const original = fetch
  t.after(() => {
    globalThis.fetch = original
  })
  const w = start()
  w.focus = ["p0"]
  w.journal.push({
    command: { mode: "Act", text: "Where is he?" },
    voice: "p0",
    perception: { p0: "Heard: Where is he?" },
    clock: w.clock,
    place: 0,
    targets: [],
    witnesses: ["p0"],
    lines: ["The square bustles."],
    automatic: ["Marta stops mid-step.", "“Down the road.”"],
  })
  w.journal.push({
    command: { mode: "Speak", text: "Hello?" },
    clock: w.clock,
    place: 0,
    targets: [],
    witnesses: [],
    lines: ["The square bustles."],
  })
  let input: any
  globalThis.fetch = async (_, opts) => {
    input = JSON.parse(JSON.parse(String(opts?.body)).messages[1].content)
    return provider({ words: "Where the road forks." })()
  }
  const done = await speakOnline(imported(w), "How far?")
  assert.equal(input.speaker.name, "Marta")
  assert.match(JSON.stringify(input), /Down the road/)
  assert.doesNotMatch(JSON.stringify(input), /mid-step|bustles/)
  assert.equal(done.journal.at(-1)?.reply, "Where the road forks.")
})
