// One turn.
//
//   typed ─► read ─► each person decides, alone ─► the page ─► what's true now ─► they remember
//                                                    │
//                                                    └─ the player is reading from here on
//
// Each step is handed only what it's entitled to. The people never see the player's thoughts, the
// premise or each other's reasons. The narrator never sees a reason at all.

import { call as realCall, type Ask, type Caller } from "./model"
import { aloud, cut, echoes, titled, fresh, invented as said, lift, list, mend, names, pieces, same, str, weave, type Line } from "./text"
import type { Act, Catch, Coming, Config, Hooks, Person, Turn, Wish, World } from "./types"
import { blank, by, called, copy, isYou, last, mark, newId, person, present, span, trim, when, without } from "./world"
import * as words from "./words"

const MINDS = 4
const PAGES = 6
const TRIES = 4

/** The end of something long. */
const cutFront = (s: string, max: number) => (s.length > max ? s.slice(-max) : s)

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
  const real = (p: Person) => p.called || p.name
  const both = (p: Person) => p.name + (p.called ? ", whose real name is " + p.called : "")
  const laws = (w: World) => w.truths.map((x) => x.text).join("\n")
  /** What's going round about the player among people who weren't in on it. */
  const news = (w: World) => w.turns.slice(-14).map((t) => t.word).filter(Boolean).join("\n")
  const you = (w: World) => w.you.name || "The stranger"
  const wishes = (w: World, who: string | undefined, kind: Wish["kind"]) =>
    w.wishes.filter((x) => (x.who || undefined) === who && x.kind === kind && x.done === undefined)

  // ------------------------------------------------------------ the watcher
  //
  // It never sees the story. It has the world, what the player's done, and one piece of writing, and it's
  // asked one thing at a time, because asked everything at once it lets a third as much again go by.

  const sign = (w: World) => JSON.stringify([w.premise, w.common, w.you.known, w.truths.map((x) => x.text)])

  /** The questions, made from the player's own rules whenever those change. */
  async function rulebook(w: World, config: Config, hooks: Hooks) {
    const of = sign(w)
    if (w.watch?.of === of) return
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.rules,
      shape: words.rulesShape,
      think: true,
      heat: 0,
      max: 2500,
      user: letter((tell) => {
        tell("THE WORLD", [w.premise, w.common].join("\n"))
        tell("THE RULES", laws(w))
        tell("THE PLAYER", you(w) + ". " + w.you.known)
        tell("QUESTIONS ASKED ALREADY", w.watch?.asks.join("\n"))
      }),
    })
    const asks = (Array.isArray(data.questions) ? data.questions : []).filter((q: any) => q?.private !== true).map((q: any) => str(q?.question, 600)).filter(Boolean).slice(0, 7)
    w.watch = { of, asks, mine: w.watch?.mine ?? [], kids: str(data.for_kids, 1500) }
  }

  const world = (w: World, tell: Tell) => {
    tell("THE WORLD", [w.premise, w.common].join("\n"))
    tell("THESE THINGS ARE SO", [...w.truths.filter((x) => !x.made).map((x) => x.text), ...wishes(w, undefined, "always").map((x) => x.text)].join("\n"))
    tell("THE PLAYER", [you(w), w.you.looks, w.you.known].filter(Boolean).join(". "))
    // Said apart from the rules, or half of what the player builds gets thrown out for not being medieval.
    tell("MADE SO BY THE PLAYER, SO IT BELONGS THERE", w.truths.filter((x) => x.made).map((x) => x.text).join("\n"))
    tell("HOW IT WAS WHEN THE STORY STARTED, WHICH IS ALL FINE", w.turns[0]?.prose)
  }

  /** Whatever in this can't be in the world. */
  async function watch(w: World, writing: string, config: Config, hooks: Hooks, now?: string): Promise<Catch[]> {
    if (!w.watch || !writing.trim()) return []
    const letters = letter((tell) => {
      world(w, tell)
      tell("WHAT THE PLAYER HAS DONE AND SAID, LATEST LAST", cutFront([...w.turns.map((t) => (t.theirs ? t.typed + "\n" + t.prose : t.typed)), now ?? ""].filter(Boolean).join("\n"), 9000))
      tell("THE WRITING", writing)
    })
    const found = await Promise.all(
      [...words.always(you(w)), ...w.watch.asks, ...w.watch.mine].map((q) =>
        ask(w, config, hooks, { model: config.record, system: words.check, shape: words.checkShape, think: true, heat: 0, wait: 20000, max: 900, user: letters + "\n\nTHE QUESTION\n" + q + "\n" + words.besides(you(w)) }).then(
          ({ data }) => (data.yes === true ? { quote: str(data.quote, 400), why: str(data.why, 400) } : undefined),
          (e) => {
            // One question that doesn't come back is no reason to lose the page.
            if (hooks.signal.aborted) throw e
            return undefined
          },
        ),
      ),
    )
    // It has to be able to point to it.
    return found.filter((x): x is Catch => !!x?.quote).filter((x, i, all) => all.findIndex((y) => y.quote === x.quote) === i)
  }

  const wrongs = (found: Catch[]) => found.map((c) => "“" + c.quote + "” " + c.why).join("\n")

  /** Written again until there's nothing in it that can't be there. What's left at the end is the best of them. */
  async function until<T>(w: World, first: T, found: Catch[], again: (last: T, found: Catch[]) => Promise<T>, read: (x: T) => string, tries: number, config: Config, hooks: Hooks, now?: string) {
    let it = first
    let best = { it, found }
    const caught = [...found]
    for (let n = 1; n < tries && found.length; n++) {
      it = await again(it, found)
      found = await watch(w, read(it), config, hooks, now)
      caught.push(...found)
      if (found.length < best.found.length) best = { it, found }
    }
    return { ...best, caught }
  }
  /** A sentence can take one end of a quotation with it. */
  const evenly = (s: string) =>
    s
      .split("\n")
      .map((x) => {
        const open = x.split("“").length - x.split("”").length
        return open > 0 ? x.trimEnd() + "”" : open < 0 ? x.replace("”", "") : x
      })
      .join("\n")
  /** The sentences that couldn't be got right come out. */
  const strike = (s: string, found: Catch[]) => found.reduce((t, c) => without(t, (one) => same(one, c.quote) || one.includes(c.quote) || (one.trim().length > 12 && c.quote.includes(one.trim()))), s)

  /** For everything that's written as a form: people, places, somebody's afternoon. */
  async function right<T extends Record<string, any>>(w: World, it: T, shape: Record<string, unknown>, config: Config, hooks: Hooks, tries = 3) {
    const read = (x: T) => JSON.stringify(x, null, 1)
    return until(w, it, await watch(w, read(it), config, hooks), async (last, found) => {
      const { data } = await ask(w, config, hooks, {
        model: config.page,
        system: words.fix,
        shape,
        think: true,
        heat: 0.5,
        max: 3000,
        user: letter((tell) => {
          world(w, tell)
          tell("THE WRITING", read(last))
          tell("WHAT'S WRONG WITH IT", wrongs(found))
        }),
      })
      return data as T
    }, read, tries, config, hooks)
  }

  /** Everything one person has to go on. Nothing gets in here that they weren't there for. */
  function pageOf(w: World, p: Person, tell: Tell) {
    tell("WHO YOU ARE", real(p) + ", " + p.age + ", " + p.pronouns + ". " + p.looks + "\n" + fresh(p.self))
    tell("HOW YOU TALK", [w.tongue, fresh(p.voice), w.language && words.written(w.language)].filter(Boolean).join("\n"))
    tell("WHAT HAS HAPPENED TO YOU THAT LASTS", p.marks.join("\n"))
    tell("ALWAYS SO ABOUT YOU, AND NOBODY KNOWS IT UNLESS YOU'VE TOLD THEM", wishes(w, p.id, "always").map((x) => x.text).join("\n"))
    tell(
      "SOMETHING THAT'S BEEN GROWING IN YOU LATELY, A LITTLE MORE EACH TIME, AND THAT SHOWS IN SMALL WAYS BEFORE IT SHOWS IN BIG ONES",
      wishes(w, p.id, "slowly").map((x) => x.text).join("\n"),
    )
    // Kids get their own version, made without anything that's only for grown-ups.
    if (p.age < 18) tell("WHAT ANYBODY AROUND HERE KNOWS", w.watch?.kids)
    else tell("WHAT ANYBODY AROUND HERE KNOWS", [w.common, ...w.truths.filter((t) => t.open).map((t) => t.text)].filter(Boolean).join("\n"))
    if (p.age >= 18) tell("SOMETHING YOU FEEL AROUND " + you(w).toUpperCase() + " AND COULDN'T SAY WHY", w.you.pull)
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
    into: string
    apart: Person[]
    /** Whether the place they end up in is shut to everybody who isn't in it. */
    closed: boolean
    kills: Person[]
    /** The words they used for whoever they killed. */
    hit: string[]
    raises: Person[]
  }

  async function understand(w: World, typed: string, config: Config, hooks: Hooks): Promise<Move> {
    // The marks are the player's own punctuation, so they're honoured before any model has a say.
    const author = lift(typed, "((", "))")
    const inner = lift(author.rest, "*", "*")
    const rest = inner.rest
    const move: Move = { outward: "", thought: inner.inside.join(" "), to: [], declares: [...author.inside], people: [], minutes: 0, asked: "", drop: "", asks: [], impossible: false, into: "", apart: [], closed: false, kills: [], hit: [], raises: [] }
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
        tell("THINGS THAT ARE SO", laws(w))
        tell("THE PLAYER'S CHARACTER", [you(w), w.you.pronouns, w.you.looks].filter(Boolean).join(". "))
        tell("PLACES", w.places.map((x) => x.name).join("\n"))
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
    if (data.kills === true) move.kills = await deaths(w, move, typed, config, hooks)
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
    if (data.divides === true && rest) await divide(w, move, config, hooks)
    return move
  }

  /** The few questions a wrong answer would wreck the story over get asked twice, side by side. */
  const twice = async (w: World, config: Config, hooks: Hooks, a: Omit<Ask, "signal">) => (await Promise.all([ask(w, config, hooks, a), ask(w, config, hooks, a)])).map((x) => x.data)

  /**
   * Who died. Shown a list of people, the model picks somebody off it, so "the woman" kills whoever's
   * nearest. It only gets to say how they put it, and who that can be is worked out here.
   */
  async function deaths(w: World, move: Move, typed: string, config: Config, hooks: Hooks): Promise<Person[]> {
    // Their own words, because the tidied-up move sometimes leaves the killing out.
    const did = [lift(lift(typed, "((", "))").rest, "*", "*").rest, ...move.declares].join("\n")
    const how = { model: config.record, system: words.killed, shape: words.killedShape, think: true, heat: 0, wait: 15000, max: 1000, user: letter((tell) => tell("WHAT THE READER JUST DID", did)) }
    type Put = { words: string; how: string }
    const said = (x: any): Put[] => (Array.isArray(x.killed) ? x.killed : []).map((k: any) => ({ words: str(k?.words, 200), how: str(k?.how, 40) })).filter((k: Put) => k.words && !["i", "me", "myself"].includes(k.words.toLowerCase()) && (k.how === "whoever they're talking to" || !isYou(w, k.words)))
    let puts = (await twice(w, config, hooks, how)).map(said).filter((x) => x.length)
    if (!puts.length) puts = (await twice(w, config, hooks, how)).map(said).filter((x) => x.length)
    if (!puts.length) return []

    const here = present(w)
    const alive = w.people.filter((p) => p.status === "alive")
    // Somebody they've been calling by name isn't "the woman" all of a sudden.
    const spoken = [...w.turns.map((t) => t.typed), typed].join("\n").toLowerCase()
    const strangers = alive.filter((p) => {
      const parts = p.name.split(" ")
      const small = (n: string) => n.toLowerCase() === n
      // "Woman in a shawl" has a capital and still isn't a name.
      const proper = parts.length > 1 && parts.slice(1).some(small) ? parts.slice(1).filter((n) => !small(n)) : parts
      return !proper.some((n) => names(spoken, n.toLowerCase()))
    })
    const fits = new Map<Person, boolean>()
    if (puts.some((x) => x.some((k) => k.how === "a description"))) {
      const near = [...strangers.filter((p) => here.includes(p)), ...strangers.filter((p) => !here.includes(p)).reverse()].slice(0, 12)
      const story = w.turns.slice(-3).map((t) => t.outward + "\n" + (t.seen || t.prose)).join("\n\n")
      await Promise.all(
        near.map(async (p) => {
          const both = await twice(w, config, hooks, {
            ...how,
            system: words.death,
            shape: words.deathShape,
            user: letter((tell) => {
              tell("THE PERSON", p.name + ". " + p.looks)
              tell("WHERE THEY ARE", here.includes(p) ? "With the reader." : "Somewhere else. " + p.where)
              tell("WHAT WAS JUST HAPPENING", story)
              tell("WHAT THE READER JUST DID", did)
            }),
          })
          fits.set(p, both.every((x) => x.is_them === true))
        }),
      )
    }
    const meant = (k: Put, p: Person) =>
      k.how === "by name"
        ? called(w, k.words) === p || names(k.words.toLowerCase(), p.name.toLowerCase())
        : k.how === "everybody there"
          ? here.includes(p)
          : k.how === "whoever they're talking to"
            ? here.includes(p) && (move.to.includes(p) || !move.to.length)
            : fits.get(p) === true
    const died = alive.filter((p) => puts.every((x) => x.some((k) => meant(k, p))))
    move.hit = died.length ? died.map((p) => p.name) : puts[0].map((k) => k.words)
    const told = move.outward.toLowerCase()
    const missing = puts[0].filter((k) => (k.how === "by name" || k.how === "a description") && !names(told, k.words.toLowerCase())).map((k) => k.words)
    if (missing.length) move.outward += " " + you(w) + " kills " + missing.join(" and ") + "."
    return died
  }

  /** Who's on the player's side of the door. Asked on its own, because asked among other things it comes back wrong. */
  async function divide(w: World, move: Move, config: Config, hooks: Hooks) {
    const here = present(w).filter((p) => !move.kills.includes(p))
    const both = await twice(w, config, hooks, {
      model: config.record,
      system: words.divide,
      shape: words.divideShape,
      think: true,
      heat: 0,
      wait: 15000,
      max: 1200,
      user: letter((tell) => {
        tell("PLACES", w.places.map((x) => x.name).join("\n"))
        tell("WHERE THE READER WAS", w.place + (w.shut ? ", shut in" : ""))
        tell("PEOPLE THERE", here.map((p) => p.name).join("\n") || "Nobody.")
        tell("THESE THINGS ARE SO", laws(w))
        tell("WHAT WAS JUST HAPPENING", w.turns.slice(-2).map((t) => t.outward + "\n" + (t.seen || t.prose)).join("\n\n"))
        tell("WHAT THE READER JUST DID", move.outward)
      }),
    })
    const says = (x: unknown, p: Person) => list(x, 30).some((n) => called(w, n) === p)
    move.into = str(both[0].place, 120)
    move.closed = both.some((x) => x.closed === true)
    // Only when it's said both ways, both times. Leaving somebody off a list doesn't put them out in the cold.
    move.apart = here.filter((p) => both.every((x) => says(x.cut_off, p) && !says(x.with_them, p)))
    // Everybody gone, with several there and some of them being talked to, is a slip.
    if (here.length > 1 && move.apart.length === here.length) move.apart = here.filter((p) => !move.to.includes(p))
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
    asks: string[]
    /** What's already been said, by them lately or by somebody just now, and doesn't want saying again. */
    said: string[]
    many?: boolean
    /** Whether any of this was aimed at them. */
    aside?: boolean
    /** Minutes that go by between what the player did and anybody doing anything about it. */
    jump?: number
  }

  async function decide(w: World, p: Person, m: Moment, config: Config, hooks: Hooks, found: Catch[] = []): Promise<Act> {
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
        tell("WHAT PEOPLE ARE SAYING ABOUT " + you(w).toUpperCase(), !near && news(w))
        tell("WHERE YOU ARE", near ? place(w) + "\n" + when(w.clock) : p.where + ", and now you're on your way to " + you(w) + ", who's at " + w.place + "\n" + when(w.clock))
        tell("WHO'S HERE", [you(w) + (p.age < 18 ? "" : ". " + [w.you.looks, w.you.known].filter(Boolean).join(" ")), ...others.map((q) => q.name + ". " + q.looks + (q.marks.length ? " " + q.marks.join(". ") : ""))].join("\n"))
        tell("THIS SCENE SO FAR, AS YOU'VE SEEN IT", near && lately(w, p, Math.max(p.written - 3, w.turns.length - 14, 0)))
        tell("WHAT YOU'VE COME FOR", m.arriving)
        const since = m.jump ? "\nThat was " + span(m.jump) + " ago, and it's done with. It's " + when(w.clock) + " now, and this is you seeing " + you(w) + " again." : ""
        tell("NOW", [near ? m.outward + since : "You get there, and what you walk into is this: " + (last(w)?.seen ?? "") + "\n" + m.outward, ...m.around].join("\n"))
        tell("AND JUST AFTER THAT", m.before.map((b) => b.name + ": " + [b.does, b.says && "“" + b.says + "”"].filter(Boolean).join(" ")).join("\n"))
        tell("WHAT HAS JUST BECOME TRUE OF YOU", m.become.join("\n"))
        tell("YOU'VE MADE UP YOUR MIND ABOUT THIS AND IT'S NOW, IN WHATEVER WAY YOU'D GO ABOUT IT", m.job?.text)
        tell("YOU WERE ABOUT TO SAY, DO OR THINK THIS, AND YOU CAN'T HAVE, SO IT'S SOMETHING ELSE", wrongs(found))
        tell("SO", words.moment(real(p), you(w), !!m.aside && !m.job, m.job ? [] : w.dropped.map((x) => x.text), m.asks, m.awe, m.many))
      }),
    })
    const says = fresh(aloud(str(data.says, 4000)))
    // Somebody holding on to a point makes it once. If that was all they had, they've said it.
    const anew = pieces(says).filter((x) => !echoes(x, m.said)).join(" ")
    return { who: p.id, does: fresh(str(data.does, 1500)), says: anew || (m.aside || m.said.some((x) => echoes(says, [x])) ? "" : says), thinks: str(data.thinks, 1500), leaves: data.leaves === true }
  }

  // ------------------------------------------------------------ the page

  function page(w: World, t: Turn, move: Move, extras: string[], arriving: Person[], job: Wish | undefined, note: string, lines: Line[]) {
    const here = present(w)
    const cast = [...here, ...arriving.filter((p) => !here.includes(p))]
    const gone = w.people.filter((p) => p.status === "dead")
    return letter((tell) => {
      tell("THE STORY", w.premise)
      tell("THESE THINGS ARE SO, WHATEVER ELSE ANYTHING SAYS", [...w.truths.map((x) => x.text), ...wishes(w, undefined, "always").map((x) => x.text)].join("\n"))
      tell("THE READER", [w.you.name ? [w.you.name, w.you.pronouns].filter(Boolean).join(", ") + ", who is “you”" : "Nobody's said their name. Wherever this says the stranger, that's them, and they're “you”.", w.you.looks, w.you.known, w.you.secret && "Only they know this: " + w.you.secret].filter(Boolean).join("\n"))
      tell("HOW IT READS", [w.style, w.tongue && "How people talk here: " + w.tongue, w.language && words.written(w.language)].filter(Boolean).join("\n"))
      tell("BEFORE THIS", w.chapters.slice(-14).map((c) => c.text).join("\n\n"))
      tell("PEOPLE THERE", cast.map((p) => p.name + ", " + p.age + ", " + p.pronouns + ". " + p.looks + (p.marks.length ? " " + p.marks.join(". ") : "")).join("\n"))
      tell("DEAD", gone.map((p) => p.name).join(", "))
      tell("WHERE AND WHEN", place(w) + "\n" + when(w.clock))
      tell(
        "THE LAST PAGES",
        // Shut in, it reads only what's happened in here. A crowd on the last page is a crowd on the next.
        (w.shut ? w.turns.slice(-PAGES).filter((x) => x.place === w.place || x === last(w)) : w.turns.slice(-PAGES)).map((x) => (x.typed ? "[The reader typed: " + x.typed + "]\n" : "") + x.prose).join("\n\n"),
      )
      tell("THE READER HAS JUST DONE THIS", move.outward)
      tell("AND THOUGHT THIS, PRIVATELY", move.thought)
      tell("WHAT THAT WAS", move.impossible && !w.shut && words.marvel)
      tell("WHO'S IN THIS WITH THE READER", w.shut && "They're shut in at " + w.place + ". " + (cast.length ? cast.map((p) => p.name).join(" and ") + (cast.length > 1 ? " are" : " is") + " in there, and nobody else is" : "Nobody else is in there") + ". The page stays inside with them, and what goes on outside isn't on it" + (extras.length ? ", apart from what it says under ALSO, AROUND NOW." : "."))
      tell("WHAT'S IN THE AIR", !move.impossible && !w.shut && w.turns.slice(-8).some((x) => x.impossible) && words.after)
      tell("AND THIS HAS BECOME TRUE, SO SHOW IT HAPPENING", [...move.declares].join("\n"))
      tell("KILLED BY IT, AND DEAD BY THE END OF THIS PAGE", move.kills.map((p) => p.name + ". " + p.looks).join("\n"))
      const safe = move.hit.length ? cast.filter((p) => !move.kills.includes(p)).map((p) => p.name) : []
      tell("ALIVE AND UNTOUCHED", safe.length > 0 && safe.join(" and ") + ". Whoever " + you(w) + " just killed (" + move.hit.join(", ") + "), it's nobody named here.")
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
    const [move] = await Promise.all([understand(w, typed.trim(), config, hooks), rulebook(w, config, hooks)])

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
    if (move.into) t.into = true
    if (move.apart.length) t.shut = move.apart.map((p) => p.id)
    for (const { p, what } of move.people) p.now = cut(p.now + "\n" + what, 3000)

    // Said once and it holds for the rest of the day, unless the player's the one who goes back to it.
    w.dropped = w.dropped.filter((x) => x.until > w.clock)
    // Asked again if nobody answers, and let go of after that.
    w.asking = [...w.asking.filter((x) => w.turns.length - x.turn < 2 && !move.asks.includes(x.text)), ...move.asks.map((text) => ({ text, turn: w.turns.length }))].slice(-3)
    if (move.drop) w.dropped = [...w.dropped, { text: move.drop, until: w.clock + 720 }].slice(-4)

    // Dead is dead from the moment it's done, so nobody's asked what they do about having been killed.
    for (const p of move.kills) {
      p.status = "dead"
      p.where = w.place
      w.here = w.here.filter((id) => id !== p.id)
    }
    if (move.hit.length) t.spared = present(w).filter((p) => !move.kills.includes(p)).map((p) => p.id)
    if (move.kills.length) t.fell = move.kills.map((p) => p.id)
    for (const p of move.raises) {
      p.status = "alive"
      if (p.where === w.place && !w.here.includes(p.id)) w.here.push(p.id)
    }

    // Whoever's been shut out or left behind is out before anybody decides anything, so they can't walk
    // in, overhear or answer. They keep what they saw up to then.
    for (const p of move.apart) {
      if (p.status !== "alive") continue
      w.here = w.here.filter((id) => id !== p.id)
      p.where = "Outside " + (move.into || w.place) + ", cut off from " + you(w)
      p.diary.push({ at: w.clock, text: "The last I saw or heard of " + you(w) + " before we were cut off: " + move.outward })
      t.changes.push(p.name + " isn't with you")
    }
    if (move.into) {
      const known = w.places.find((x) => x.name.toLowerCase() === move.into.toLowerCase())
      if (!known) w.places.push({ name: move.into, look: "" })
      if (w.place !== (known?.name ?? move.into)) t.changes.push(known?.name ?? move.into)
      const old = w.place
      w.place = known?.name ?? move.into
      // What's locked stays locked till they're out of it.
      w.shut = move.closed || (w.place === old && w.shut)
      for (const p of present(w)) p.where = w.place
      t.place = w.place
    }

    // Somebody the player turns to who's known to be in this place is close enough to have been turned to.
    for (const p of move.to) if (p.status === "alive" && !w.here.includes(p.id) && p.where === w.place) w.here.push(p.id)

    // The one thing the player has asked for next, if there is one. One at a time, so each gets its moment.
    const job = w.wishes.find((x) => x.kind === "next" && x.done === undefined)
    if (job) t.wish = job.id

    // If nobody's worked out yet whether it can get here, it gets here a page later. The player doesn't wait for it.
    const soonest = dueNow(w)
    const due = soonest && barred(w, soonest) && soonest.met?.of !== way(w, soonest) ? undefined : soonest
    if (due) w.coming = w.coming.filter((c) => c !== due)
    const extras: string[] = []
    const arriving: { p: Person; why: string }[] = []
    const p0 = due && by(w, due.who)
    // Whatever the player has put in the way is in the way of this too.
    const met = due && barred(w, due) ? due.met?.stopped : undefined
    if (met) {
      // Shut in, there's nothing of it to notice.
      if (met.noticed && !w.shut) extras.push(met.noticed)
      if (met.dies && p0) {
        p0.status = "dead"
        t.fell = [...(t.fell ?? []), p0.id]
      }
    } else if (due) {
      const p = p0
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
      const lately = w.turns.slice(-12)
      const marvels = lately.filter((x) => x.impossible)
      const again = marvels.some((x) => x.witnesses.includes(p.id))
      if (!move.impossible && (!marvels.length || t.jump)) return undefined
      const deaths = lately.filter((x) => x.fell?.length || x.spared)
      const killed = deaths.length > 0 || move.hit.length > 0
      const heard = !again && !(killed && deaths.some((x) => x.witnesses.includes(p.id)))
      return { now: move.impossible && w.here.includes(p.id), again, heard, killed, how: ways.splice(Math.floor(Math.random() * ways.length), 1)[0] ?? words.floored[0] }
    }
    const moment = (p: Person, before: Moment["before"] = [], why?: string): Moment => ({
      outward: move.outward,
      around: [...move.declares, ...move.kills.map((p) => p.name + " is dead."), ...move.raises.map((p) => p.name + ", who was dead, is alive."), ...extras],
      before,
      become: [
        // Otherwise anybody a bit like "the woman" takes it she's the one, and dies of it.
        ...(move.hit.length && !why ? ["Nothing's happened to you. You're alive, you're not hurt, and you're not who " + you(w) + " just killed. That was " + move.hit.join(", ") + ", and it's over."] : []),
        ...move.people.filter((x) => x.p === p).map((x) => x.what),
      ],
      job: p === wanted ? job : undefined,
      arriving: why,
      jump: t.jump,
      awe: amazed(p),
      // One person answers a question. Handed to everybody, everybody answers it.
      asks: p === order[0] ? w.asking.map((x) => x.text) : [],
      said: [...w.turns.slice(-8).flatMap((x) => x.acts.filter((a) => a.who === p.id)).flatMap((a) => pieces(a.says)), ...before.flatMap((b) => pieces(b.says))],
      many: here.length > 2,
      aside: !why && p !== order[0] && !move.to.includes(p),
    })
    const shown = [typed, ...move.declares].join("\n")
    const caught: Catch[] = []
    const said3 = (a: Act) => [a.does, a.says && "“" + a.says + "”", a.thinks].filter(Boolean).join("\n")
    const check = (a: Act, on = hooks) => watch(w, by(w, a.who)!.name + ", " + by(w, a.who)!.age + "\n" + said3(a), config, on, shown)
    /** They have another go at it, as themselves, until it's something they could have said. */
    const sure = async (a: Act, found: Catch[], m: Moment) => {
      const p = by(w, a.who)!
      const got = await until(w, a, found, (_, f) => decide(w, p, m, config, hooks, f), said3, 3, config, hooks, shown)
      caught.push(...got.caught)
      if (!got.found.length) return got.it
      const cleared = { ...got.it, does: strike(got.it.does, got.found), says: strike(got.it.says, got.found), thinks: strike(got.it.thinks, got.found) }
      return said3(cleared) === said3(got.it) ? { ...cleared, does: "", says: "", thinks: "" } : cleared
    }
    // Whoever it was said to goes first. The rest see what that person did, and answer at the same time.
    const others = (first: Act | undefined) => {
      const so = first ? [{ name: by(w, first.who)!.name, does: first.does, says: first.says }] : []
      return [...order.slice(1).map((p) => ({ p, m: moment(p, so) })), ...arriving.map((a) => ({ p: a.p, m: moment(a.p, so, a.why) }))]
    }
    const draft = async (acts: Act[], on: Hooks, last?: string, found: Catch[] = []) => {
      const lines: Line[] = acts.flatMap((a) => pieces(a.says).map((text, i) => ({ who: by(w, a.who)!.name, n: i + 1, text })))
      const got = await ask(w, config, on, {
        model: config.page,
        system: words.narrate,
        user:
          page(w, { ...t, acts }, move, extras, arriving.map((a) => a.p), job, note, lines) +
          (last ? "\n\n" + letter((tell) => {
            tell("YOU'VE WRITTEN THIS PAGE ONCE", last)
            tell("BUT THIS CAN'T BE IN THIS WORLD, SO WRITE THE PAGE AGAIN WITH IT AND WHATEVER CAME OF IT GONE, AND THE REST MUCH AS IT WAS", wrongs(found))
          }) : ""),
        heat: 0.9,
        max: 2500,
        wait: 90000,
      })
      return { raw: got.text, model: got.model, lines, ...weave(fresh(mend(got.text, lines, move.outward)), lines) }
    }

    // Nobody waits for the watcher unless it finds something. Everything that comes next is begun as if
    // it hadn't, and thrown away and begun again from there if it had.
    const ahead = <T>(go: (on: Hooks) => Promise<T>) => {
      const c = new AbortController()
      const stop = () => c.abort()
      if (hooks.signal.aborted) c.abort()
      hooks.signal.addEventListener("abort", stop, { once: true })
      const got = go({ ...hooks, signal: c.signal }).finally(() => hooks.signal.removeEventListener("abort", stop))
      got.catch(() => {})
      return { got, stop }
    }
    const paged = (acts: Act[]) =>
      ahead(async (on) => {
        const first = await draft(acts, on)
        return { first, found: await watch(w, first.text, config, on, shown) }
      })
    const joined = (lead: Act | undefined) =>
      ahead(async (on) => {
        const them = others(lead)
        const rest = await Promise.all(them.map((x) => decide(w, x.p, x.m, config, on)))
        const checks = Promise.all(rest.map((a) => check(a, on)))
        checks.catch(() => {})
        return { them, rest, checks, next: paged([...(lead ? [lead] : []), ...rest]) }
      })

    const m0 = order.length ? moment(order[0]) : undefined
    let lead = m0 && (await decide(w, order[0], m0, config, hooks))
    let going = joined(lead)
    const found0 = lead ? await check(lead) : []
    if (lead && found0.length) {
      going.stop()
      going.got.then((x) => x.next.stop(), () => {})
      lead = await sure(lead, found0, m0!)
      going = joined(lead)
    }
    const { them, rest, checks, next } = await going.got
    hooks.phase?.("writing")
    t.acts = [...(lead ? [lead] : []), ...rest]
    let written = next
    const slips = await checks
    if (slips.some((x) => x.length)) {
      next.stop()
      const fixed = await Promise.all(rest.map((a, i) => (slips[i].length ? sure(a, slips[i], them[i].m) : a)))
      t.acts = [...(lead ? [lead] : []), ...fixed]
      written = paged(t.acts)
    }
    hooks.phase?.("checking")
    const { first, found } = await written.got
    const done = await until(w, first, found, (x, f) => draft(t.acts, hooks, x.raw, f), (x) => x.text, TRIES, config, hooks, shown)
    const lines = done.it.lines
    caught.push(...done.caught)
    const woven = done.it
    t.prose = done.found.length ? evenly(strike(woven.text, done.found)).trim() || woven.text : woven.text
    const stuck = done.found.find((c) => t.prose.includes(c.quote))
    if (stuck) t.slip = "The watcher couldn't get this off the page: “" + stuck.quote + "” " + stuck.why
    if (caught.length) t.caught = caught
    // If the page forgot somebody who'd just been spoken to, they still answered. Anybody else it left
    // out was out of earshot.
    for (const a of t.acts) {
      const name = by(w, a.who)!.name
      const mine = lines.filter((l) => l.who === name)
      if (mine.length && !mine.some((l) => woven.used.has(l)) && move.to.some((p) => p.id === a.who)) t.prose += "\n\n" + titled(name) + " says, “" + a.says + "”"
      else if (move.to.some((p) => p.id === a.who)) {
        // Or it stopped before they had, and what they finished on is usually the bit that wants an answer.
        const rest = mine.slice(mine.findLastIndex((l) => woven.used.has(l)) + 1)
        if (rest.length && rest.length < mine.length) t.prose += "\n\n" + titled(name) + " says, “" + rest.map((l) => l.text).join(" ") + "”"
      }
    }
    t.model = woven.model
    hooks.delta?.(t.prose)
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
    const went0 = t.into === true
    const shut = t.shut ?? []
    const dead = new Set(w.people.filter((p) => p.status === "dead" && !t.fell?.includes(p.id)).map((p) => p.id))
    const arrivals = t.witnesses.map((id) => by(w, id)).filter((p): p is Person => !!p && !was.includes(p))
    const job = w.wishes.find((x) => x.id === t.wish)
    // What they made gets a question to itself. Buried in the bookkeeping, half of it went missing.
    const keeping = t.typed.trim()
      ? twice(w, config, hooks, {
          model: config.record,
          system: words.keep,
          shape: words.keepShape,
          think: true,
          heat: 0,
          max: 1500,
          user: letter((tell) => {
            tell("THE PLAYER", you(w))
            tell("WHERE THEY ARE", w.place)
            tell("ALREADY SO", w.truths.map((x) => x.text).join("\n"))
            tell("WHAT THEY TYPED", t.typed)
          }),
        }).catch((e) => {
          if (hooks.signal.aborted) throw e
          return []
        })
      : Promise.resolve([])
    keeping.catch(() => {})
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
        tell("PEOPLE THERE WITH THEM", was.map(both).join("\n") || "Nobody.")
        tell("PEOPLE WHO WERE ON THEIR WAY OR GETTING IN TOUCH", arrivals.map((p) => p.name).join("\n"))
        tell("KNOWN PEOPLE WHO WERE SOMEWHERE ELSE", w.people.filter((p) => p.status === "alive" && !was.includes(p) && !arrivals.includes(p)).map(both).join("\n"))
        tell("DEAD", w.people.filter((p) => p.status === "dead").map((p) => p.name).join("\n"))
        tell("THESE THINGS ARE SO", laws(w))
        tell("WHAT THE READER TYPED", t.typed)
        tell("WHICH LOOKED LIKE THIS TO ANYONE THERE", t.outward)
        tell("THE READER DECLARED THIS, SO IT ISN'T WRONG", t.declares.join("\n"))
        tell("THE READER HAD ASKED FOR THIS TO HAPPEN", job?.text)
        tell("WHAT THE READER WANTS TO KNOW", w.asking.map((x) => x.text).join("\n"))
        tell("THE PAGE", t.prose)
      }),
    })
    t.seen = str(data.seen, 6000) || t.outward
    const already = t.settled ? [] : t.changes
    t.changes = (t.fell ?? []).map((id) => by(w, id)).filter((p) => p?.status === "dead").map((p) => p!.name + " is dead")
    t.changes.push(...already.filter((x) => !t.changes.includes(x)))
    const minutes = Number.isFinite(data.minutes) ? Math.max(1, Math.min(60 * 24 * 60, Math.round(data.minutes))) : 3
    // Time the player asked for has already been counted.
    const took = t.jump ? Math.max(1, Math.min(minutes, 60)) : minutes
    w.clock += took

    for (const n of Array.isArray(data.named) ? data.named.slice(0, 4) : []) {
      const p = called(w, n?.was)
      const name = str(n?.name, 80)
      const other = called(w, name)
      if (p && name && (!other || other === p) && p.name !== name) {
        t.changes.push(p.name + " is " + name)
        p.name = name
        delete p.called
      }
    }
    for (const n of Array.isArray(data.newcomers) ? data.newcomers.slice(0, 5) : []) {
      const name = str(n?.name, 80)
      // Nobody new turns up inside a locked house.
      if (!name || isYou(w, name) || (w.shut && !arrivals.length && !t.impossible && !t.declares.length)) continue
      const known = called(w, name)
      if (known) {
        // Somebody we'd met without catching their name.
        if (known.called?.toLowerCase() === name.toLowerCase()) {
          t.changes.push(known.name + " is " + known.called)
          known.name = known.called
          delete known.called
        }
        continue
      }
      const p = person(w, { name, self: "", now: "" }, w.place)
      p.looks = str(n?.who, 500)
      p.written = w.turns.length - 1
      w.people.push(p)
      t.changes.push("Met " + name)
    }
    let slipped: Person | undefined
    for (const n of list(data.dead)) {
      const p = called(w, n)
      if (!p || p.status !== "alive") continue
      // The page got carried away. They were never the one being killed.
      if (t.spared?.includes(p.id)) {
        slipped = p
        continue
      }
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

    const old = w.place
    // Where the player said they were going is where they are, and the page has no say in it.
    const spot = went0 ? "" : str(data.place, 120)
    const here0 = w.places.find((x) => x.name === w.place)
    if (went0 && here0 && !here0.look) here0.look = str(data.place_look, 400)
    const known = w.places.find((p) => p.name.toLowerCase() === spot.toLowerCase())
    if (spot && !known) w.places.push({ name: spot, look: str(data.place_look, 400) })
    if (spot) w.place = known?.name ?? spot
    const moved = w.place !== old
    if (moved) w.shut = false
    if (moved) {
      t.changes.push(w.place)
      w.asking = []
    }

    const went = new Map<string, string>()
    for (const n of Array.isArray(data.left) ? data.left : []) {
      const p = called(w, n?.name)
      if (p) went.set(p.id, str(n?.where, 120))
    }
    const listed = list(data.here, 30).map((n) => called(w, n)).filter((p): p is Person => !!p && p.status === "alive" && !went.has(p.id) && !shut.includes(p.id))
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
    w.asking = w.asking.filter((x) => left.includes(x.text))
    t.word = str(data.word, 500)
    // What the player makes stays made, whether they did it with their hands or in brackets.
    const kept = await keeping
    // A miss is the usual mistake, so the fuller answer wins. Taking something away needs both.
    const lasting = kept.map((x) => list(x.lasting, 8)).sort((a, b) => b.length - a.length)[0] ?? []
    // It's meant to copy the whole sentence and sometimes copies half.
    const about = (x: any) => list(x.over, 6).map((o) => w.truths.filter((f) => f.made && (f.text.includes(o) || o.includes(f.text)))).flatMap((f) => (f.length === 1 ? f : []))
    const gone = kept.length ? about(kept[0]).filter((f) => kept.every((k) => about(k).includes(f))) : []
    for (const f of new Set(gone)) {
      w.truths = w.truths.filter((x) => x !== f)
      t.changes.push("No longer so: " + f.text)
    }
    for (const text of lasting)
      if (!w.truths.some((x) => same(x.text, text))) {
        w.truths.push({ text, open: t.typed.includes("(("), made: true })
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
        : slipped
          ? slipped.name + " is alive, and this page has them die."
          : ""
    if (wrong || t.slip) t.wrong = wrong || t.slip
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
    const got = await right(w, { entry: str(data.entry, 2000), now: str(data.now, 2400) }, words.rememberShape, config, hooks, 2)
    const entry = strike(str(got.it.entry, 2000), got.found)
    if (entry) p.diary.push({ at, text: entry })
    p.now = strike(str(got.it.now, 2400), got.found) || p.now
    p.written = upto
    p.lived = w.clock
    p.livedTurn = upto
  }

  /** Some hours of somebody's own life, with nobody watching. */
  async function alone(w: World, p: Person, minutes: number, config: Config, hooks: Hooks) {
    const known = w.people.filter((q) => q !== p && q.status === "alive")
    const got = await ask(w, config, hooks, {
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
        tell("PEOPLE AROUND HERE, SOME OF WHOM YOU KNOW", known.map((q) => both(q) + ". " + q.looks).join("\n"))
        tell("THE READER, IF YOU KNOW THEM", you(w) + (p.age < 18 ? "" : ". " + [w.you.looks, w.you.known].filter(Boolean).join(" ")))
        tell("WHERE THE READER IS, AND YOU'RE NOT", w.place + (present(w).length ? ", with " + present(w).map((q) => q.name).join(" and ") : ""))
        tell("WHAT PEOPLE ARE SAYING ABOUT THE READER", news(w))
        tell("DEAD", w.people.filter((q) => q.status === "dead").map(both).join("\n"))
        tell("HOW MUCH TIME", span(minutes) + ", up to now, which is " + when(w.clock))
      }),
    })
    p.lived = w.clock
    p.livedTurn = w.turns.length
    const { it: data, found } = await right(w, got.data, words.liveShape, config, hooks)
    // An afternoon that can't have happened didn't.
    if (found.length) return
    const did = str(data.did, 1500)
    if (did) p.diary.push({ at: w.clock, text: did })
    p.now = str(data.now, 2400) || p.now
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
    if (what && !(await watch(w, what, config, hooks)).length) w.coming.push({ who: "", what, inPerson: false, ...soon(w, data.after_minutes) })
  }

  /** A person, once there's nothing about them that couldn't be. */
  async function card(w: World, raw: any, config: Config, hooks: Hooks): Promise<any> {
    const { it, found } = await right(w, raw, words.sketchShape, config, hooks)
    if (!found.length) return { ...raw, ...it }
    const text = (k: string) => strike(str((it as any)[k], 4000), found)
    return { ...raw, ...it, looks: text("looks"), self: text("self"), voice: text("voice"), now: text("now") }
  }

  async function meet(w: World, p: Person, config: Config, hooks: Hooks) {
    const got = await ask(w, config, hooks, {
      model: config.people,
      system: words.sketch,
      shape: words.sketchShape,
      heat: 0.9,
      max: 1600,
      user: letter((tell) => {
        tell("THE WORLD", w.common || w.premise)
        tell("THESE THINGS ARE SO", laws(w))
        tell("THEM", p.name + ". " + p.looks)
        tell("WHAT THEY'VE BEEN PART OF", w.turns.slice(-4).map((t) => t.seen).join("\n\n"))
        tell("PEOPLE AROUND HERE", w.people.filter((q) => q !== p).map((q) => both(q) + ". " + q.looks).join("\n"))
        tell("THE READER", you(w) + ". " + w.you.known)
      }),
    })
    const data = await card(w, got.data, config, hooks)
    const made = person({ ...w, serial: 0 }, { ...data, name: p.name }, p.where)
    // Known by a description so far, so the name waits until somebody says it.
    const name = str(data.name, 80)
    if (name && name.toLowerCase() !== p.name.toLowerCase() && !called(w, name) && !isYou(w, name)) p.called = name
    Object.assign(p, { age: made.age, pronouns: made.pronouns, looks: made.looks || p.looks, self: made.self, voice: made.voice, now: made.now })
  }

  /** Whatever's turning up next. */
  const dueNow = (w: World) => w.coming.find((c) => c.due <= w.clock || c.dueTurn <= w.turns.length)
  /** Whether there's anything in its way to ask about. */
  const barred = (w: World, c: Coming) => {
    const p = by(w, c.who)
    return w.truths.some((x) => x.made) && !(p && (p.status !== "alive" || w.here.includes(p.id)))
  }
  /** Everything that decides whether it gets here. */
  const way = (w: World, c: Coming) => JSON.stringify([w.place, laws(w), by(w, c.who)?.where, c.what])
  /** Worked out while the last page is being read, and only again if something's changed since. */
  async function crossing(w: World, c: Coming, config: Config, hooks: Hooks) {
    const of = way(w, c)
    if (c.met?.of !== of) c.met = { of, stopped: await cross(w, c, by(w, c.who), config, hooks) }
  }

  /** Whether something on its way can get to the player past everything they've put up. Undefined if it can. */
  async function cross(w: World, c: Coming, p: Person | undefined, config: Config, hooks: Hooks): Promise<{ dies: boolean; noticed: string } | undefined> {
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.cross,
      shape: words.crossShape,
      think: true,
      heat: 0,
      wait: 15000,
      max: 3000,
      user: letter((tell) => {
        tell("WHERE THE READER IS", place(w))
        tell("WHAT'S SO", laws(w))
        tell("WHAT'S ON ITS WAY", (p ? p.name + ", " + (c.inPerson ? "in person, starting from " : "getting in touch from ") + p.where + ".\n" : "") + c.what)
      }),
    })
    if (data.happens !== "stopped" && data.happens !== "dies") return undefined
    return { dies: data.happens === "dies" && c.inPerson, noticed: str(data.noticed, 500) }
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
    jobs.push(rulebook(w, config, hooks))
    const due = dueNow(w)
    if (due && barred(w, due)) jobs.push(crossing(w, due, config, hooks))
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
    t.theirs = true
    delete t.slip
    t.settled = false
    delete t.fell
    delete t.spared
    t.witnesses = [...next.here]
    return after(next, config, hooks)
  }

  // ------------------------------------------------------------ beginnings

  async function forge(brief: string, config: Config, hooks: Hooks, id = ""): Promise<World> {
    const w = blank()
    if (id) w.id = id
    const steps = ["places", "people", "opening"]
    const build = (wrong = "") => ask(w, config, hooks, {
      model: config.page,
      system: words.forge,
      shape: words.forgeShape,
      heat: 1,
      max: 9000,
      user: brief + wrong,
      wait: 180000,
      delta: (text) => {
        while (steps.length && text.includes('"' + steps[0] + '"')) {
          const step = steps.shift()!
          hooks.phase?.(step)
        }
      },
    })
    const listen = async (data: any) => {
      const both = await twice(w, config, hooks, {
        model: config.record,
        system: words.heard,
        shape: words.heardShape,
        think: true,
        heat: 0,
        max: 1500,
        user: letter((tell) => {
          tell("WHAT WAS ASKED FOR", brief)
          tell("WHAT WAS WRITTEN", [data.premise, data.common].map((x) => str(x, 4000)).join("\n"))
          tell("THE LAWS", list(data.laws, 8).join("\n"))
          tell("THE PLAYER, AS WRITTEN", JSON.stringify(data.you ?? {}))
        }),
      })
      const each = both.map((x) => (Array.isArray(x.twisted) ? x.twisted : []).map((y: any) => ({ quote: str(y?.quote, 400), why: str(y?.why, 400) })).filter((y: Catch) => y.quote && y.why) as Catch[])
      const extra = both.map((x) => list(x.extra, 8))
      return {
        twisted: each.every((x) => x.length) ? each[0] : [],
        extra: extra[0].filter((x) => extra[1].includes(x)),
        language: both.map((x) => str(x.language, 40)).find(Boolean) ?? "",
        player: both.map((x) => str(x.player, 80)).find(Boolean) ?? "",
        pronouns: both.map((x) => str(x.pronouns, 30)).find(Boolean) ?? "",
      }
    }
    // The world's built on what they said, so if it's been misheard there's no patching it.
    let { data, model } = await build()
    hooks.phase?.("checking")
    let heard = await listen(data)
    if (heard.twisted.length) {
      steps.push("places", "people", "opening")
      const second = await build("\n\nThis was built once already and somebody hadn't listened, so mind these:\n" + heard.twisted.map((x) => "It said “" + x.quote + "” " + x.why).join("\n"))
      const again = await listen(second.data)
      if (again.twisted.length <= heard.twisted.length) {
        data = second.data
        model = second.model
        heard = again
      }
    }
    w.name = str(data.name, 80) || "Untitled"
    w.premise = str(data.premise, 4000) || brief
    w.common = str(data.common, 2000)
    w.tongue = str(data.tongue, 400)
    if (heard.language) w.language = heard.language
    w.truths = list(data.laws, 8).filter((x) => !heard.extra.includes(x)).map((text) => ({ text, open: true }))
    w.you = { name: str(data.you?.name, 80) || heard.player, pronouns: str(data.you?.pronouns, 30) || heard.pronouns, pull: str(data.you?.pull, 400), looks: str(data.you?.looks, 900), known: str(data.you?.known, 1500), secret: str(data.you?.secret, 1500) }
    w.style = str(data.style, 600) || w.style
    w.places = (Array.isArray(data.places) ? data.places : []).slice(0, 10).map((p: any) => ({ name: str(p?.name, 120), look: str(p?.look, 500) })).filter((p: any) => p.name)
    w.place = str(data.start, 120) || w.places[0]?.name || "Here"
    if (!w.places.some((p) => p.name === w.place)) w.places.unshift({ name: w.place, look: "" })
    w.clock = (Number.isFinite(data.hour) ? Math.max(0, Math.min(23, Math.round(data.hour))) : 9) * 60
    // The first page and everybody on it, before any of it's the way things are.
    hooks.phase?.("checking")
    await rulebook(w, config, hooks)
    const [cards, page1] = await Promise.all([
      Promise.all((Array.isArray(data.people) ? data.people : []).slice(0, 10).map((raw: any) => card(w, raw, config, hooks))),
      right(w, { opening: str(data.opening, 5000) }, words.fixShape({ opening: { type: "string" } }), config, hooks),
    ])
    for (const raw of cards) {
      const p = person(w, raw, w.place)
      if (called(w, p.name) || isYou(w, p.name)) continue
      w.people.push(p)
      if (raw.here === true) {
        w.here.push(p.id)
        p.where = w.place
      }
    }
    const opening = strike(str(page1.it.opening, 5000), page1.found)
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
      ...(page1.caught.length ? { caught: page1.caught } : {}),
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

  /** What somebody would see if they looked. Without a person, it's wherever the player is. */
  async function scene(w: World, who: string | undefined, config: Config, hooks: Hooks) {
    const p = who ? by(w, who) : undefined
    const kid = !!p && p.age < 18
    const { text } = await ask(w, config, hooks, {
      model: config.record,
      system: words.picture(!!p),
      heat: 0.7,
      max: 400,
      user: letter((tell) => {
        tell("THE WORLD", kid ? w.watch?.kids : [w.premise, w.common].join("\n"))
        if (p) tell("THE PERSON", p.age + ", " + p.pronouns + ". " + [p.looks, ...p.marks].filter(Boolean).join(". "))
        else {
          tell("THE PLACE", place(w))
          tell("WHAT THE PLAYER HAS MADE", w.truths.filter((x) => x.made).map((x) => x.text).join("\n"))
          tell("WHAT'S BEEN WRITTEN ABOUT IT LATELY", w.turns.filter((t) => t.place === w.place).slice(-3).map((t) => t.prose).join("\n\n"))
          tell("WHEN", when(w.clock))
        }
      }),
    })
    return words.painted(text, !!p)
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

  return { play, after, rewrite, forge, question, scene, perform }
}

export type Job =
  | { kind: "play"; typed: string; note?: string }
  | { kind: "after" }
  | { kind: "rewrite"; prose: string }
  | { kind: "forge"; brief: string; id: string }

/** Stories saved before something was added don't have it yet. */
function whole(w: World): World {
  w.dropped ??= []
  w.asking = ((w.asking ?? []) as unknown[]).filter((x): x is { text: string; turn: number } => typeof x === "object")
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
