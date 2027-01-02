// What the engine promises whichever model is behind it. How good the writing is can't be tested here.
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"
import ts from "typescript"
import { call as real, ModelError, type Ask } from "../src/engine/model"
import { bringOver } from "../src/engine/older"
import { again, copied, fresh, mend, parse, pieces, weave } from "../src/engine/text"
import { engine, wish } from "../src/engine/turn"
import type { World } from "../src/engine/types"
import { back, by, erase } from "../src/engine/world"
import { answer, jobOf } from "./fake.mjs"

const config = { key: "k", people: "p", page: "g", record: "r" }
const hooks = () => ({ signal: new AbortController().signal })
type Call = { job: string; user: string; ask: Ask }

function shop(twist: Record<string, unknown> = {}) {
  const calls: Call[] = []
  const e = engine(async (_, ask) => {
    const job = jobOf(ask.system)
    calls.push({ job, user: ask.user, ask })
    const text = answer(ask.system, ask.user, twist)
    ask.delta?.(text)
    return { text, data: ask.shape ? parse(text) : undefined, cost: 0.001, model: ask.model }
  })
  return { ...e, calls, twist, of: (job: string) => calls.filter((c) => c.job === job) }
}
async function start(twist: Record<string, unknown> = {}) {
  const s = shop(twist)
  const w = await s.forge("a house", config, hooks())
  s.calls.length = 0
  const turn = async (w: World, typed: string) => s.after(await s.play(w, typed, config, hooks()), config, hooks())
  return { s, w, turn, bea: w.people[0], cal: w.people[1] }
}

