// One turn.
//
//   typed ─► read ─► each person decides, alone ─► the page ─► what's true now ─► they remember
//                                                    │
//                                                    └─ the player is reading from here on
//
// Each step is handed only what it's entitled to. The people never see the player's thoughts, the
// premise or each other's reasons. The narrator never sees a reason at all.

import { call as realCall, type Ask, type Caller } from "./model"
import { cut, fresh, invented as said, lift, list, mend, names, pieces, same, str, weave, type Line } from "./text"
import type { Act, Coming, Config, Hooks, Person, Turn, Wish, World } from "./types"
import { blank, by, called, copy, isYou, last, mark, newId, person, present, span, trim, when } from "./world"
import * as words from "./words"

const MINDS = 4
const PAGES = 6

type Tell = (label: string, body: string | undefined | false) => void
function letter(write: (tell: Tell) => void): string {
  const parts: string[] = []
  write((label, body) => {
    if (body && body.trim()) parts.push(label + "\n" + body.trim())
  })
  return parts.join("\n\n")
}

export function engine(caller: Caller = realCall) {
  async function ask(w: World, config: Config, hooks: Hooks, a: Omit<Ask, "signal">) {
    const got = await caller(config, { ...a, signal: hooks.signal })
    w.spent += got.cost
    return got
  }

  // ------------------------------------------------------------ what each reader is handed

  const place = (w: World) => {
    const p = w.places.find((x) => x.name === w.place)
    return w.place + (p?.look ? ". " + p.look : "")
  }
  const you = (w: World) => w.you.name || "The stranger"
  const wishes = (w: World, who: string | undefined, kind: Wish["kind"]) =>
    w.wishes.filter((x) => (x.who || undefined) === who && x.kind === kind && x.done === undefined)

  /** Everything one person has to go on. Nothing gets in here that they weren't there for. */
  function pageOf(w: World, p: Person, tell: Tell) {
    tell("WHO YOU ARE", p.name + ", " + p.age + ", " + p.pronouns + ". " + p.looks + "\n" + fresh(p.self))
    tell("HOW YOU TALK", [w.tongue, fresh(p.voice)].filter(Boolean).join("\n"))
    tell("WHAT HAS HAPPENED TO YOU THAT LASTS", p.marks.join("\n"))
    tell("ALWAYS SO ABOUT YOU, AND NOBODY KNOWS IT UNLESS YOU'VE TOLD THEM", wishes(w, p.id, "always").map((x) => x.text).join("\n"))
    tell(
      "SOMETHING THAT'S BEEN GROWING IN YOU LATELY, A LITTLE MORE EACH TIME, AND THAT SHOWS IN SMALL WAYS BEFORE IT SHOWS IN BIG ONES",
      wishes(w, p.id, "slowly").map((x) => x.text).join("\n"),
    )
    tell("WHAT ANYBODY AROUND HERE KNOWS", [w.common, ...w.truths.filter((t) => t.open).map((t) => t.text)].filter(Boolean).join("\n"))
    // Oldest first, and only the very oldest go if a life gets longer than a book.
    let room = 60000
    const kept: string[] = []
    for (let i = p.diary.length - 1; i >= 0 && room > 0; i--) {
      const line = when(p.diary[i].at) + ": " + p.diary[i].text
      room -= line.length
      kept.unshift(line)
    }
    tell("WHAT YOU REMEMBER", kept.join("\n"))
    tell("HOW THINGS ARE WITH YOU", p.now)
  }

  /** The scene as this person has lived it so far, with their own thoughts and nobody else's. */
  function lately(w: World, p: Person, from: number, looking: "back" | "" = "") {
    return w.turns
      .slice(from)
      .filter((t) => t.witnesses.includes(p.id) && t.seen)
      .map((t) => {
        // In the middle of it, only the latest thought. Handed all of them, somebody who once wanted a
        // thing goes on wanting it for the rest of the scene.
        const mine = (looking || t === last(w)) && t.acts.find((a) => a.who === p.id)?.thinks
        return t.seen + (mine ? "\n(What went through your head: " + mine + ")" : "")
      })
      .join("\n\n")
  }

  // ------------------------------------------------------------ reading the move

  interface Move {
    outward: string
    thought: string
    to: Person[]
    declares: string[]
    people: { p: Person; what: string }[]
    minutes: number
    asked: string
    drop: string
    asks: string[]
    impossible: boolean
    kills: Person[]
    raises: Person[]
  }

  async function understand(w: World, typed: string, config: Config, hooks: Hooks): Promise<Move> {
    // The marks are the player's own punctuation, so they're honoured before any model has a say.
    const author = lift(typed, "((", "))")
    const inner = lift(author.rest, "*", "*")
    const rest = inner.rest
    const move: Move = { outward: "", thought: inner.inside.join(" "), to: [], declares: [...author.inside], people: [], minutes: 0, asked: "", drop: "", asks: [], impossible: false, kills: [], raises: [] }
    const here = present(w)
    if (!rest && !author.inside.length) {
      move.outward = you(w) + " doesn't say anything."
      return move
    }
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.read,
      shape: words.readShape,
      heat: 0,
      wait: 15000,
      max: 1200,
      user: letter((tell) => {
        tell("THE STORY'S WORLD", w.common || w.premise)
        tell("THE PLAYER'S CHARACTER", you(w))
        tell("PEOPLE THERE", here.map((p) => p.name + ", " + p.pronouns).join("\n") || "Nobody.")
        tell("OTHER PEOPLE THEY KNOW OF", w.people.filter((p) => !here.includes(p)).map((p) => p.name).join(", "))
        tell("DEAD", w.people.filter((p) => p.status === "dead").map((p) => p.name).join(", "))
        tell("WHERE THEY ARE", w.place + ", " + when(w.clock))
        tell("WHAT WAS JUST HAPPENING", last(w)?.seen || last(w)?.prose)
        tell("WHAT THE PLAYER TYPED BEFORE THIS", last(w)?.typed)
        tell("WHAT THE PLAYER TYPED", rest || "(nothing)")
        tell("AND, AS THE AUTHOR, THEY DECLARED", author.inside.join("\n"))
      }),
    })
    move.outward = rest ? str(data.outward, 5000) || you(w) + " doesn't say anything." : you(w) + " doesn't say anything."
    move.thought = [move.thought, str(data.thought, 2000)].filter(Boolean).join(" ")
    move.to = list(data.to).map((n) => called(w, n)).filter((p): p is Person => !!p && p.status === "alive")
    const those = (x: unknown) => list(x).map((n) => called(w, n)).filter((p): p is Person => !!p)
    move.kills = those(data.kills).filter((p) => p.status !== "dead")
    move.raises = those(data.raises).filter((p) => p.status === "dead")
    if (!author.inside.length) move.declares = list(data.declares)
    for (const x of Array.isArray(data.people) ? data.people.slice(0, 6) : []) {
      const p = called(w, x?.name)
      if (p && str(x.what)) move.people.push({ p, what: str(x.what, 500) })
    }
    move.minutes = Number.isFinite(data.minutes) ? Math.max(0, Math.min(60 * 24 * 400, Math.round(data.minutes))) : 0
    // "Next morning" is a time, not a length, and only one of us can do the sum.
    if (Number.isInteger(data.until_hour) && data.until_hour >= 0 && data.until_hour < 24) {
      const wide = Math.max(w.clock + move.minutes, w.clock + 1)
      let at = Math.floor(wide / 1440) * 1440 + data.until_hour * 60
      if (at + 720 < wide) at += 1440
      else if (at - 720 > wide) at -= 1440
      while (at <= w.clock) at += 1440
      move.minutes = at - w.clock
    }
    move.asked = str(data.to_the_game, 800)
    move.drop = str(data.drop, 200)
    move.asks = list(data.asks, 3)
    move.impossible = data.impossible === true
    return move
  }

  // ------------------------------------------------------------ one person, deciding

  interface Moment {
    outward: string
    around: string[]
    before: { name: string; does: string; says: string }[]
    become: string[]
    job?: Wish
    arriving?: string
    awe?: words.Awe
    many?: boolean
    /** Whether any of this was aimed at them. */
    aside?: boolean
    /** Minutes that go by between what the player did and anybody doing anything about it. */
    jump?: number
  }

  async function decide(w: World, p: Person, m: Moment, config: Config, hooks: Hooks): Promise<Act> {
    const others = present(w).filter((q) => q !== p)
    const near = m.arriving === undefined
    const { data } = await ask(w, config, hooks, {
      model: config.people,
      system: words.mind,
      shape: words.mindShape,
      // Somebody it's all about gets a moment to think. Somebody eating their dinner next to it doesn't need one.
      think: !m.aside || !!m.job || !!m.awe?.now,
      wait: 25000,
      heat: 1,
      max: 1600,
      user: letter((tell) => {
        pageOf(w, p, tell)
        tell("WHERE YOU ARE", near ? place(w) + "\n" + when(w.clock) : p.where + ", and now you're on your way to " + you(w) + ", who's at " + w.place + "\n" + when(w.clock))
        tell("WHO'S HERE", [you(w) + ". " + [w.you.looks, w.you.known].filter(Boolean).join(" "), ...others.map((q) => q.name + ". " + q.looks + (q.marks.length ? " " + q.marks.join(". ") : ""))].join("\n"))
        tell("THIS SCENE SO FAR, AS YOU'VE SEEN IT", near && lately(w, p, Math.max(p.written - 3, w.turns.length - 14, 0)))
        tell("WHAT YOU'VE COME FOR", m.arriving)
        const since = m.jump ? "\nThat was " + span(m.jump) + " ago, and it's done with. It's " + when(w.clock) + " now, and this is you seeing " + you(w) + " again." : ""
        tell("NOW", [near ? m.outward + since : "You get there, and what you walk into is this: " + (last(w)?.seen ?? "") + "\n" + m.outward, ...m.around].join("\n"))
        tell("AND JUST AFTER THAT", m.before.map((b) => b.name + ": " + [b.does, b.says && "“" + b.says + "”"].filter(Boolean).join(" ")).join("\n"))
        tell("WHAT HAS JUST BECOME TRUE OF YOU", m.become.join("\n"))
        tell("YOU'VE MADE UP YOUR MIND ABOUT THIS AND IT'S NOW, IN WHATEVER WAY YOU'D GO ABOUT IT", m.job?.text)
        tell("SO", words.moment(p.name, you(w), !!m.aside && !m.job, m.job ? [] : w.dropped.map((x) => x.text), w.asking, m.awe, m.many))
      }),
    })
    return { who: p.id, does: fresh(str(data.does, 1500)), says: fresh(str(data.says, 4000)), thinks: str(data.thinks, 1500), leaves: data.leaves === true }
  }

  // ------------------------------------------------------------ the page

  function page(w: World, t: Turn, move: Move, extras: string[], arriving: Person[], job: Wish | undefined, note: string, lines: Line[]) {
    const here = present(w)
    const cast = [...here, ...arriving.filter((p) => !here.includes(p))]
    const gone = w.people.filter((p) => p.status === "dead")
    return letter((tell) => {
      tell("THE STORY", w.premise)
      tell("THESE THINGS ARE SO, WHATEVER ELSE ANYTHING SAYS", [...w.truths.map((x) => x.text), ...wishes(w, undefined, "always").map((x) => x.text)].join("\n"))
      tell("THE READER", [w.you.name ? w.you.name + ", who is “you”" : "Nobody's said their name. Wherever this says the stranger, that's them, and they're “you”.", w.you.looks, w.you.known, w.you.secret && "Only they know this: " + w.you.secret].filter(Boolean).join("\n"))
      tell("HOW IT READS", [w.style, w.tongue && "How people talk here: " + w.tongue].filter(Boolean).join("\n"))
      tell("BEFORE THIS", w.chapters.slice(-14).map((c) => c.text).join("\n\n"))
      tell("PEOPLE THERE", cast.map((p) => p.name + ", " + p.age + ", " + p.pronouns + ". " + p.looks + (p.marks.length ? " " + p.marks.join(". ") : "")).join("\n"))
      tell("DEAD", gone.map((p) => p.name).join(", "))
      tell("WHERE AND WHEN", place(w) + "\n" + when(w.clock))
      tell(
        "THE LAST PAGES",
        w.turns.slice(-PAGES).map((x) => (x.typed ? "[The reader typed: " + x.typed + "]\n" : "") + x.prose).join("\n\n"),
      )
      tell("THE READER HAS JUST DONE THIS", move.outward)
      tell("AND THOUGHT THIS, PRIVATELY", move.thought)
      tell("WHAT THAT WAS", move.impossible && words.marvel)
      tell("WHAT'S IN THE AIR", !move.impossible && w.turns.slice(-8).some((x) => x.impossible) && words.after)
      tell("AND THIS HAS BECOME TRUE, SO SHOW IT HAPPENING", [...move.declares].join("\n"))
      tell("KILLED BY IT, AND DEAD BY THE END OF THIS PAGE", move.kills.map((p) => p.name + ". " + p.looks).join("\n"))
      tell("WAS DEAD, AND IS ALIVE AGAIN", move.raises.map((p) => p.name + ". " + p.looks).join("\n"))
      tell(
        "WHAT PEOPLE DO ABOUT IT",
        t.acts
          .map((a) => {
            const p = by(w, a.who)!
            const says = lines.filter((l) => l.who === p.name).map((l) => "{" + l.who + " " + l.n + "}").join(" ")
            const doing = [a.does, says && "Says " + says, a.leaves && p.name + " leaves."].filter(Boolean).join("\n")
            return p.name + (arriving.includes(p) ? " (arriving, or getting in touch)" : "") + "\n" + (doing || "Nothing you'd notice.")
          })
          .join("\n\n"),
      )
      tell("WHAT'S BEHIND EACH OF THOSE, SO YOU KNOW WHAT'S BEING SAID", lines.map((l) => "{" + l.who + " " + l.n + "} " + l.text).join("\n"))
      tell("ALSO, AROUND NOW", extras.join("\n"))
      tell("TIME GOES BY FIRST", t.jump ? span(t.jump) + " pass. Get there quickly and pick up where something is happening." : "")
      tell("THE READER HAS ASKED FOR THIS TO HAPPEN AND IT HAPPENS ON THIS PAGE", job?.text)
      tell("THE READER SAYS THIS ABOUT THE WRITING, SO WRITE ACCORDINGLY AND DON'T MENTION IT", [move.asked, note].filter(Boolean).join("\n"))
      tell("SO", words.turnover(lines[0]?.who))
    })
  }

  // ------------------------------------------------------------ playing a turn

  /** Up to the moment there's a page to read. */
  async function play(prev: World, typed: string, config: Config, hooks: Hooks, note = ""): Promise<World> {
    let w = whole(copy(prev))
    if (last(w) && !last(w)!.settled) w = await after(w, config, hooks)
    const before = mark(w)
    const spent = w.spent
    hooks.phase?.("reading")
    const move = await understand(w, typed.trim(), config, hooks)

    // A long stretch of time is lived through before anybody writes what it was like to get to the end of it.
    if (move.minutes >= 180) {
      hooks.phase?.("time")
      await Promise.all(present(w).map((p) => journal(w, p, config, hooks)))
      w.clock += move.minutes
      const away = w.people.filter((p) => p.status === "alive" && p.self).sort((a, b) => a.livedTurn - b.livedTurn)
      await Promise.all(away.slice(0, MINDS).map((p) => alone(w, p, move.minutes, config, hooks).catch(quiet(hooks))))
    }

    const t: Turn = {
      typed: typed.trim(),
      outward: move.outward,
      thought: move.thought,
      declares: move.declares,
      prose: "",
      seen: "",
      witnesses: [],
      acts: [],
      clock: w.clock,
      place: w.place,
      changes: [],
      settled: false,
      before,
    }
    if (move.minutes >= 180) t.jump = move.minutes
    if (move.asked) t.asked = move.asked
    for (const { p, what } of move.people) p.now = cut(p.now + "\n" + what, 3000)

    // Said once and it holds for the rest of the day, unless the player's the one who goes back to it.
    w.dropped = w.dropped.filter((x) => x.until > w.clock)
    w.asking = [...new Set([...w.asking, ...move.asks])].slice(-3)
    if (move.drop) w.dropped = [...w.dropped, { text: move.drop, until: w.clock + 720 }].slice(-4)

    // Dead is dead from the moment it's done, so nobody's asked what they do about having been killed.
    for (const p of move.kills) {
      p.status = "dead"
      p.where = w.place
      w.here = w.here.filter((id) => id !== p.id)
    }
    if (move.kills.length) t.fell = move.kills.map((p) => p.id)
    for (const p of move.raises) {
      p.status = "alive"
      if (p.where === w.place && !w.here.includes(p.id)) w.here.push(p.id)
    }

    // Somebody the player turns to who's known to be in this place is close enough to have been turned to.
    for (const p of move.to) if (p.status === "alive" && !w.here.includes(p.id) && p.where === w.place) w.here.push(p.id)

    // The one thing the player has asked for next, if there is one. One at a time, so each gets its moment.
    const job = w.wishes.find((x) => x.kind === "next" && x.done === undefined)
    if (job) t.wish = job.id

    const due = w.coming.find((c) => c.due <= w.clock || c.dueTurn <= w.turns.length)
    if (due) w.coming = w.coming.filter((c) => c !== due)
    const extras: string[] = []
    const arriving: { p: Person; why: string }[] = []
    if (due) {
      const p = by(w, due.who)
      if (!p) extras.push(due.what)
      else if (p.status === "alive" && !w.here.includes(p.id)) {
        if (due.inPerson) arriving.push({ p, why: due.what })
        else extras.push(due.what)
      }
    }
    const wanted = job?.who ? by(w, job.who) : undefined
    if (wanted && wanted.status === "alive" && !w.here.includes(wanted.id) && !arriving.some((a) => a.p === wanted))
      arriving.push({ p: wanted, why: "You go to them or get in touch, whichever this takes." })

    hooks.phase?.("people")
    const here = present(w).filter((p) => p.self)
    const spoke = (p: Person) => {
      for (let i = w.turns.length - 1; i >= 0; i--) if (w.turns[i].acts.some((a) => a.who === p.id && a.says)) return i
      return -1
    }
    const order = here
      .map((p) => ({ p, rank: (p === wanted ? 2e6 : 0) + (move.to.includes(p) ? 1e6 - move.to.indexOf(p) : 0) + spoke(p) }))
      .sort((a, b) => b.rank - a.rank)
      .slice(0, MINDS)
      .map((x) => x.p)
    t.impossible = move.impossible
    const ways = [...words.floored, ...(here.length > 2 ? [words.fled] : [])]
    const amazed = (p: Person): words.Awe | undefined => {
      const again = w.turns.slice(-8).some((x) => x !== t && x.impossible && x.witnesses.includes(p.id))
      if (!move.impossible && (!again || t.jump)) return undefined
      return { now: move.impossible, again, how: ways.splice(Math.floor(Math.random() * ways.length), 1)[0] ?? words.floored[0] }
    }
    const moment = (p: Person, before: Moment["before"] = [], why?: string): Moment => ({
      outward: move.outward,
      around: [...move.declares, ...move.kills.map((p) => p.name + " is dead."), ...move.raises.map((p) => p.name + ", who was dead, is alive."), ...extras],
      before,
      become: move.people.filter((x) => x.p === p).map((x) => x.what),
      job: p === wanted ? job : undefined,
      arriving: why,
      jump: t.jump,
      awe: why ? undefined : amazed(p),
      many: here.length > 2,
      aside: !why && p !== order[0] && !move.to.includes(p),
    })
    // Whoever it was said to goes first. The rest see what that person did, and answer at the same time.
    if (order.length) t.acts.push(await decide(w, order[0], moment(order[0]), config, hooks))
    const first = t.acts.map((a) => ({ name: by(w, a.who)!.name, does: a.does, says: a.says }))
    const rest = await Promise.all([
      ...order.slice(1).map((p) => decide(w, p, moment(p, first), config, hooks)),
      ...arriving.map((a) => decide(w, a.p, moment(a.p, first, a.why), config, hooks)),
    ])
    t.acts.push(...rest)

    hooks.phase?.("writing")
    const lines: Line[] = t.acts.flatMap((a) => pieces(a.says).map((text, i) => ({ who: by(w, a.who)!.name, n: i + 1, text })))
    const user = page(w, t, move, extras, arriving.map((a) => a.p), job, note, lines)
    const got = await ask(w, config, hooks, {
      model: config.page,
      system: words.narrate,
      user,
      heat: 0.9,
      max: 2500,
      delta: (text) => hooks.delta?.(weave(fresh(mend(text, lines, move.outward, true)), lines, true).text),
      wait: 90000,
    })
    const woven = weave(fresh(mend(got.text, lines, move.outward)), lines)
    t.prose = woven.text
    // If the page forgot somebody who'd just been spoken to, they still answered. Anybody else it left
    // out was out of earshot.
    for (const a of t.acts) {
      const name = by(w, a.who)!.name
      const mine = lines.filter((l) => l.who === name)
      if (mine.length && !mine.some((l) => woven.used.has(l)) && move.to.some((p) => p.id === a.who)) t.prose += "\n\n" + name + " says, “" + a.says + "”"
      else if (move.to.some((p) => p.id === a.who)) {
        // Or it stopped before they had, and what they finished on is usually the bit that wants an answer.
        const rest = mine.slice(mine.findLastIndex((l) => woven.used.has(l)) + 1)
        if (rest.length && rest.length < mine.length) t.prose += "\n\n“" + rest.map((l) => l.text).join(" ") + "”"
      }
    }
    t.model = got.model
    t.witnesses = [...new Set([...w.here, ...arriving.map((a) => a.p.id)])]
    t.cost = w.spent - spent
    w.turns.push(t)
    trim(w)
    stamp(w)
    await hooks.commit?.(w)
    return w
  }

  // ------------------------------------------------------------ after the page, while it's being read

  async function settle(w: World, config: Config, hooks: Hooks) {
    const t = last(w)!
    const was = present(w)
    const dead = new Set(w.people.filter((p) => p.status === "dead" && !t.fell?.includes(p.id)).map((p) => p.id))
    const arrivals = t.witnesses.map((id) => by(w, id)).filter((p): p is Person => !!p && !was.includes(p))
    const job = w.wishes.find((x) => x.id === t.wish)
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.settle,
      shape: words.settleShape,
      heat: 0,
      max: 2600,
      user: letter((tell) => {
        tell("THE READER", you(w) + (w.you.looks ? ". " + w.you.looks : ""))
        tell("WHERE THEY WERE", w.place)
        tell("PLACES", w.places.map((p) => p.name).join("\n"))
        tell("PEOPLE THERE WITH THEM", was.map((p) => p.name).join("\n") || "Nobody.")
        tell("PEOPLE WHO WERE ON THEIR WAY OR GETTING IN TOUCH", arrivals.map((p) => p.name).join("\n"))
        tell("KNOWN PEOPLE WHO WERE SOMEWHERE ELSE", w.people.filter((p) => p.status === "alive" && !was.includes(p) && !arrivals.includes(p)).map((p) => p.name).join("\n"))
        tell("DEAD", w.people.filter((p) => p.status === "dead").map((p) => p.name).join("\n"))
        tell("THESE THINGS ARE SO", w.truths.map((x) => x.text).join("\n"))
        tell("WHAT THE READER TYPED", t.typed)
        tell("WHICH LOOKED LIKE THIS TO ANYONE THERE", t.outward)
        tell("THE READER DECLARED THIS, SO IT ISN'T WRONG", t.declares.join("\n"))
        tell("THE READER HAD ASKED FOR THIS TO HAPPEN", job?.text)
        tell("WHAT THE READER WANTS TO KNOW", w.asking.join("\n"))
        tell("THE PAGE", t.prose)
      }),
    })
    t.seen = str(data.seen, 6000) || t.outward
    t.changes = (t.fell ?? []).map((id) => by(w, id)).filter((p) => p?.status === "dead").map((p) => p!.name + " is dead")
    const minutes = Number.isFinite(data.minutes) ? Math.max(1, Math.min(60 * 24 * 60, Math.round(data.minutes))) : 3
    // Time the player asked for has already been counted.
    const took = t.jump ? Math.max(1, Math.min(minutes, 60)) : minutes
    w.clock += took

    for (const n of Array.isArray(data.named) ? data.named.slice(0, 4) : []) {
      const p = called(w, n?.was)
      const name = str(n?.name, 80)
      if (p && name && !called(w, name)) {
        t.changes.push(p.name + " is " + name)
        p.name = name
      }
    }
    for (const n of Array.isArray(data.newcomers) ? data.newcomers.slice(0, 5) : []) {
      const name = str(n?.name, 80)
      if (!name || isYou(w, name) || called(w, name)) continue
      const p = person(w, { name, self: "", now: "" }, w.place)
      p.looks = str(n?.who, 500)
      p.written = w.turns.length - 1
      w.people.push(p)
      t.changes.push("Met " + name)
    }
    for (const n of list(data.dead)) {
      const p = called(w, n)
      if (!p || p.status !== "alive") continue
      p.status = "dead"
      t.changes.push(p.name + " is dead")
    }
    for (const n of Array.isArray(data.marked) ? data.marked.slice(0, 6) : []) {
      const p = called(w, n?.name)
      const what = str(n?.what, 200)
      if (p && what && !p.marks.includes(what)) {
        p.marks = [...p.marks, what].slice(-12)
        t.changes.push(p.name + ": " + what)
      }
    }

    const spot = str(data.place, 120)
    const old = w.place
    const known = w.places.find((p) => p.name.toLowerCase() === spot.toLowerCase())
    if (spot && !known) w.places.push({ name: spot, look: str(data.place_look, 400) })
    if (spot) w.place = known?.name ?? spot
    const moved = w.place !== old
    if (moved) {
      t.changes.push(w.place)
      w.asking = []
    }

    const went = new Map<string, string>()
    for (const n of Array.isArray(data.left) ? data.left : []) {
      const p = called(w, n?.name)
      if (p) went.set(p.id, str(n?.where, 120))
    }
    const listed = list(data.here, 30).map((n) => called(w, n)).filter((p): p is Person => !!p && p.status === "alive" && !went.has(p.id))
    // Nobody drops out of a room because a list forgot them. They're gone if the page saw them go.
    const stayed = moved ? [] : was.filter((p) => p.status === "alive" && !went.has(p.id))
    const now = [...new Set([...stayed, ...listed])]
    for (const p of was)
      if (!now.includes(p) && p.status === "alive") {
        p.where = went.get(p.id) || old
        t.changes.push(p.name + " isn't with you")
      }
    for (const p of now) {
      if (!was.includes(p) && !t.changes.includes("Met " + p.name)) t.changes.push(p.name + " is here")
      p.where = w.place
    }
    w.here = now.map((p) => p.id)
    t.witnesses = [...new Set([...was.map((p) => p.id), ...w.here, ...arrivals.filter((p) => went.has(p.id)).map((p) => p.id)])]
    // A question's only good while there's somebody left who heard it.
    const left = list(data.unanswered)
    w.asking = w.asking.filter((x) => left.includes(x))
    if (t.typed.includes("(("))
      for (const text of list(data.lasting, 3))
        if (!w.truths.some((x) => same(x.text, text))) {
          w.truths.push({ text, open: true })
          t.changes.push("From now on: " + text)
        }
    if (job && data.asked_for_happened === true) job.done = w.turns.length - 1
    // Two things worth stopping for, and both can be checked, so nobody's opinion gets on the page.
    const mouth = said(t.prose, t.typed) || str(data.put_in_mouth, 300)
    const risen = list(data.up_and_talking).map((n) => called(w, n)).find((p) => p && dead.has(p.id))
    const wrong = risen
      ? risen.name + " is dead, and is up and talking on this page."
      : mouth && t.prose.includes(mouth) && !same(t.typed, mouth) && !t.declares.some((d) => same(d, mouth))
        ? "This page has you say something you didn't: “" + mouth + "”"
        : ""
    if (wrong) t.wrong = wrong
    else delete t.wrong
    t.settled = true
  }

  /** Somebody writes down what they were just part of. Once per stretch, not once per line. */
  async function journal(w: World, p: Person, config: Config, hooks: Hooks) {
    const upto = w.turns.length
    const scene = lately(w, p, p.written, "back")
    if (!scene || !p.self || p.status !== "alive") {
      p.written = upto
      return
    }
    const at = w.turns.slice(p.written).find((t) => t.witnesses.includes(p.id))?.clock ?? w.clock
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.remember,
      shape: words.rememberShape,
      heat: 0.7,
      max: 1400,
      user: letter((tell) => {
        pageOf(w, p, tell)
        tell("WHAT YOU WERE JUST PART OF, WITH " + you(w).toUpperCase(), scene)
      }),
    })
    const entry = str(data.entry, 2000)
    if (entry) p.diary.push({ at, text: entry })
    p.now = str(data.now, 2400) || p.now
    p.written = upto
    p.lived = w.clock
    p.livedTurn = upto
  }

  /** Some hours of somebody's own life, with nobody watching. */
  async function alone(w: World, p: Person, minutes: number, config: Config, hooks: Hooks) {
    const known = w.people.filter((q) => q !== p && q.status === "alive")
    const { data } = await ask(w, config, hooks, {
      model: config.people,
      system: words.live,
      shape: words.liveShape,
      think: true,
      heat: 1,
      max: 1600,
      user: letter((tell) => {
        pageOf(w, p, tell)
        tell("WHERE YOU WERE", p.where)
        tell("PLACES AROUND HERE", w.places.map((x) => x.name).join("\n"))
        tell("PEOPLE AROUND HERE, SOME OF WHOM YOU KNOW", known.map((q) => q.name + ". " + q.looks).join("\n"))
        tell("THE READER, IF YOU KNOW THEM", you(w) + ". " + [w.you.looks, w.you.known].filter(Boolean).join(" "))
        tell("HOW MUCH TIME", span(minutes) + ", up to now, which is " + when(w.clock))
      }),
    })
    const did = str(data.did, 1500)
    if (did) p.diary.push({ at: w.clock, text: did })
    p.now = str(data.now, 2400) || p.now
    p.lived = w.clock
    p.livedTurn = w.turns.length
    if (!w.here.includes(p.id)) p.where = str(data.where, 120) || p.where
    for (const o of Array.isArray(data.others) ? data.others.slice(0, 4) : []) {
      const q = called(w, o?.name)
      const what = str(o?.what, 700)
      if (q && q !== p && q.status === "alive" && what && !w.here.includes(q.id)) q.diary.push({ at: w.clock, text: what })
    }
    const word = str(data.to_reader, 900)
    if (word && !w.here.includes(p.id) && w.pace !== "quiet" && !w.coming.some((c) => c.who === p.id)) {
      const c: Coming = { who: p.id, what: word, inPerson: data.in_person === true, ...soon(w, data.after_minutes) }
      w.coming.push(c)
    }
  }
  function soon(w: World, minutes: unknown) {
    const m = Number.isFinite(minutes) ? Math.max(1, Math.min(60 * 24 * 7, Math.round(minutes as number))) : 30
    return { due: w.clock + m, dueTurn: w.turns.length + (m <= 15 ? 1 : m <= 90 ? 3 : 7) }
  }

  async function around(w: World, config: Config, hooks: Hooks) {
    w.weathered = w.turns.length
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.weather,
      shape: words.weatherShape,
      heat: 1,
      max: 400,
      user: letter((tell) => {
        tell("THE WORLD", [w.common, ...w.truths.map((x) => x.text)].join("\n"))
        tell("WHERE THEY ARE", place(w) + "\n" + when(w.clock))
        tell("LATELY", w.turns.slice(-6).map((t) => t.seen).join("\n\n"))
      }),
    })
    const what = str(data.happens, 600)
    if (what) w.coming.push({ who: "", what, inPerson: false, ...soon(w, data.after_minutes) })
  }

  async function meet(w: World, p: Person, config: Config, hooks: Hooks) {
    const { data } = await ask(w, config, hooks, {
      model: config.people,
      system: words.sketch,
      shape: words.sketchShape,
      heat: 0.9,
      max: 1600,
      user: letter((tell) => {
        tell("THE WORLD", w.common || w.premise)
        tell("THEM", p.name + ". " + p.looks)
        tell("WHAT THEY'VE BEEN PART OF", w.turns.slice(-4).map((t) => t.seen).join("\n\n"))
        tell("PEOPLE AROUND HERE", w.people.filter((q) => q !== p).map((q) => q.name + ". " + q.looks).join("\n"))
        tell("THE READER", you(w) + ". " + w.you.known)
      }),
    })
    const made = person({ ...w, serial: 0 }, { ...data, name: p.name }, p.where)
    Object.assign(p, { age: made.age, pronouns: made.pronouns, looks: made.looks || p.looks, self: made.self, voice: made.voice, now: made.now })
  }

  async function sum(w: World, config: Config, hooks: Hooks, upto: number) {
    const from = w.chapters.length ? w.chapters[w.chapters.length - 1].upto : 0
    const stretch = w.turns.slice(from, upto).map((t) => t.seen).filter(Boolean).join("\n\n")
    if (!stretch) return
    const { text } = await ask(w, config, hooks, {
      model: config.record,
      system: words.chapter,
      heat: 0.3,
      max: 500,
      user: letter((tell) => {
        tell("WHEN", when(w.turns[from].clock))
        tell("WHAT HAPPENED", stretch)
      }),
    })
    w.chapters.push({ upto, text: when(w.turns[from].clock) + ". " + str(text, 1500) })
  }

  const quiet = (hooks: Hooks) => (e: unknown) => {
    if (hooks.signal.aborted) throw e
  }

  /**
   * Everything that can happen while the page is being read. If any of it fails nothing is lost:
   * an unsettled turn is settled at the start of the next one, and a diary that wasn't written
   * is written the next time round, because each person knows how far they'd got.
   */
  async function after(prev: World, config: Config, hooks: Hooks): Promise<World> {
    const w = whole(copy(prev))
    const t = last(w)
    if (!t) return w
    const spent = w.spent
    if (!t.settled) {
      hooks.phase?.("settling")
      await settle(w, config, hooks)
      stamp(w)
      await hooks.commit?.(w)
    }
    hooks.phase?.("remembering")
    const n = w.turns.length
    const jobs: Promise<unknown>[] = []
    const busy = new Set<string>()
    for (const p of w.people) {
      if (!p.self && p.status === "alive") {
        busy.add(p.id)
        jobs.push(meet(w, p, config, hooks))
        continue
      }
      const waiting = w.turns.slice(p.written).filter((x) => x.witnesses.includes(p.id)).length
      if (p.status === "alive" && waiting && (!w.here.includes(p.id) || waiting >= 8)) {
        busy.add(p.id)
        jobs.push(journal(w, p, config, hooks))
      }
    }
    // Somebody who isn't here gets on with their life, whoever has waited longest.
    const gap = w.pace === "eventful" ? 3 : w.pace === "ordinary" ? 6 : Infinity
    const next = w.people
      .filter((p) => p.status === "alive" && p.self && !w.here.includes(p.id) && !busy.has(p.id))
      .filter((p) => w.clock - p.lived >= 240 || n - p.livedTurn >= gap)
      .sort((a, b) => a.livedTurn - b.livedTurn)[0]
    if (next) jobs.push(alone(w, next, Math.max(30, w.clock - next.lived), config, hooks))
    if (w.pace !== "quiet" && n - w.weathered >= (w.pace === "eventful" ? 5 : 9) && !w.coming.some((c) => !c.who)) jobs.push(around(w, config, hooks))
    // Once the oldest pages are about to drop out of the narrator's reading, they become a paragraph.
    const done = w.chapters.length ? w.chapters[w.chapters.length - 1].upto : 0
    if (n - PAGES - done >= 6) jobs.push(sum(w, config, hooks, n - PAGES))
    await Promise.all(jobs.map((j) => j.catch(quiet(hooks))))
    t.cost = (t.cost ?? 0) + (w.spent - spent)
    stamp(w)
    await hooks.commit?.(w)
    return w
  }

  /** The player edited the page. The page is the record, so the world is read off it again. */
  async function rewrite(prev: World, prose: string, config: Config, hooks: Hooks): Promise<World> {
    const w = copy(prev)
    const t = last(w)!
    if (!t.before) throw Error("This page is too old to change what came of it.")
    const rest = JSON.parse(t.before)
    const next: World = { ...rest, turns: w.turns, spent: w.spent, revision: w.revision }
    t.prose = prose
    t.settled = false
    delete t.fell
    t.witnesses = [...next.here]
    return after(next, config, hooks)
  }

  // ------------------------------------------------------------ beginnings

  async function forge(brief: string, config: Config, hooks: Hooks, id = ""): Promise<World> {
    const w = blank()
    if (id) w.id = id
    const steps = ["places", "people", "opening"]
    const { data, model } = await ask(w, config, hooks, {
      model: config.page,
      system: words.forge,
      shape: words.forgeShape,
      heat: 1,
      max: 9000,
      user: brief,
      wait: 180000,
      delta: (text) => {
        while (steps.length && text.includes('"' + steps[0] + '"')) {
          const step = steps.shift()!
          hooks.phase?.(step)
        }
      },
    })
    w.name = str(data.name, 80) || "Untitled"
    w.premise = str(data.premise, 4000) || brief
    w.common = str(data.common, 2000)
    w.tongue = str(data.tongue, 400)
    w.you = { name: str(data.you?.name, 80), looks: str(data.you?.looks, 900), known: str(data.you?.known, 1500), secret: str(data.you?.secret, 1500) }
    w.style = str(data.style, 600) || w.style
    w.places = (Array.isArray(data.places) ? data.places : []).slice(0, 10).map((p: any) => ({ name: str(p?.name, 120), look: str(p?.look, 500) })).filter((p: any) => p.name)
    w.place = str(data.start, 120) || w.places[0]?.name || "Here"
    if (!w.places.some((p) => p.name === w.place)) w.places.unshift({ name: w.place, look: "" })
    w.clock = (Number.isFinite(data.hour) ? Math.max(0, Math.min(23, Math.round(data.hour))) : 9) * 60
    for (const raw of (Array.isArray(data.people) ? data.people : []).slice(0, 10)) {
      const p = person(w, raw, w.place)
      if (called(w, p.name) || isYou(w, p.name)) continue
      w.people.push(p)
      if (raw.here === true) {
        w.here.push(p.id)
        p.where = w.place
      }
    }
    const opening = str(data.opening, 5000)
    // The first page is what happened, so whoever's on it is there, whatever the list said.
    if (!w.here.length)
      for (const p of w.people)
        if (names(opening, p.name) || names(opening, p.name.split(" ")[0])) {
          w.here.push(p.id)
          p.where = w.place
        }
    w.turns.push({
      typed: "",
      outward: "",
      thought: "",
      declares: [],
      prose: opening,
      seen: opening,
      witnesses: [...w.here],
      acts: [],
      clock: w.clock,
      place: w.place,
      changes: [],
      settled: true,
      model,
      cost: w.spent,
    })
    for (const p of w.people) p.livedTurn = 0
    return w
  }

  async function question(w: World, id: string, q: string, config: Config, hooks: Hooks) {
    const p = by(w, id)!
    const { text } = await ask(w, config, hooks, {
      model: config.people,
      system: words.ask,
      heat: 0.9,
      max: 700,
      user: letter((tell) => {
        pageOf(w, p, tell)
        tell("LATELY", lately(w, p, Math.max(0, p.written - 2)))
        tell("THEY ASK", q)
      }),
    })
    return text
  }

  /** One piece of work, start to finish, the same in a browser tab and in the background on a phone. */
  async function perform(job: Job, w: World | undefined, config: Config, hooks: Hooks): Promise<World> {
    if (job.kind === "forge") {
      const made = await forge(job.brief, config, hooks, job.id)
      await hooks.commit?.(made)
      return made
    }
    if (job.kind === "rewrite") return rewrite(w!, job.prose, config, hooks)
    const read = job.kind === "play" ? await play(w!, job.typed, config, hooks, job.note) : w!
    try {
      return await after(read, config, hooks)
    } catch (e) {
      // The page is written and saved. What it changed gets worked out before the next one.
      if (job.kind === "play") return read
      throw e
    }
  }

  return { play, after, rewrite, forge, question, perform }
}

export type Job =
  | { kind: "play"; typed: string; note?: string }
  | { kind: "after" }
  | { kind: "rewrite"; prose: string }
  | { kind: "forge"; brief: string; id: string }

/** Stories saved before something was added don't have it yet. */
function whole(w: World): World {
  w.dropped ??= []
  w.asking ??= []
  return w
}
function stamp(w: World) {
  w.updated = Date.now()
}
export const wish = (w: World, text: string, kind: Wish["kind"], who?: string): World => {
  const n = copy(w)
  n.wishes.push({ id: newId(n, "w"), text: text.trim(), kind, who })
  return n
}