test("there are no regular expressions in the game", () => {
  for (const f of readdirSync("src", { recursive: true }) as string[]) {
    if (!f.endsWith(".ts") && !f.endsWith(".tsx")) continue
    const file = ts.createSourceFile(f, readFileSync("src/" + f, "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const walk = (n: ts.Node) => {
      assert.ok(n.kind !== ts.SyntaxKind.RegularExpressionLiteral && !(ts.isIdentifier(n) && n.text === "RegExp"), f + ": " + n.getText())
      n.forEachChild(walk)
    }
    walk(file)
  }
})

test("a new world has other people in it and never a second copy of the player", async () => {
  const { w } = await start()
  assert.deepEqual(w.people.map((p) => p.name), ["Bea", "Cal"])
  assert.deepEqual(w.here, [w.people[0].id])
  assert.equal(w.clock, 8 * 60)
  const nobody = [{ name: "Bea Hart", here: false }, { name: "Cal", here: false }]
  const other = await shop({ forge: { people: nobody } }).forge("x", config, hooks())
  assert.deepEqual(other.here, [other.people[0].id], "Bea's at the stove on the first page")
})

test("nobody is handed what they couldn't know", async () => {
  const { s, w, turn } = await start({ read: { outward: "Ada waves.", thought: "ADA PRIVATE" } })
  let now = await turn(w, "I wave *ADA MARKED*")
  now = await turn(now, "I wave")
  const minds = s.of("mind")
  assert.ok(minds.length >= 2)
  for (const c of minds) for (const no of ["ADA PRIVATE", "ADA MARKED", "THE SECRET IS THE LETTER", "Won the lottery"]) assert.ok(!c.user.includes(no), no)
  // Their own thoughts come back to them, and to nobody else.
  assert.ok(minds.at(-1)!.user.includes("BEA PRIVATE"))
  for (const job of ["narrate", "settle", "read", "live"]) for (const c of s.of(job)) assert.ok(!c.user.includes("BEA PRIVATE"), job)
  // What's private to the player colours the page and goes no further.
  assert.ok(s.of("narrate")[0].user.includes("ADA PRIVATE"))
  assert.ok(s.of("narrate")[0].user.includes("ADA MARKED"))
  assert.ok(!now.turns.some((t) => t.seen.includes("PRIVATE")))
})

test("somebody who wasn't there isn't told", async () => {
  const { s, w, turn, cal } = await start({ settle: { seen: "SOMETHING IN THE KITCHEN" } })
  let now = w
  for (let i = 0; i < 9; i++) now = await turn(now, "Morning")
  const his = s.of("live").filter((c) => c.user.includes("Cal, 30"))
  assert.ok(his.length)
  for (const c of his) assert.ok(!c.user.includes("SOMETHING IN THE KITCHEN"))
  assert.ok(by(now, cal.id)!.diary.length)
  assert.ok(now.people[0].diary.length, "and Bea, who was there, wrote it down")
})

test("the words on the page are the words they said, whatever the narrator writes", async () => {
  const says = "Morning. You're up early for once."
  const pages = [
    "{Bea 1} {Bea 2}",
    "Bea turns.\n\n{Bea 1}\n\n{Bea 2}",
    "Bea {Bea}",
    "“Morning. You’re up early for once. {Bea 1}” she says.",
    'She laughs. "Morning, you are up early for once!"',
    "{Bea 1} {Bea 1} {Bea 2} {Zed 4}",
    "“Morning.” Bea shrugs. “You're up early for once.”",
    "“Bea 1” “Bea 2”",
    "Bea shrugs.",
  ]
  for (const narrate of pages) {
    const { w, s } = await start({ narrate })
    const got = await s.play(w, "Morning", config, hooks())
    const prose = got.turns.at(-1)!.prose
    assert.equal(prose.split("up early for once").length, 2, narrate + " => " + prose)
    assert.ok(prose.includes("You're up early for once"), prose)
    assert.ok(!prose.includes("{") && !prose.includes("””"), prose)
  }
  assert.deepEqual(pieces(says), ["Morning. You're up early for once."])
})

test("two people in a row each get their own quotation", () => {
  const lines = [
    { who: "Bea", n: 1, text: "Is it raining?" },
    { who: "Cal", n: 1, text: "It is." },
  ]
  assert.equal(weave("{Bea 1} {Cal 1} He sits.", lines).text, "Bea says, “Is it raining?”\n\nCal says, “It is.” He sits.")
  assert.equal(weave("Bea {Bea 1}\n\nCal says {Cal 1}", lines).text, "Bea says, “Is it raining?”\n\nCal says, “It is.”")
  // Half a marker never reaches the screen.
  assert.equal(weave("Bea looks up. {Be", lines, true).text, "Bea looks up.")
  assert.equal(mend('She nods. "Is it rai', lines, "", true).trim(), "She nods.")
  assert.equal(weave(mend("She looks up.\n\n{I\n\nThe pot ticks.", [{ who: "Ingrid", n: 1, text: "I heard you." }], ""), [{ who: "Ingrid", n: 1, text: "I heard you." }]).text, "She looks up.\n\n“I heard you.”\n\nThe pot ticks.")
  assert.equal(weave("She sits. }\n\n{Bea 1}}", [{ who: "Bea", n: 1, text: "Sit down." }]).text, "She sits.\n\n“Sit down.”")
  assert.equal(mend('"Nice hat," you say.\n\nHe grins.', lines, "Ada says “Nice hat.”"), "He grins.")
})

test("killing somebody kills them, and they stay dead", async () => {
  const { s, w, turn, bea } = await start({ read: { outward: "Ada stops Bea's heart.", kills: true } })
  let now = await turn(w, "I stop Bea's heart")
  assert.equal(by(now, bea.id)!.status, "dead")
  assert.ok(!now.here.includes(bea.id))
  assert.equal(s.of("mind").length, 0, "nobody's asked what they do about having been killed")
  assert.ok(now.turns.at(-1)!.changes.includes("Bea is dead"))
  // A list that still has her in it doesn't bring her back, and her talking is pointed out.
  s.twist.read = { outward: "Ada waits.", to: ["Bea"] }
  s.twist.settle = { here: ["Bea"], up_and_talking: ["Bea"] }
  now = await turn(now, "Hello?")
  assert.equal(by(now, bea.id)!.status, "dead")
  assert.ok(!now.here.includes(bea.id))
  assert.ok(now.turns.at(-1)!.wrong!.includes("Bea is dead"))
  // Unless the player says so.
  s.twist.read = { outward: "Ada waits.", raises: ["Bea"], to: ["Bea"] }
  s.twist.settle = {}
  now = await turn(now, "((Bea is alive))")
  assert.equal(by(now, bea.id)!.status, "alive")
})

test("a declaration is so, and lasts if it's the lasting kind", async () => {
  const { s, w, turn } = await start({ keep: { lasting: ["There are two moons."] } })
  let now = await turn(w, "((There are two moons.)) I look up")
  assert.deepEqual(now.truths, [{ text: "There are two moons.", open: true, made: true }])
  assert.ok(s.of("mind")[0].user.includes("There are two moons."))
  assert.ok(s.of("narrate")[0].user.includes("There are two moons."))
  now = await turn(now, "I look down")
  assert.equal(now.truths.length, 1, "nothing declared, so nothing added")
})

test("what the player asks to have dropped is dropped for the day", async () => {
  const { s, w, turn } = await start({ read: { outward: "Ada says “Drop it.”", drop: "going out on Saturday" } })
  let now = await turn(w, "Drop it")
  assert.ok(s.of("mind")[0].user.includes("going out on Saturday"))
  s.twist.read = {}
  now = await turn(now, "Morning")
  assert.ok(s.of("mind")[1].user.includes("going out on Saturday"))
  now.clock += 1440
  await turn(now, "Morning")
  assert.ok(!s.of("mind")[2].user.includes("left alone, so"))
})

test("what can't be done is news to whoever saw it, once, and nobody's told how to take it", async () => {
  const { s, w, turn } = await start({ read: { impossible: true } })
  let now = await turn(w, "I lift the church into the sky")
  assert.ok(s.of("mind").at(-1)!.user.includes("can't be done"))
  s.twist.read = {}
  now = await turn(now, "So?")
  assert.ok(!s.of("mind").at(-1)!.user.includes("can't be done"))
})

const secret = { what: "Ada made a LOAF from nothing.", knows: [], aimed_at: [], others: "Ada stands in the kitchen.", past: false }
test("there's one answer to who knows what, and everybody's told from it", async () => {
  const { s, w, bea, cal } = await start({
    read: { outward: "Ada pulls a LOAF out of the air.", impossible: true, secret, stirs: ["Cal"] },
    mind: { does: "", says: "Well, good morning to you.", thinks: "" },
    settle: { seen: "Ada pulled a LOAF out of the air.", here: ["Bea", "Cal"] },
    lose: { in_it: true, again: "Ada stood in the kitchen." },
  })
  w.here.push(cal.id)
  cal.where = w.place
  let now = await s.after(await s.play(w, "I make a LOAF, and only Bea sees", config, hooks()), config, hooks())
  const [hers, his] = s.of("mind").map((c) => c.user)
  assert.ok(hers.includes("LOAF") && hers.includes("can't be done"))
  assert.ok(!his.includes("LOAF") && !his.includes("can't be done") && his.includes("Ada stands in the kitchen."))
  assert.ok(s.of("narrate")[0].user.includes("Ada and Bea know, and nobody else"))
  assert.ok(s.of("check").some((c) => c.user.includes("aren't down as knowing")))
  assert.ok(now.turns.at(-1)!.changes.some((x) => x.includes("Only Bea and you know")))
  // It stays that way for as long as anybody goes back over it.
  s.twist.read = { stirs: ["Cal"] }
  s.calls.length = 0
  now = await s.play(now, "Nice day", config, hooks())
  assert.ok(s.of("mind")[0].user.includes("LOAF") && !s.of("mind")[1].user.includes("LOAF"))
  // Until somebody tells him.
  s.twist.settle = { found_out: ["Cal"] }
  now = await s.after(now, config, hooks())
  assert.deepEqual(now.turns.at(-2)!.hidden!.told, [cal.id])
  assert.ok(!now.turns.at(-2)!.hidden!.knows.includes(cal.id) && now.turns.at(-2)!.hidden!.knows.includes(bea.id))
})

test("what people are made to forget is gone out of their heads, and comes back if it's taken back", async () => {
  const lose = (user: string) => (user.split("THE PIECE")[1].includes("LOAF") ? { in_it: true, again: "Nothing much happened." } : {})
  const { s, w, turn, bea, cal } = await start({ settle: { seen: "Ada pulled a LOAF out of the air.", here: ["Bea", "Cal"], word: "There's a LOAF." }, lose })
  w.here.push(cal.id)
  cal.where = w.place
  const before = await turn(w, "I make a LOAF")
  by(before, cal.id)!.now = "I saw a LOAF come out of nowhere."
  s.twist.read = { outward: "Ada makes everybody forget the LOAF.", impossible: true, stirs: ["Cal"], secret: { ...secret, past: true }, declares: ["Everybody forgets the LOAF."] }
  s.calls.length = 0
  const after = await s.play(before, "I make them forget", config, hooks())
  assert.ok(!s.of("mind").find((c) => c.user.includes("Cal, 30"))!.user.includes("LOAF"))
  assert.ok(s.of("mind").find((c) => c.user.includes("Bea, 41"))!.user.includes("LOAF"))
  assert.equal(by(after, cal.id)!.now, "Nothing much happened.")
  assert.equal(by(after, bea.id)!.now, by(before, bea.id)!.now)
  const undone = back(after)
  assert.deepEqual(undone.turns.map((t) => [t.hidden, t.word]), before.turns.map((t) => [t.hidden, t.word]))
  assert.ok(by(undone, cal.id)!.now.includes("LOAF"))
})

test("only somebody with a reason to gets a turn", async () => {
  const { s, w, cal } = await start()
  w.here.push(cal.id)
  cal.where = w.place
  await s.play(w, "“Morning, Bea.”", config, hooks())
  assert.equal(s.of("mind").length, 1)
  assert.ok(s.of("narrate")[0].user.includes("Cal\nNothing you'd notice."), "he's still there")
  s.twist.read = { stirs: ["Cal"] }
  s.calls.length = 0
  await s.play(w, "“Morning, Bea.”", config, hooks())
  assert.equal(s.of("mind").length, 2)
})

test("a face in the crowd stays one, and somebody who's just walked up isn't a second person", async () => {
  const { w, turn, cal } = await start({ settle: { newcomers: [{ name: "man in a cap", who: "He's staring", already: "", talked: false }, { name: "man with a beard", who: "Painty hands", already: "Cal", talked: true }] } })
  const now = await turn(w, "I look about")
  assert.deepEqual(now.people.map((p) => p.name), ["Bea", "Cal"])
  assert.ok(now.here.includes(cal.id))
})

test("a message to the player gets to the player, word for word, and to nobody else", async () => {
  const { s, w, turn, cal } = await start()
  const text = "Would Bea like to come and help me paint? And don't tell anybody about the PARROT."
  w.coming = [{ who: cal.id, what: "Cal sends Ada a note.", words: text, inPerson: false, due: 0, dueTurn: 0 }]
  s.twist.settle = { seen: "A note came. It said “" + text + "”" }
  let now = await turn(w, "I sit down")
  assert.ok(now.turns.at(-1)!.prose.includes(text))
  assert.ok(!s.of("mind")[0].user.includes("PARROT"))
  now = await turn(now, "What parrot?")
  assert.ok(!s.of("mind")[1].user.includes("PARROT"), "and she doesn't pick it up afterwards")
  assert.ok(s.of("read")[1].user.includes("PARROT"), "but it's there to be shown to her")
})

test("somebody who says they're coming has said so to the player before they get there", async () => {
  const { s, w, turn, cal } = await start()
  w.coming = [{ who: cal.id, what: "Cal walks over.", words: "On my way, ten minutes.", inPerson: true, due: 0, dueTurn: 0 }]
  let now = await turn(w, "I sit down")
  assert.ok(now.turns.at(-1)!.prose.includes("On my way, ten minutes."))
  assert.ok(!now.turns.at(-1)!.witnesses.includes(cal.id))
  for (let i = 0; i < 3; i++) now = await turn(now, "I wait")
  assert.ok(now.turns.at(-1)!.acts.some((a) => a.who === cal.id))
  assert.ok(s.of("mind").some((c) => c.user.includes("Cal walks over.")))
})

test("one thing turns up at a time", async () => {
  const { w, turn, cal } = await start()
  const c = { who: cal.id, what: "Cal sends a note.", inPerson: false, due: 0, dueTurn: 0 }
  w.coming = [{ ...c, words: "The first of them is this." }, { ...c, words: "The second of them is this." }]
  let now = await turn(w, "I sit down")
  now = await turn(now, "I sit")
  assert.equal(now.coming.length, 1)
})

test("a stranger who's spoken to is somebody before they answer", async () => {
  const { s, w, turn } = await start({ read: { to: [], strangers: ["the man by the door", "another man"] }, sketch: { name: "Ned Pike" }, mind: { does: "Ned Pike scratches his neck." } })
  const now = await turn(w, "Hey, you by the door")
  assert.ok(s.calls.findIndex((c) => c.job === "sketch") < s.calls.findIndex((c) => c.job === "mind"))
  const his = s.of("mind").find((c) => c.user.includes("Ned Pike, 40"))!
  assert.ok(his.user.includes("You'd never met before this"))
  assert.ok(!his.user.includes("Lives here"))
  assert.ok(!s.of("narrate")[0].user.includes("Ned"), "and nobody's told the player his name")
  assert.equal(now.people.filter((p) => p.called === "Ned Pike").length, 1)
  assert.equal(now.people.at(-1)!.name, "man by the door", "the article's put back where it's wanted")
  assert.ok(!s.of("sketch")[0].user.includes("Bea is at the stove."), "and he isn't made out of a page he wasn't on")
})

test("what the player makes stays made, and gets in everybody's way", async () => {
  const wall = "Nobody can come within ten paces of the house and live."
  const { s, w, turn, cal } = await start({ keep: { lasting: [wall] }, read: { impossible: true }, cross: { happens: "dies", noticed: "A hat lands on the grass." } })
  let now = await turn(w, "I draw a line round the house")
  assert.deepEqual(now.truths, [{ text: wall, open: false, made: true }])
  now.coming = [{ who: cal.id, what: "Cal comes to the door.", inPerson: true, due: 0, dueTurn: 0 }]
  s.twist.keep = {}
  now = await turn(now, "I wait")
  assert.equal(by(now, cal.id)!.status, "alive", "nobody knows yet, so he isn't there yet")
  assert.ok(!s.of("mind").some((c) => c.user.includes("Cal comes to the door")))
  s.calls.length = 0
  now = await turn(now, "I wait")
  assert.equal(by(now, cal.id)!.status, "dead")
  assert.equal(s.of("mind").length, 1, "he never got to say anything")
  const page = s.of("narrate")[0].user
  assert.ok(page.includes(wall) && page.includes("A hat lands") && !page.includes("Cal comes to the door"))
  s.twist.keep = { over: [wall] }
  assert.deepEqual((await turn(now, "I rub the line out")).truths, [])
})

test("whoever's shut out hears nothing, says nothing and can't be written back in", async () => {
  const { s, w, turn, bea } = await start({ read: { divides: true }, divide: { place: "The Tower", with_them: [], cut_off: ["Bea"], closed: true }, settle: { place: "The Kitchen" } })
  const now = await turn(w, "I go up the tower and lock it")
  assert.equal(s.of("mind").length, 0)
  assert.deepEqual([now.place, now.here, now.shut], ["The Tower", [], true])
  assert.ok(by(now, bea.id)!.diary.length > 0)
})

test("the woman isn't somebody you've been calling by name", async () => {
  const { s, w, turn, bea } = await start({ read: { outward: "Ada shoots the woman.", kills: true }, killed: { killed: [{ words: "the woman", how: "a description" }] }, death: { is_them: true } })
  w.turns.push({ ...w.turns[0], id: "t9", typed: "Hello, Bea" } as any)
  assert.equal(by(await turn(w, "I shoot the woman"), bea.id)!.status, "alive")
  assert.ok(!s.of("death").some((c) => c.user.includes("THE PERSON\nBea")), "she was never up for it")
  s.twist.killed = { killed: [{ words: "you", how: "whoever they're talking to" }] }
  assert.equal(by(await turn(w, "I shoot you"), bea.id)!.status, "dead")
})

test("a fact that isn't common knowledge never reaches anybody in the story", async () => {
  const { s, w, turn } = await start()
  w.truths.push({ text: "THE GATE IS HELD BY MAGNETS", open: false, made: true }, { text: "THE MOON IS GREEN", open: true })
  await turn(w, "Morning")
  const minds = s.of("mind").map((c) => c.user)
  assert.ok(minds.length && minds.every((u) => !u.includes("MAGNETS") && u.includes("THE MOON IS GREEN")))
  assert.ok(s.of("narrate")[0].user.includes("MAGNETS"))
})

test("whoever wasn't killed knows it, and the page can't kill them by mistake", async () => {
  const { s, w, turn, bea } = await start({ read: { outward: "Ada shoots the woman.", kills: true }, killed: { killed: [{ words: "the woman", how: "a description" }] }, death: { is_them: false }, settle: { dead: ["Bea"] } })
  const now = await turn(w, "I shoot the woman")
  assert.equal(by(now, bea.id)!.status, "alive")
  assert.ok(now.turns.at(-1)!.wrong?.includes("Bea is alive"))
  assert.ok(s.of("mind")[0].user.includes("you're not who Ada just killed"))
  assert.ok(s.of("narrate")[0].user.includes("ALIVE AND UNTOUCHED\nBea"))
})

test("a stranger is only killed if the words have to mean them", async () => {
  const { s, w, turn, bea } = await start({ read: { kills: true }, killed: { killed: [{ words: "the woman", how: "a description" }] }, death: { is_them: false } })
  bea.name = "Woman in a shawl"
  assert.equal(by(await turn(w, "I shoot the woman"), bea.id)!.status, "alive")
  s.twist.death = { is_them: true }
  assert.equal(by(await turn(w, "I shoot the woman"), bea.id)!.status, "dead")
})

test("stage directions don't get said out loud", async () => {
  const { w, turn } = await start({ mind: { says: "Morning. (she wipes her hands) Kettle's on." } })
  assert.equal((await turn(w, "Morning")).turns.at(-1)!.acts[0].says, "Morning. Kettle's on.")
})

test("a point gets made once", async () => {
  const { s, w, turn } = await start({ mind: { says: "There'll be trouble about that roof before Friday. Morning." } })
  const now = await turn(w, "Morning")
  s.twist.mind = { says: "There'll be trouble about that roof before Friday, mind. Tea?" }
  assert.equal((await turn(now, "Hm")).turns.at(-1)!.acts[0].says, "Tea?")
})

test("a story saved before any of that still plays", async () => {
  const { w, turn } = await start()
  const old = w as any
  delete old.dropped
  assert.equal((await turn(old, "Morning")).turns.length, 2)
})

test("worn-out sentences go, and take nothing else with them", () => {
  assert.equal(fresh("She laughs at goats. When amazed, she goes quiet. She likes rain."), "She laughs at goats. She likes rain.")
  assert.equal(fresh("That’s not nothing. I'll fetch Bjorn."), "I'll fetch Bjorn.")
  assert.equal(fresh("That's not nothing."), "That's not nothing.")
  assert.equal(fresh("Don't, that wall's load-bearing. Move."), "Don't, that wall's load-bearing. Move.")
  assert.equal(fresh("She nods. {Bea 1}\n\nThe room goes quiet.\n\nRain starts."), "She nods. {Bea 1}\n\nRain starts.")
})

test("words the player never typed are pointed out, and only if they're really there", async () => {
  const { s, w, turn } = await start({ narrate: "“I love you,” you say. {Bea}", settle: { put_in_mouth: "I love you" } })
  assert.ok((await turn(w, "Morning")).turns.at(-1)!.wrong)
  // Even when the model that's meant to notice doesn't.
  s.twist.settle = {}
  assert.ok((await turn(w, "Morning")).turns.at(-1)!.wrong)
  assert.equal((await turn(w, "I love you")).turns.at(-1)!.wrong, undefined)
  s.twist.settle = { put_in_mouth: "I love you" }
  s.twist.narrate = "{Bea}"
  assert.equal((await turn(w, "Morning")).turns.at(-1)!.wrong, undefined)
})

test("next morning is in the morning, however long the model thought that was", async () => {
  for (const [clock, minutes, hour, want] of [
    [18 * 60, 480, 7, 1440 + 7 * 60],
    [18 * 60, 0, 7, 1440 + 7 * 60],
    [26 * 60, 300, 7, 1440 + 7 * 60],
    [9 * 60, 0, 20, 20 * 60],
    [10 * 60, 3 * 1440, 7, 3 * 1440 + 7 * 60],
  ]) {
    const { s, w } = await start({ read: { minutes: 90 }, later: { skips: true, minutes, until_hour: hour } })
    w.clock = clock
    assert.equal((await s.play(w, "Next morning", config, hooks())).turns.at(-1)!.clock, want)
  }
})

test("an asked-for thing goes to one person, once, and stops when it's happened", async () => {
  const { s, w, turn, bea } = await start({ settle: { asked_for_happened: true } })
  let now = wish(w, "She offers Ada a job.", "next", bea.id)
  now = await turn(now, "Morning")
  assert.ok(s.of("mind")[0].user.includes("She offers Ada a job."))
  assert.ok(!s.of("read").some((c) => c.user.includes("offers Ada a job")))
  s.calls.length = 0
  await turn(now, "Morning")
  assert.ok(!s.calls.some((c) => c.user.includes("She offers Ada a job.")))
})

test("undo puts everything back but the bill", async () => {
  const { w, turn } = await start({ settle: { dead: ["Bea"], place: "The Moon", minutes: 50 } })
  const now = await turn(w, "I trip")
  assert.equal(now.place, "The Moon")
  const was = back(now)
  assert.ok(was.spent > w.spent)
  const plain = ({ revision, updated, spent, ...x }: World) => x
  assert.deepEqual(plain(was), plain({ ...w }))
})

test("a page survives whatever goes wrong after it", async () => {
  let broken = true
  const s = engine(async (_, ask) => {
    const job = jobOf(ask.system)
    if (broken && job === "settle") throw new ModelError("no")
    const text = answer(ask.system, ask.user)
    return { text, data: ask.shape ? parse(text) : undefined, cost: 0, model: "m" }
  })
  const saved: World[] = []
  const w = await s.forge("x", config, hooks())
  const now = await s.perform({ kind: "play", typed: "Morning" }, w, config, { ...hooks(), commit: async (x) => void saved.push(JSON.parse(JSON.stringify(x))) })
  assert.equal(now.turns.length, 2)
  assert.equal(now.turns[1].settled, false)
  assert.equal(saved.length, 1)
  broken = false
  const next = await s.perform({ kind: "play", typed: "Morning" }, now, config, hooks())
  assert.equal(next.turns.length, 3)
  assert.ok(next.turns.every((t) => t.settled))
})

test("an edited page is what happened", async () => {
  const { s, w, turn, bea } = await start({ settle: { dead: ["Bea"] } })
  const now = await turn(w, "Morning")
  assert.equal(by(now, bea.id)!.status, "dead")
  s.twist.settle = { seen: "Bea was fine." }
  const fixed = await s.rewrite(now, "Bea is fine.", config, hooks())
  assert.equal(by(fixed, bea.id)!.status, "alive")
  assert.equal(fixed.turns.at(-1)!.prose, "Bea is fine.")
  assert.equal(fixed.turns.length, now.turns.length)
})

test("nobody vanishes because a list left them out once", async () => {
  const { s, w, turn, bea } = await start({ settle: { here: [] } })
  let now = await turn(w, "Morning")
  assert.ok(now.here.includes(bea.id))
  s.twist.settle = { here: [], left: [{ name: "Bea", where: "The Yard" }] }
  now = await turn(now, "Bye")
  assert.ok(!now.here.includes(bea.id))
  assert.equal(by(now, bea.id)!.where, "The Yard")
})

test("somebody new becomes a whole person while the page is being read", async () => {
  const { w, turn } = await start({ settle: { newcomers: [{ name: "Dov", who: "The postman", already: "", talked: true }], here: ["Bea", "Dov"] } })
  const dov = (await turn(w, "I open the door")).people.at(-1)!
  assert.equal(dov.name, "Dov")
  assert.equal(dov.self, "Drives a van.")
})

test("erasing somebody takes them out of everyone's head too", async () => {
  const { w, cal } = await start()
  w.people[0].now = "I like Cal. I'm hungry."
  const now = erase(w, cal.id)
  assert.equal(now.people.length, 1)
  assert.equal(now.people[0].now, "I'm hungry.")
})

test("a story from the first Weft comes across as people and memories, without the dials", () => {
  const w = bringOver({
    name: "Old",
    world_bible: { era: "Now", tone: "Warm" },
    world: { current_time: "Day 9, 19:08 (Evening)", player_location: "l1", places: { l1: { id: "l1", name: "Kitchen" } }, edges: [{ from: "c1", to: "char_player", trust: 71, notes: "Likes her." }] },
    characters: {
      char_player: { character_id: "char_player", name: "Ada", is_player: true },
      c1: { character_id: "c1", name: "Bea", age: 41, background: "Fixes boats.", location: "l1", speech_pattern: "SHORT SENTENCES", stress: 0.7 },
    },
    memory: { c1: { episodic: [{ content: "Ada lent me a drill.", turn: 3 }] } },
    history: [{ player_action: "Hi", narrator_prose: "She waves.", summary: "Ada said hi.", present: ["c1"] }],
  })
  assert.equal(w.people[0].diary[0].text, "Ada lent me a drill.")
  assert.ok(w.people[0].self.includes("Fixes boats"))
  assert.equal(w.clock, 8 * 1440 + 19 * 60 + 8)
  assert.equal(w.turns[0].prose, "She waves.")
  const all = JSON.stringify([w.people, w.turns.map((t) => t.prose)])
  for (const no of ["SHORT SENTENCES", "71", "0.7"]) assert.ok(!all.includes(no), no)
})

// The watcher says yes to whatever has the word in it, and nothing else.
const wary = (word: string) => (user: string) => (user.split("THE WRITING")[1].split("THE QUESTION")[0].includes(word) && user.includes("Is there a dragon") ? { quote: word, why: "There aren't any.", yes: true } : {})

test("a page that breaks the world is written again before anybody reads it", async () => {
  let n = 0
  const { s, w } = await start({ check: wary("DRAGON"), narrate: () => (n++ < 2 ? "A DRAGON lands. {Bea 1}" : "The kettle boils. {Bea 1}") })
  const seen: string[] = []
  const got = await s.play(w, "Morning", config, { ...hooks(), delta: (x: string) => void seen.push(x) })
  const t = got.turns.at(-1)!
  assert.ok(t.prose.startsWith("The kettle boils."))
  assert.ok(seen.length && !seen.join().includes("DRAGON"), "and nobody saw the ones that were thrown out")
  assert.equal(t.caught!.length, 2)
  assert.ok(s.of("narrate")[1].user.includes("There aren't any."))
})

test("what can't be got rid of is cut out, and the rest of the page stays", async () => {
  const { s, w, turn } = await start({ check: wary("DRAGON"), narrate: "The kettle boils. A DRAGON lands on the step. {Bea 1}" })
  const t = (await turn(w, "Morning")).turns.at(-1)!
  assert.ok(t.prose.includes("The kettle boils.") && t.prose.includes("up early for once") && !t.prose.includes("DRAGON"), t.prose)
  assert.equal(s.of("narrate").length, 4)
  for (const c of s.of("settle")) assert.ok(!c.user.includes("DRAGON"), "so it never becomes something that happened")
})

test("nobody says, does or thinks what they couldn't, and nobody else hears it", async () => {
  let n = 0
  const { s, w, turn } = await start({ check: wary("DRAGON"), mind: () => ({ does: "Bea waits.", says: n++ ? "Lovely morning for it, this." : "I saw a DRAGON.", thinks: "Hm." }) })
  const t = (await turn(w, "Morning")).turns.at(-1)!
  assert.equal(t.acts[0].says, "Lovely morning for it, this.")
  // A page may be begun before it's known, but that one's thrown away.
  assert.ok(!s.of("narrate").at(-1)!.user.includes("DRAGON"))
  assert.ok(!t.prose.includes("DRAGON"))
  for (const c of s.of("settle")) assert.ok(!c.user.includes("DRAGON"))
  s.twist.mind = { does: "Bea waits.", says: "I saw a DRAGON. It's a nice morning for it.", thinks: "That DRAGON." }
  const u = (await turn(w, "Morning")).turns.at(-1)!
  assert.equal(u.acts[0].says.trim(), "It's a nice morning for it.")
  assert.equal(u.acts[0].thinks.trim(), "")
})

test("nothing that happens out of sight gets round the watcher", async () => {
  const { s, w, turn, cal } = await start({ check: wary("DRAGON"), fix: { did: "I fed a DRAGON.", now: "" }, live: { did: "I fed a DRAGON.", to_reader: "Come and see the DRAGON." }, weather: { happens: "A DRAGON flies over." } })
  let now = w
  for (let i = 0; i < 12; i++) now = await turn(now, "Morning")
  assert.ok(s.of("live").length && s.of("weather").length)
  assert.ok(!JSON.stringify([now.coming, now.people]).includes("DRAGON"))
  assert.ok(by(now, cal.id))
})

test("the questions come from the player's rules, and change when those do", async () => {
  const { s, w, turn } = await start()
  assert.deepEqual(w.watch!.asks, ["Is there a dragon in it?"], "and one about anybody's body isn't asked")
  let now = await turn(w, "Morning")
  assert.equal(s.of("rules").length, 0)
  now.truths.push({ text: "There are no ships.", open: true })
  now.watch!.mine.push("Is there a SHIP in it?")
  now = await turn(now, "Morning")
  assert.equal(s.of("rules").length, 1)
  assert.ok(s.of("check").some((c) => c.user.includes("Is there a SHIP in it?")))
  assert.deepEqual(now.watch!.mine, ["Is there a SHIP in it?"])
})

test("the watcher never reads the story, and one that doesn't answer doesn't stop it", async () => {
  const { s, w, turn } = await start({ settle: { seen: "SOMETHING FROM BEFORE" }, narrate: "PAGE ONE {Bea 1}" })
  let now = await turn(w, "I make a lamp")
  s.twist.narrate = "PAGE TWO {Bea 1}"
  s.calls.length = 0
  now = await turn(now, "Morning")
  const pages = s.of("check").filter((c) => c.user.includes("PAGE TWO"))
  assert.ok(pages.length)
  for (const c of pages) assert.ok(!c.user.includes("PAGE ONE") && !c.user.includes("SOMETHING FROM BEFORE") && c.user.includes("I make a lamp"))
  s.twist.check = () => {
    throw new ModelError("no")
  }
  assert.ok((await turn(now, "Morning")).turns.at(-1)!.prose.includes("PAGE TWO"))
})

test("a kid is only told the kids' version", async () => {
  const { s, w, turn, bea } = await start()
  by(w, bea.id)!.age = 12
  w.truths.push({ text: "EVERYBODY FANCIES ADA", open: true })
  w.you.known = "ADA IS GORGEOUS"
  w.you.pull = "DRAWN TO ADA"
  await turn(w, "Morning")
  const c = s.of("mind")[0]
  assert.ok(c.user.includes("FOR KIDS"))
  for (const no of ["EVERYBODY FANCIES ADA", "ADA IS GORGEOUS", "DRAWN TO ADA"]) assert.ok(!c.user.includes(no), no)
})

test("a model that has to think is allowed to", async () => {
  const sent: any[] = []
  const was = globalThis.fetch
  globalThis.fetch = (async (_: string, o: any) => {
    const body = JSON.parse(o.body)
    sent.push(body)
    if (body.reasoning?.enabled === false) return new Response('{"error":{"message":"Reasoning is mandatory for this endpoint and cannot be disabled."}}', { status: 400 })
    return new Response('data: {"choices":[{"delta":{"content":"Yes."},"finish_reason":"stop"}]}\n\n')
  }) as any
  try {
    const a = { model: "stubborn", system: "s", user: "u", max: 100, signal: new AbortController().signal }
    assert.equal((await real(config, a)).text, "Yes.")
    assert.equal((await real(config, a)).text, "Yes.")
  } finally {
    globalThis.fetch = was
  }
  assert.deepEqual(sent.map((b) => b.reasoning.effort ?? "none"), ["none", "low", "low"], "and it's only asked the wrong way once")
  assert.ok(sent[1].max_tokens > 3000)
})

test("a world that wasn't listened to is built again, and rules nobody asked for are left out", async () => {
  let n = 0
  const s = shop({
    forge: () => (n++ ? { common: "SECOND", laws: ["No ships.", "MADE UP"], you: { name: "" } } : { common: "FIRST" }),
    heard: (user: string) => ({ player: "Rabi", pronouns: "he/him", twisted: user.includes("FIRST") ? [{ quote: "FIRST", why: "They said second." }] : [], extra: ["MADE UP"] }),
  })
  const w = await s.forge("Rabi goes to a house", config, hooks())
  assert.equal(w.common, "SECOND")
  assert.ok(s.of("forge")[1].user.includes("They said second."))
  assert.deepEqual(w.truths.map((x) => x.text), ["No ships."])
  assert.equal(w.you.name, "Rabi", "and they've still got their name")
})

test("an answer with nothing in it is asked for again, with more room", async () => {
  const sent: any[] = []
  const was = globalThis.fetch
  globalThis.fetch = (async (_: string, o: any) => {
    sent.push(JSON.parse(o.body))
    return new Response(sent.length < 3 ? 'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n' : 'data: {"choices":[{"delta":{"content":"Yes."},"finish_reason":"stop"}]}\n\n')
  }) as any
  try {
    assert.equal((await real(config, { model: "slow", system: "s", user: "u", max: 100, think: true, signal: new AbortController().signal })).text, "Yes.")
  } finally {
    globalThis.fetch = was
  }
  assert.ok(sent[1].max_tokens > sent[0].max_tokens)
  assert.equal(sent[2].reasoning.enabled, false)
})

test("everybody's words are put down in the language the player writes in", async () => {
  const { s, w, turn } = await start()
  assert.equal(w.language, "English")
  w.tongue = "They all speak Swedish."
  await turn(w, "Morning")
  for (const job of ["mind", "narrate"]) assert.ok(s.of(job)[0].user.includes("put down here in English"), job)
})

test("a page begun on something that turned out wrong is never the page", async () => {
  // Bea's the one it's said to, and Cal answers what she says. Everything after her is begun before she's been checked.
  let n = 0
  const { w, turn, cal } = await start({ check: wary("DRAGON"), mind: () => ({ does: "", says: n++ ? "It's a fine morning, that it is." : "I saw a DRAGON out there.", thinks: "" }) })
  w.here.push(cal.id)
  cal.where = w.place
  const now = await turn(w, "“Morning, Bea.”")
  const t = now.turns.at(-1)!
  assert.ok(!JSON.stringify([t.prose, t.acts, t.seen, now.people]).includes("DRAGON"))
  assert.ok(t.caught!.length)
  assert.equal(now.turns.length, w.turns.length + 1)
})

test("what's on its way is worked out while the page is being read, and again only if something's changed", async () => {
  const wall = "There's a wall all the way round and nothing gets through it."
  const { s, w, turn, cal } = await start({ cross: { happens: "stopped", noticed: "A knock." } })
  w.truths.push({ text: wall, open: true, made: true })
  w.coming = [{ due: 1e9, dueTurn: w.turns.length + 1, who: cal.id, what: "Cal comes by.", inPerson: true }]
  const one = await turn(w, "Morning")
  assert.equal(s.of("cross").length, 1)
  const two = await s.play(one, "Morning", config, hooks())
  assert.equal(s.of("cross").length, 1, "nothing's changed")
  assert.ok(!two.here.includes(cal.id))
  assert.ok(two.turns.at(-1)!.prose && !two.coming.length, "and that was that")
  one.truths.push({ text: "The wall has a door in it.", open: true, made: true })
  const late = await s.play(one, "Morning", config, hooks())
  assert.equal(s.of("cross").length, 1, "the player doesn't wait for it")
  assert.equal(late.coming.length, 1, "so it's a page later")
  await s.after(late, config, hooks())
  assert.equal(s.of("cross").length, 2)
})

test("a machine that's stuck isn't waited for", async () => {
  const before = globalThis.fetch
  let n = 0
  let dropped = 0
  globalThis.fetch = (async (_: string, o: RequestInit) => {
    if (++n === 4) return new Promise((_, no) => o.signal!.addEventListener("abort", () => (dropped++, no(new Error("aborted")))))
    return new Response('data: {"choices":[{"delta":{"content":"hello"}}]}\n\ndata: [DONE]\n')
  }) as typeof fetch
  try {
    const one = () => real(config, { model: "m", system: "stuck", user: "u", max: 10, signal: hooks().signal })
    for (let i = 0; i < 3; i++) await one()
    const at = Date.now()
    assert.equal((await one()).text, "hello")
    assert.ok(Date.now() - at < 4000)
    assert.deepEqual([n, dropped], [5, 1])
    // And stopping stops all of them.
    n = 3
    const quit = new AbortController()
    const waiting = real(config, { model: "m", system: "stuck", user: "u", max: 10, signal: quit.signal })
    setTimeout(() => quit.abort(), 50)
    await assert.rejects(waiting, (e: Error) => e.message === "Stopped.")
    assert.equal(dropped, 2)
  } finally {
    globalThis.fetch = before
  }
})

test("no question the watcher asks counts what the player's done themselves", async () => {
  const { s, w, turn } = await start()
  w.watch!.mine.push("Is there wine in it?")
  await turn(w, "I pour the wine.")
  assert.ok(s.of("check").length)
  for (const c of s.of("check")) assert.ok(c.user.split("THE QUESTION")[1].includes("has done, made or brought"))
})

test("a painter's told what there is to see, and no more", async () => {
  const { s, w, bea } = await start()
  bea.now = "BEA PRIVATE"
  w.you.secret = "ADA SECRET"
  const said = await s.scene(w, bea.id, config, hooks())
  assert.ok(said.includes("fully dressed") && said.includes("A small kitchen."))
  assert.ok(s.of("picture")[0].user.includes("Grey plait"))
  assert.ok(!s.of("picture")[0].user.includes("PRIVATE") && !s.of("picture")[0].user.includes("Bea"))
  // Somebody under eighteen's described from the version of the world that's for them.
  bea.age = 9
  w.premise = "ONLY FOR GROWN-UPS"
  w.watch!.kids = "A town with boats."
  await s.scene(w, bea.id, config, hooks())
  assert.ok(!s.of("picture")[1].user.includes("GROWN-UPS") && s.of("picture")[1].user.includes("A town with boats."))
  assert.ok((await s.scene(w, undefined, config, hooks())).includes("nobody in it"))
  assert.ok(!s.of("picture")[2].user.includes("ADA SECRET"))
})

test("a rule about love or bodies is watched too, but never with a kid there", async () => {
  const { s, w, bea } = await start()
  await s.play(w, "Morning", config, hooks())
  assert.ok(s.of("check").some((c) => c.user.includes("PRIVATE QUESTION")))
  bea.age = 12
  s.calls.length = 0
  await s.play(w, "Morning", config, hooks())
  assert.ok(s.of("check").length && !s.of("check").some((c) => c.user.includes("PRIVATE QUESTION")))
})

test("no rule goes unwatched", async () => {
  const { w } = await start({ forge: { laws: ["Nobody has a hat.", "It never snows.", "The moon is green."] }, rules: { questions: [{ rule: 1, question: "Is there a hat?", nothing_to_ask: false, private: false }, { rule: 3, question: "", nothing_to_ask: true, private: false }] } })
  assert.deepEqual(w.watch!.asks, ["Is there a hat?"])
  assert.equal(w.watch!.grown!.length, 1)
  assert.ok(w.watch!.grown![0].includes("It never snows."))
})

test("somebody being talked to is in on it, unless it's them that's to forget", async () => {
  const { s, w, bea } = await start({ read: { secret: { ...secret, past: true } } })
  assert.deepEqual((await s.play(w, "I make them all forget", config, hooks())).turns.at(-1)!.hidden!.knows, [bea.id])
  s.twist.read = { secret: { ...secret, past: true, knows: ["Bea"], aimed_at: ["Bea"] } }
  assert.deepEqual((await s.play(w, "I make Bea forget", config, hooks())).turns.at(-1)!.hidden!.knows, [])
})

test("a world without rules doesn't get a rulebook made up for it", async () => {
  const { w } = await start({ rules: { questions: Array.from({ length: 14 }, (_, i) => ({ rule: i + 1, question: "Question " + i + "?", nothing_to_ask: false, private: false })) } })
  assert.equal(w.watch!.asks.length, 7)
})

test("walking out on two people leaves both of them there", async () => {
  const { w, turn, cal } = await start({ read: { to: ["Bea", "Cal"], divides: true }, divide: { place: "The Yard", with_them: [], cut_off: ["Bea", "Cal"] } })
  w.here.push(cal.id)
  cal.where = "The Kitchen"
  const now = await turn(w, "Bye, you two. I go out to the yard")
  assert.equal(now.turns.at(-1)!.acts.length, 0)
  assert.equal(now.place, "The Yard")
})

test("somebody left at home is at home, and is themselves when the player comes back", async () => {
  const { s, w, turn, bea } = await start({ read: { to: [], divides: true }, divide: { place: "The Yard", with_them: [], cut_off: ["Bea"] }, settle: { here: [], place: "" } })
  let now = await turn(w, "I go out to the yard")
  assert.equal(by(now, bea.id)!.where, "The Kitchen")
  // A story saved back when she'd have been put down as outside the yard.
  by(now, bea.id)!.where = "Outside The Yard, cut off from Ada"
  s.twist.divide = { place: "The Kitchen", with_them: [], cut_off: ["Cal"], once_there: "Ada says “I'm BACK.”" }
  s.twist.read = { to: [], divides: true, outward: "Ada swears at the GULLS. Ada goes in and says “I'm BACK.”" }
  s.twist.settle = { seen: "Ada swore at the GULLS. She came in.", seen_from_there: "She came in." }
  now = await turn(now, "I swear at the gulls and go back in")
  assert.deepEqual(now.turns.at(-1)!.acts.map((a) => a.who), [bea.id], "and nobody has to do her talking for her")
  const hers = s.of("mind").at(-1)!.user
  assert.ok(hers.includes("BACK") && !hers.includes("GULLS"), "she only heard what was said once she could hear it")
  s.twist.read = {}
  await turn(now, "I sit")
  assert.ok(!s.of("mind").at(-1)!.user.includes("GULLS"), "then or later")
})

test("behind the counter of a place is in it", async () => {
  const { s, w, turn, cal } = await start({ live: { where: "Down the far end of the yard" } })
  by(w, cal.id)!.where = "Somewhere"
  by(w, cal.id)!.lived = -1e4
  assert.equal(by(await turn(w, "I sit"), cal.id)!.where, "The Yard")
})

test("a voice on the phone isn't in the house, and a message isn't said out loud", async () => {
  const { s, w, turn, cal } = await start({ settle: { newcomers: [{ name: "the plumber", who: "A voice.", already: "", talked: true }], here: ["Bea"] } })
  const now = await turn(w, "I ring the plumber")
  assert.equal(now.people.at(-1)!.name, "the plumber")
  assert.notEqual(now.people.at(-1)!.where, now.place)
  const line = { who: "Cal", n: 1, text: "Running late, sorry about that.", sent: true }
  assert.ok(weave("Bea looks up.\n\n{Cal 1}", [{ who: "Bea", n: 1, text: "Hm." }, line]).text.includes("a message from Cal: “Running late"))
  assert.ok(cal && s)
})

test("whoever writes down what somebody says never sees what they were thinking", async () => {
  const { s, w, turn } = await start()
  const now = await turn(w, "Morning")
  const said = s.of("talk")
  assert.equal(said.length, 1)
  assert.ok(said[0].user.includes("Ada says “Morning.”") && !said[0].user.includes("BEA PRIVATE"))
  assert.equal(now.turns.at(-1)!.acts[0].says, "Morning. You're up early for once.")
  s.twist.mind = { says: "" }
  await turn(now, "I sit")
  assert.equal(s.of("talk").length, 1, "and nobody's asked for words when there's nothing to say")
})

test("somebody in the middle of something is still in the middle of it on the next page", async () => {
  const { s, w, turn, bea } = await start()
  const now = await turn(w, "Morning")
  const so = () => s.of("mind").at(-1)!.user.split("\n\nSO\n")[1]
  assert.ok(so().includes("a dance") && !so().includes("scraping"))
  assert.equal(by(now, bea.id)!.busy, "scraping a pan")
  s.twist.mind = { busy: "getting Ada to look at her" }
  const later = await turn(now, "Morning again")
  assert.ok(so().includes("scraping a pan"))
  assert.equal(s.of("hopes").length, 1, "and it's kept")
  assert.ok(!s.of("narrate").at(-1)!.user.includes("a dance"), "which is hers, and the page isn't told")
  assert.equal(by(later, bea.id)!.busy, "scraping a pan", "the player's not something to be busy with")
})

test("a page doesn't say again what the page before it said, and nobody's words are touched", async () => {
  const old = "The porch light holds its yellow on the wet boards outside. She sits."
  const page = "She gets up and stretches for a while. Out through the screen the porch light holds yellow on the wet boards.\n\n“Oh. The porch light holds its yellow on the wet boards outside. Look.” She laughs."
  assert.equal(again(page, [old]), "She gets up and stretches for a while.\n\n“Oh. The porch light holds its yellow on the wet boards outside. Look.” She laughs.")
})

test("what the player writes about somebody is so, and it's the last thing that person hears", async () => {
  const { s, w, turn } = await start({ sayso: { mentions: [{ name: "Bea", only_in_their_head: false, so: "Bea is WATCHING THE SHOW." }, { name: "Bea", only_in_their_head: true, so: "Bea is IN LOVE." }] } })
  const now = await turn(w, "I lean on Bea while she watches the show")
  assert.ok(s.of("mind")[0].user.split("\n\nSO\n")[1].includes("WATCHING THE SHOW"))
  assert.ok(s.of("narrate")[0].user.includes("Bea: Bea is WATCHING THE SHOW."))
  assert.ok(!s.calls.some((c) => c.user.includes("IN LOVE")), "hoping for it doesn't make it so")
  s.twist.sayso = {}
  await turn(now, "I sit there and \"she's ON FIRE\" and don't say anything")
  assert.ok(!s.of("sayso").at(-1)!.user.includes("ON FIRE"), "what's said out loud is only something somebody said")
  assert.ok(s.of("mind").at(-1)!.user.includes("WATCHING THE SHOW"), "and it needn't be said twice")
})

test("a marker with the wrong number on it still lets somebody speak", () => {
  const lines = [{ who: "Bea", n: 1, text: "Goodnight, sleep well." }]
  for (const mark of ["{Bea 2}", "{1}"]) assert.equal(weave("The room's warm.\n\n" + mark + " she says, quietly.", lines).text, "The room's warm.\n\n“Goodnight, sleep well,” she says, quietly.")
  assert.equal(weave("{Ada 1} nods.", lines).used.size, 0)
})

test("a kid is never told what they feel because the player wrote it", async () => {
  const { s, w, turn } = await start({ sayso: { mentions: [{ name: "Bea", only_in_their_head: false, so: "Bea is WRITTEN SO." }] } })
  w.people.find((p) => p.name === "Bea")!.age = 9
  await turn(w, "I sit next to Bea while she does something")
  assert.ok(!s.of("mind")[0].user.includes("WRITTEN SO"))
})

test("whoever writes down what somebody says knows who did what, and what everybody's like", async () => {
  const { s, w, turn, bea } = await start({ mind: { does: "Bea CARRIES ADA upstairs." }, settle: { seen: "Bea PICKED ADA UP." } })
  bea.looks = "Tall. ".repeat(60) + "HAS A WOODEN LEG."
  const now = await turn(w, "Morning")
  const first = s.of("talk")[0].user
  assert.ok(first.includes("CARRIES ADA") && first.includes("WOODEN LEG") && first.includes("Red coat"))
  for (const job of ["read", "sayso", "settle"]) for (const c of s.of(job)) assert.ok(c.user.includes("WOODEN LEG"), job)
  await turn(now, "I lean on her while she looks out of the window")
  assert.ok(s.of("talk").at(-1)!.user.includes("PICKED ADA UP"))
  assert.ok(s.of("sayso").at(-1)!.user.includes("WOODEN LEG"))
})

test("what nobody could make sense of is said again, by somebody who still means the same", async () => {
  const { s, w, turn } = await start({ sense: { taken_as: "NO IDEA", makes_sense: false, is_what_they_meant: false } })
  const now = await turn(w, "Morning")
  assert.equal(s.of("mind").length, 1, "they don't think again")
  assert.equal(s.of("talk").length, 2)
  assert.ok(s.of("talk")[1].user.includes("NO IDEA"))
  assert.equal(s.of("sense").length, 1, "it's asked once")
  assert.ok(now.turns.at(-1)!.prose.includes("up early"), "and nobody's struck dumb over it")
  s.twist.sense = {}
  await turn(now, "What?")
  assert.ok(s.of("mind").at(-1)!.user.includes("What you meant by what you said"), "asked what they meant, they know")
  assert.ok(!s.of("narrate").at(-1)!.user.includes("What you meant"))
})

test("a line that doesn't get its check goes out as it is, and a wish on somebody's card isn't a slip", async () => {
  const { s, w, turn, bea } = await start({ sense: () => { throw new ModelError("no") } })
  bea.self = "HAS A PLAN SHE KEEPS QUIET ABOUT."
  const now = await turn(w, "Morning")
  assert.ok(now.turns.at(-1)!.prose.includes("up early"))
  assert.ok(s.of("check").length && s.of("check").every((c) => c.user.includes("HAS A PLAN")))
})

test("a bad mood isn't a secret, and one that was saved as one stops being", async () => {
  const secret = { kind: "something done, made, known or forgotten", what: "Ada is FURIOUS.", knows: [], aimed_at: [], others: "Ada leaves.", past: false }
  const { s, w, turn } = await start({ read: { thought: "Furious.", secret } })
  const now = await turn(w, "I slam the cupboard, furious")
  assert.equal(now.turns.at(-1)!.hidden, undefined)
  now.turns.at(-1)!.hidden = { what: "Ada is FURIOUS.", knows: [], instead: "" }
  s.twist.read = {}
  const then = await turn(now, "Morning")
  assert.ok(then.turns.every((t) => !t.hidden) && !s.of("check").at(-1)!.user.includes("FURIOUS."))
  s.twist.read = { thought: "the letter", secret: { ...secret, what: "Ada put the letter under the stove." } }
  assert.ok((await turn(then, "I hide the letter")).turns.at(-1)!.hidden, "and a real one still is")
})

test("coming through a door in the same house doesn't put anybody out of it", async () => {
  const { w, turn, bea } = await start({ read: { divides: true }, divide: { place: "The Kitchen", with_them: [], cut_off: ["Bea"], closed: false } })
  const now = await turn(w, "I open the cupboard door")
  assert.ok(now.here.includes(bea.id) && now.turns.at(-1)!.acts.length)
})

test("whoever's at home when the player gets there is played, and not written", async () => {
  const { s, w, turn, bea } = await start()
  w.here = []
  bea.where = w.place
  const lodger = { ...structuredClone(bea), id: "p99", name: "Eli", where: w.place }
  w.people.push(lodger)
  const now = await turn(w, "I come home")
  assert.ok(!now.turns.at(-1)!.acts.some((a) => a.who === "p99") && !now.turns.at(-1)!.changes.includes("Eli is here"), "the neighbour isn't in the kitchen")
  assert.ok(now.turns.at(-1)!.acts.some((a) => a.who === bea.id))
  assert.ok(s.of("divide").length, "and where the player's got to gets asked when there's nobody with them")
})

test("what somebody decided to say gets said, whoever it was to", async () => {
  const { s, w, turn } = await start({ read: { to: [] }, narrate: "She doesn't say a word." })
  const now = await turn(w, "I get my keys")
  assert.equal(s.of("narrate").length, 2, "the page is written again, once")
  assert.ok(now.turns.at(-1)!.prose.includes("up early"))
})

test("the same fridge isn't told twice, and something new is", () => {
  const old = ["The fridge hums in the kitchen and the porch light burns yellow over the wet boards.", "A car goes by outside."]
  const page = "Bea puts her cup down and sits. The porch light burns over the boards. The kitchen ceiling splits and green water pours in. She laughs."
  assert.equal(again(page, old, ["Ada", "Bea"]), "Bea puts her cup down and sits. The kitchen ceiling splits and green water pours in. She laughs.")
  assert.ok(copied("She says, “Oh — no.”", "oh, no") && !copied("She nods.", "instead of down at you"))
})

test("a day at work passes when it's done, and not when it's only talked about", async () => {
  const { s, w, turn } = await start({ read: { minutes: 480 }, later: { skips: true, minutes: 0, until_hour: 16, until_minute: 0 } })
  w.clock = 8 * 60
  assert.equal((await turn(w, "\"I'm going to work and I'll be back at 4\"")).turns.at(-1)!.jump, undefined)
  assert.equal(s.of("later").length, 0)
  const t = (await turn(w, "I go to work and come home at 4. \"I'm back\"")).turns.at(-1)!
  assert.equal(t.clock, 16 * 60)
  assert.ok(!s.of("later")[0].user.includes("I'm back"))
})

test("what the player's upset about stays with whoever did it till the player's over it", async () => {
  const over = "Ada is hurt that Bea laughed at the letter."
  const { s, w, turn } = await start({ sore: { shows: "x", upset: true, with: "Bea", over, made_up: false } })
  let now = await turn(w, "\"That was a horrible thing to say\"")
  assert.equal(now.people[0].rift, over)
  assert.ok(s.of("mind").at(-1)!.user.includes(over) && s.of("talk").at(-1)!.user.includes(over))
  assert.ok(s.of("mind").at(-1)!.user.includes("You haven't yet said"))
  s.twist.sore = { upset: true, with: "Bea", over, owned: "You're up early for once." }
  now = await turn(now, "\"Well?\"")
  assert.ok(!s.of("mind").at(-1)!.user.includes("You haven't yet said"), "and once it's been owned up to she isn't made to do it again")
  s.twist.sore = { upset: true, with: "Bea", over, owned: "Something she never said." }
  now = await turn(now, "\"Well?\"")
  assert.ok(s.of("mind").at(-1)!.user.includes("You haven't yet said"))
  now.here = []
  now = await turn(now, "\"And another thing\"")
  assert.ok(s.of("sore").at(-1)!.user.includes("Bea"), "through a shut door counts")
  s.twist.sore = {}
  now = await turn(now, "I make tea")
  assert.equal(now.people[0].rift, over, "and doesn't go because the subject changed")
  s.twist.sore = { made_up: true }
  now = await turn(now, "\"Come here. It's all right\"")
  assert.equal(now.people[0].rift, undefined)
})

test("somebody saying what they really think is given the whole of it to say", async () => {
  const { s, w, turn } = await start({ mind: { lets_on: "says what they're really thinking", thinks: "THE WHOLE OF IT" } })
  await turn(w, "Morning")
  assert.ok(s.of("talk").at(-1)!.user.includes("THE WHOLE OF IT"))
  s.twist.mind = { thinks: "KEPT QUIET" }
  await turn(w, "Morning")
  assert.ok(!s.of("talk").at(-1)!.user.includes("KEPT QUIET"))
})

test("skipping a day only waits for whoever's going to be seen at the end of it", async () => {
  const { s, w, bea } = await start({ later: { skips: true, minutes: 480, until_hour: -1 } })
  w.people.push({ ...structuredClone(bea), id: "p98", name: "Faraway", self: "FARAWAY SELF", where: "the harbour" })
  const now = await s.play(w, "I go to work and come home", config, hooks())
  assert.equal(s.of("live").length, 1)
  assert.ok(!s.of("live")[0].user.includes("FARAWAY SELF"))
  await s.after(now, config, hooks())
  assert.equal(s.of("live").length, 2, "and somebody further off has theirs while it's being read")
  assert.ok(s.of("narrate")[0].user.includes("WHEN THAT TIME'S GONE BY"))
  assert.ok(s.of("talk")[0].user.includes("ALL OF IT DONE ALREADY"), "and nobody talks as if they were still on the way out")
})

test("somebody who's only gone upstairs hears it when they're shouted at, and decides what to do about it", async () => {
  const { s, w, turn, bea } = await start({ settle: { here: [], left: [{ name: "Bea", where: "upstairs", same_building: true }] } })
  let now = await turn(w, "\"Go away\"")
  assert.ok(!now.here.includes(bea.id))
  s.twist.settle = {}
  now = await turn(now, "\"Bea! I mean it!\"")
  assert.ok(now.turns.at(-1)!.acts.some((a) => a.who === bea.id && a.thinks))
  s.twist.settle = { here: [], left: [{ name: "Bea", where: "the harbour", same_building: false }] }
  now = await turn(now, "\"Fine, go\"")
  s.twist.settle = {}
  now = await turn(now, "\"Bea!\"")
  assert.ok(!now.turns.at(-1)!.acts.length, "and somebody who's really gone doesn't")
})

test("one person talking on is one speech", async () => {
  const { w, turn } = await start({ talk: { says: "That was mean of me. I knew it was." }, narrate: "Bea puts the cup down. {Bea 1} {Bea 2}" })
  assert.ok((await turn(w, "\"Well?\"")).turns.at(-1)!.prose.includes("“That was mean of me. I knew it was.”"))
})
