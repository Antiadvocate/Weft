// One turn.
//
//   typed ─► read ─► each person decides, alone ─► the page ─► what's true now ─► they remember
//                                                    │
//                                                    └─ the player is reading from here on
//
// Each step is handed only what it's entitled to. The people never see the player's thoughts, the
// premise or each other's reasons. The narrator never sees a reason at all.

import { call as realCall, type Ask, type Caller } from "./model"
import { aloud, cut, again, copied, echoes, repeats, wordsOf, titled, fresh, invented as said, lift, list, mend, names, pieces, same, str, weave, type Line } from "./text"
import type { Act, Catch, Coming, Config, Hidden, Hooks, Person, Turn, Wish, World } from "./types"
import { blank, by, called, copy, isYou, last, mark, newId, person, present, saw, span, trim, when, without } from "./world"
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

  /** What isn't common knowledge, and whose knowledge it is. */
  const secrets = (w: World, now?: Hidden) => {
    const all = [...w.turns.slice(-30).map((t) => t.hidden), now].filter((x): x is Hidden => !!x)
    const lines = all.map((x) => {
      const who = [...new Set([...x.knows, ...(x.told ?? [])])].map((id) => by(w, id)?.name).filter(Boolean)
      return x.what + " " + [you(w), ...who].join(" and ") + (who.length ? " know" : " knows") + ", and nobody else has any idea."
    })
    return [...new Set(lines)].join("\n")
  }

  // ------------------------------------------------------------ the watcher
  //
  // It never sees the story. It has the world, what the player's done, and one piece of writing, and it's
  // asked one thing at a time, because asked everything at once it lets a third as much again go by.

  // The number goes up when what's asked for changes, so every story gets its questions again.
  const sign = (w: World) => JSON.stringify([2, w.premise, w.common, w.you.known, w.truths.map((x) => x.text)])

  /** The questions, made from the player's own rules whenever those change. */
  async function rulebook(w: World, config: Config, hooks: Hooks) {
    const of = sign(w)
    if (w.watch?.of === of) return
    const rules = w.truths.map((x) => x.text)
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.rules,
      shape: words.rulesShape,
      think: true,
      heat: 0,
      max: 2500,
      user: letter((tell) => {
        tell("THE WORLD", [w.premise, w.common].join("\n"))
        tell("THE RULES", rules.map((x, i) => i + 1 + ". " + x).join("\n"))
        tell("THE PLAYER", you(w) + ". " + w.you.known)
        tell("QUESTIONS ASKED ALREADY", w.watch?.of.startsWith("[2,") && [...w.watch.asks, ...(w.watch.grown ?? [])].join("\n"))
      }),
    })
    const got = (Array.isArray(data.questions) ? data.questions : []).map((q: any) => ({ rule: q?.rule, text: str(q?.question, 600), none: q?.nothing_to_ask === true, own: q?.private === true })) as { rule: number; text: string; none: boolean; own: boolean }[]
    const ones = got.filter((q) => q.text && !q.none)
    // Every rule the player made gets asked about. One that was passed over is asked about in its own words.
    const missed = rules.filter((_, i) => !got.some((q) => q.rule === i + 1 && (q.text || q.none))).map((x) => "Is there anything in it that goes against this? " + x)
    const about = (q: { rule: number }) => q.rule > 0 && q.rule <= rules.length
    const kept = [...ones.filter(about), ...ones.filter((q) => !about(q)).slice(0, Math.max(3, 7 - rules.length))]
    const put = (own: boolean) => kept.filter((q) => q.own === own).map((q) => q.text)
    w.watch = { of, asks: put(false), grown: [...put(true), ...missed], mine: w.watch?.mine ?? [], kids: str(data.for_kids, 1500) }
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
  async function watch(w: World, writing: string, config: Config, hooks: Hooks, now?: string, kept?: string, only?: Catch[]): Promise<Catch[]> {
    if (!w.watch || !writing.trim()) return []
    const letters = letter((tell) => {
      world(w, tell)
      tell("WHAT THE PLAYER HAS DONE AND SAID, LATEST LAST", cutFront([...w.turns.map((t) => (t.theirs ? t.typed + "\n" + t.prose : t.typed)), now ?? ""].filter(Boolean).join("\n"), 9000))
      // Written down as who they are, it can't be what's wrong with them, even if it's something they keep to themselves.
      tell("WHO PEOPLE ARE, WHICH IS ALL FINE, AND SO IS ANYTHING THEY THINK, WANT OR KEEP TO THEMSELVES BECAUSE OF IT", present(w).filter((p) => p.self && p.age >= 18).map((p) => p.name + ". " + p.self).join("\n"))
      tell("WHO KNOWS WHAT", kept)
      tell("THE WRITING", writing)
    })
    // Gone over again, it's asked what it got wrong and what's always asked. Asked everything, there's always something.
    const always = words.always(you(w))
    const found = await Promise.all(
      [...(kept ? [words.knowing] : []), ...always, ...w.watch.asks, ...(present(w).some((p) => p.age < 18) ? [] : (w.watch.grown ?? [])), ...w.watch.mine].filter((q) => !only || always.includes(q) || only.some((c) => c.asked === q)).map((q) =>
        ask(w, config, hooks, { model: config.record, system: words.check, shape: words.checkShape, think: true, heat: 0, wait: 20000, max: 900, user: letters + "\n\nTHE QUESTION\n" + q + (q === words.knowing ? "" : "\n" + words.besides(you(w))) }).then(
          ({ data }) => (data.yes === true ? ({ quote: str(data.quote, 400), why: str(data.why, 400), asked: q } as Catch) : undefined),
          (e) => {
            // One question that doesn't come back is no reason to lose the page.
            if (hooks.signal.aborted) throw e
            return undefined
          },
        ),
      ),
    )
    // It has to be able to point to it.
    return found.filter((x): x is Catch => !!x?.quote && copied(writing, x.quote)).filter((x, i, all) => all.findIndex((y) => y.quote === x.quote) === i)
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
  /** Without the marks a quotation came in. */
  const bare = (s: string) => s.split("“").join("").split("”").join("").trim()
  /** The sentences that couldn't be got right come out. */
  /** The same porch light in nearly the same words as a page or two ago. A page is always left with most of itself. */
  const unsaid = (w: World, page: string) => {
    const left = again(page, w.turns.slice(-PAGES).map((t) => t.prose), !w.language || w.language === "English" ? [you(w), ...w.people.map((p) => p.name)] : undefined)
    return left.length > page.length * 0.5 ? left : page
  }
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

  /** What there is to see of somebody, and what's happened to them that lasts. */
  const body = (p: Person) => [p.looks, ...p.marks].filter(Boolean).join(" ")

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
    const mine = w.turns.slice(-30).map((t) => t.hidden).filter((x) => x && (x.knows.includes(p.id) || x.told?.includes(p.id))).map((x) => x!.what)
    tell("YOU KNOW THIS AND REMEMBER IT PERFECTLY WELL, AND HARDLY ANYBODY ELSE DOES", [...new Set(mine)].join("\n"))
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
        const mine = looking || t === last(w) ? t.acts.find((a) => a.who === p.id) : undefined
        // The words on the page may not have got it across, and when they're asked about it this is the answer.
        return saw(t, p) + (mine?.thinks ? "\n(What went through your head: " + mine.thinks + ")" : "") + (mine?.says && mine.wants ? "\n(What you meant by what you said was " + mine.wants + ")" : "")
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
    impossible: boolean
    /** Who else there has a reason to do anything about it. */
    stirs: Person[]
    /** Who they're talking to that nobody's met yet, in a few words each. */
    strangers: string[]
    secret?: Hidden & { past: boolean }
    into: string
    apart: Person[]
    /** Whether the place they end up in is shut to everybody who isn't in it. */
    closed: boolean
    /** What they did after they got there, which is all that whoever was there already knows of it. */
    there: string
    kills: Person[]
    /** The words they used for whoever they killed. */
    hit: string[]
    raises: Person[]
  }

  /** What the player's written about anybody else, which is so because they wrote it. */
  async function sayso(w: World, typed: string, config: Config, hooks: Hooks): Promise<Move["people"]> {
    // What they say out loud is only something they said.
    const told = typed.split("“").join('"').split("”").join('"').split('"').filter((_, i) => i % 2 === 0).join(" … ").trim()
    const here = present(w)
    if (!w.people.length || told.split(" ").length < 4) return []
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.sayso,
      shape: words.saysoShape,
      heat: 0,
      wait: 12000,
      max: 800,
      user: letter((tell) => {
        tell("THEIR OWN CHARACTER", [you(w), w.you.pronouns, w.you.looks].filter(Boolean).join(", "))
        tell("OTHER PEOPLE THERE", here.map((p) => p.name + ", " + p.pronouns + ". " + body(p)).join("\n") || "Nobody.")
        tell("OTHER PEOPLE, WHO AREN'T", w.people.filter((p) => !here.includes(p)).map((p) => p.name).join(", "))
        tell("WHAT WAS JUST HAPPENING", last(w) && (last(w)!.seen || last(w)!.prose))
        tell("WHAT THEY TYPED, WITH ANYTHING THEIR CHARACTER SAID OUT LOUD TAKEN OUT", told)
      }),
    })
    const so: Move["people"] = []
    for (const x of Array.isArray(data.mentions) ? data.mentions.slice(0, 12) : []) {
      const p = called(w, x?.name)
      // A kid is never told what they feel or do on the player's say-so.
      if (!p || p.status !== "alive" || p.age < 18 || x.only_in_their_head || !str(x.so)) continue
      const had = so.find((y) => y.p === p)
      if (!had) so.push({ p, what: str(x.so, 300) })
      else if (!had.what.includes(str(x.so, 300))) had.what += " " + str(x.so, 300)
    }
    return so
  }

  const told = (typed: string) => lift(lift(typed, "((", "))").rest, "*", "*").rest.trim()

  const spoken = (w: World, p: Person) => w.turns.slice(-4).flatMap((t) => t.acts.filter((a) => a.who === p.id).map((a) => a.says))

  /** Whether the player's upset with anybody there, and over what. */
  async function sore(w: World, typed: string, config: Config, hooks: Hooks) {
    // Up the stairs with the door shut is still somebody they can be angry with.
    const lately_ = new Set([...w.here, ...w.turns.slice(-3).flatMap((t) => t.witnesses)])
    const here = w.people.filter((p) => p.status === "alive" && p.age >= 18 && p.self && lately_.has(p.id))
    if (!here.length || !told(typed)) return
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.sore,
      shape: words.soreShape,
      heat: 0,
      wait: 12000,
      max: 900,
      user: letter((tell) => {
        tell("THE CHARACTER", you(w))
        tell("PEOPLE THERE", here.map((p) => p.name).join("\n"))
        tell("WHAT WAS WRONG ALREADY", here.filter((p) => p.rift).map((p) => p.name + ": " + p.rift).join("\n"))
        // What set it off can be a long way back, and they've usually said so.
        tell("WHAT " + you(w).toUpperCase() + " SAID AND DID BEFORE, THE OLDEST FIRST", !here.some((p) => p.rift) && w.turns.slice(-24, -6).map((t) => told(t.typed ?? "")).filter(Boolean).join("\n"))
        tell("WHAT'S BEEN GOING ON", w.turns.slice(here.some((p) => p.rift) ? -3 : -6).map((t) => t.seen || t.prose).join("\n\n"))
        tell("WHAT " + you(w).toUpperCase() + " HAS JUST DONE", told(typed))
      }),
    })
    const p = called(w, data.with)
    if (data.made_up === true && data.upset !== true) for (const q of here) q.rift = q.owned = undefined
    else if (data.upset === true && p && here.includes(p) && str(data.over)) {
      p.rift = str(data.over, 1500)
      p.owned = spoken(w, p).some((x) => copied(x, str(data.owned, 1500)))
    }
  }

  /** What time it is by the end of what the player typed, in minutes from now. */
  async function later(w: World, typed: string, config: Config, hooks: Hooks): Promise<number> {
    // What they say they'll do isn't what they've done, so what's said out loud never gets this far.
    const done = lift(lift(told(typed), '"', '"').rest, "“", "”").rest.trim()
    if (!done) return 0
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.later,
      shape: words.laterShape,
      heat: 0,
      wait: 12000,
      max: 500,
      user: letter((tell) => {
        tell("IT'S NOW", when(w.clock))
        tell("WHAT THEY TYPED", done)
      }),
    })
    if (data.skips !== true) return 0
    const wide = Number.isFinite(data.minutes) ? Math.max(0, Math.min(60 * 24 * 400, Math.round(data.minutes))) : 0
    return Number.isInteger(data.until_hour) && data.until_hour >= 0 && data.until_hour < 24 ? clocked(w, wide, data.until_hour * 60 + (Number.isInteger(data.until_minute) ? Math.max(0, Math.min(59, data.until_minute)) : 0)) : wide
  }

  /** "Next morning" is a time, not a length, and only one of us can do the sum. */
  const clocked = (w: World, minutes: number, of: number) => {
    const wide = Math.max(w.clock + minutes, w.clock + 1)
    let at = Math.floor(wide / 1440) * 1440 + of
    if (at + 720 < wide) at += 1440
    else if (at - 720 > wide) at -= 1440
    while (at <= w.clock) at += 1440
    return at - w.clock
  }

  async function understand(w: World, typed: string, config: Config, hooks: Hooks): Promise<Move> {
    // The marks are the player's own punctuation, so they're honoured before any model has a say.
    const author = lift(typed, "((", "))")
    const inner = lift(author.rest, "*", "*")
    const rest = inner.rest
    const move: Move = { outward: "", thought: inner.inside.join(" "), to: [], declares: [...author.inside], people: [], minutes: 0, asked: "", drop: "", impossible: false, stirs: [], strangers: [], into: "", apart: [], closed: false, there: "", kills: [], hit: [], raises: [] }
    const here = present(w)
    if (!rest && !author.inside.length) {
      move.outward = you(w) + " doesn't say anything."
      return move
    }
    const theirs = sayso(w, typed, config, hooks).catch(quiet(hooks))
    const when_ = later(w, typed, config, hooks).catch(quiet(hooks))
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
        tell("PEOPLE THERE", here.map((p) => p.name + ", " + p.pronouns + ". " + body(p)).join("\n") || "Nobody.")
        tell("OTHER PEOPLE THEY KNOW OF", w.people.filter((p) => !here.includes(p)).map((p) => p.name).join(", "))
        tell("DEAD", w.people.filter((p) => p.status === "dead").map((p) => p.name).join(", "))
        tell("WHERE THEY ARE", w.place + ", " + when(w.clock))
        tell("WHAT WAS JUST HAPPENING", w.turns.slice(-3).map((x) => x.seen || x.prose).join("\n\n"))
        tell("MESSAGES THE PLAYER HAS HAD, NEWEST LAST", w.turns.flatMap((x) => (x.post ? [x.post.from + ": " + x.post.text] : [])).slice(-4).join("\n"))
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
    move.people = (await theirs) ?? []
    move.minutes = Number.isFinite(data.minutes) ? Math.max(0, Math.min(60 * 24 * 400, Math.round(data.minutes))) : 0
    if (Number.isInteger(data.until_hour) && data.until_hour >= 0 && data.until_hour < 24) move.minutes = clocked(w, move.minutes, data.until_hour * 60)
    // Asked by itself it's the better answer of the two.
    const gone = await when_
    if (gone !== undefined && (gone || move.minutes >= 60)) move.minutes = gone
    move.asked = str(data.to_the_game, 800)
    move.drop = str(data.drop, 200)
    move.impossible = data.impossible === true
    move.stirs = those(data.stirs)
    // One at a time. Two made up side by side each have their own idea of who the other one is.
    move.strangers = list(data.strangers, 1).map((n) => ["a ", "an ", "the "].reduce((x, y) => (x.toLowerCase().startsWith(y) ? x.slice(y.length) : x), n)).filter((n) => n && !called(w, n) && !isYou(w, n))
    // How they feel is for anybody to notice. Kept as a secret, nobody was ever allowed to see they were angry.
    const what = data.secret?.kind === "a feeling or an opinion" || moody(w, str(data.secret?.what, 400), move.thought) ? "" : str(data.secret?.what, 400)
    // Whoever they're doing it with is in on it, whatever the list says, unless it's them it's aimed at.
    const kept = what ? those(data.secret.aimed_at) : []
    if (what) move.secret = { what, knows: [...new Set([...those(data.secret.knows), ...move.to, ...(data.secret.past === true && kept.length ? here : [])].filter((p) => !kept.includes(p)).map((p) => p.id))], instead: str(data.secret.others, 3000) || you(w) + " doesn't do anything you'd notice.", past: data.secret.past === true }
    // On their own, where they've got to is the whole of it, and it decides who they find there.
    if ((data.divides === true || !here.length) && rest) await divide(w, move, config, hooks)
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
    move.there = str(both[0].once_there, 3000)
    // A door that anybody can walk through doesn't part anybody.
    const still = !move.into || move.into.toLowerCase() === w.place.toLowerCase()
    if (still && !move.closed) return
    // Only when it's said both ways, both times. Leaving somebody off a list doesn't put them out in the cold.
    move.apart = here.filter((p) => both.every((x) => says(x.cut_off, p) && !says(x.with_them, p)))
    // Everybody gone, with several there and some of them being talked to, is a slip, unless it's the reader who left.
    if (here.length > 1 && (!move.into || move.into === w.place) && move.apart.length === here.length) move.apart = here.filter((p) => !move.to.includes(p))
  }

  /** Some pieces of the past as they are for somebody who doesn't know a thing. Only the ones that change come back. */
  async function unknown(w: World, what: string, pieces: string[], config: Config, hooks: Hooks) {
    const got = await Promise.all(
      pieces.map(async (piece, i) => {
        if (!piece.trim()) return []
        const { data } = await ask(w, config, hooks, {
          model: config.record,
          system: words.lose,
          shape: words.loseShape,
          heat: 0,
          wait: 20000,
          max: 2000,
          user: letter((tell) => {
            tell("WHAT'S GONE", what)
            tell("THE PIECE", piece)
          }),
        })
        const text = str(data.again, 6000)
        return data.in_it === true && text ? [{ i, text }] : []
      }),
    )
    return got.flat()
  }

  /** Taken out of the pages and out of people's heads, so there's nothing left for anybody to remember it by. */
  async function forget(w: World, t: Turn, s: Hidden, config: Config, hooks: Hooks) {
    const from = Math.max(0, w.turns.length - 10)
    // Only what somebody who's losing it was there for, and the last few, which anybody new is introduced with.
    const theirs = (x: Turn, i: number) => i >= w.turns.length - 4 || x.witnesses.some((id) => !s.knows.includes(id))
    const pages = async () => {
      for (const { i, text } of await unknown(w, s.what, w.turns.map((x, i) => (i >= from && theirs(x, i) ? saw(x) : "")), config, hooks)) {
        const x = w.turns[i]
        ;(t.wiped ??= []).push({ n: i, ...(x.hidden ? { hidden: copy(x.hidden) } : {}), ...(x.word ? { word: x.word } : {}) })
        x.hidden = { what: x.hidden?.what ?? s.what, knows: x.hidden ? x.hidden.knows.filter((id) => s.knows.includes(id)) : s.knows, instead: text }
        delete x.word
      }
    }
    const heads = w.people
      .filter((p) => p.self && p.status === "alive" && !s.knows.includes(p.id) && w.turns.slice(from).some((x) => x.witnesses.includes(p.id)))
      .map(async (p) => {
        const old = p.diary.slice(-6)
        for (const { i, text } of await unknown(w, s.what, [p.now, ...old.map((d) => d.text)], config, hooks)) {
          if (i === 0) p.now = text
          else old[i - 1].text = text
        }
      })
    await Promise.all([pages(), ...heads])
  }

  // ------------------------------------------------------------ one person, deciding

  interface Moment {
    outward: string
    around: string[]
    before: { name: string; does: string; says: string }[]
    become: string[]
    job?: Wish
    arriving?: string
    /** They watched the player do what can't be done, just now. */
    amazing?: boolean
    /** What's already been said, by them lately or by somebody just now, and doesn't want saying again. */
    said: string[]
    many?: boolean
    /** Whether any of this was aimed at them. */
    aside?: boolean
    /** Minutes that go by between what the player did and anybody doing anything about it. */
    jump?: number
  }

  /** What somebody's after for themselves. They're asked between scenes and it's kept until the next one. */
  async function hope(w: World, p: Person, config: Config, hooks: Hooks) {
    if (p.hoped || !p.self || p.status !== "alive") return
    const { data } = await ask(w, config, hooks, {
      model: config.people,
      system: words.hopes,
      shape: words.hopesShape,
      heat: 1,
      wait: 12000,
      max: 600,
      user: letter((tell) => {
        tell("THE WORLD THEY'RE IN", w.common)
        tell("WHO THEY ARE", real(p) + ", " + p.age + ", " + p.pronouns + ".\n" + p.self)
        tell("WHERE THEY ARE", place(w) + "\n" + when(w.clock))
        tell("WHO THEY'RE TOLD ABOUT", p.stranger ? "Somebody they've only just met." : you(w) + ". " + w.you.known)
        tell("WHAT IT WAS LAST TIME, SO IT'S MOVED ON", p.hopes?.join("\n"))
      }),
    })
    const now = [data.small, data.close, data.big].map((x) => str(x, 200)).filter(Boolean)
    if (now.length) p.hopes = now
    p.busy ||= str(data.doing, 200) || undefined
    p.hoped = true
  }

  async function decide(w: World, p: Person, m: Moment, config: Config, hooks: Hooks, found: Catch[] = []): Promise<Act> {
    const others = present(w).filter((q) => q !== p)
    const near = m.arriving === undefined
    const { data } = await ask(w, config, hooks, {
      model: config.people,
      system: words.mind,
      shape: words.mindShape,
      // Somebody it's all about gets a moment to think. Somebody eating their dinner next to it doesn't need one.
      think: !m.aside || !!m.job || !!m.amazing,
      wait: 25000,
      heat: 1,
      max: 1600,
      user: letter((tell) => {
        pageOf(w, p, tell)
        tell("WHAT PEOPLE ARE SAYING ABOUT " + you(w).toUpperCase(), !near && news(w))
        tell("WHERE YOU ARE", near ? place(w) + "\n" + when(w.clock) : p.where + ", and now you're on your way to " + you(w) + ", who's at " + w.place + "\n" + when(w.clock))
        tell("WHO'S HERE", [you(w) + (p.age < 18 ? "" : ". " + [w.you.looks, p.stranger ? "" : w.you.known].filter(Boolean).join(" ")) + (p.stranger ? " You'd never met before this, so all you know about them, and that goes for the name, is what you've been told to your face." : ""), ...others.map((q) => q.name + ". " + q.looks + (q.marks.length ? " " + q.marks.join(". ") : ""))].join("\n"))
        tell("THIS SCENE SO FAR, AS YOU'VE SEEN IT", near && lately(w, p, Math.max(p.written - 3, w.turns.length - 14, 0)))
        tell("WHAT YOU'VE COME FOR", m.arriving)
        tell("OVER AND DONE WITH, SO NOBODY'S THINKING ABOUT IT", !m.job && w.dropped.map((x) => x.text).join("\n"))
        const since = m.jump ? "\nThat was " + span(m.jump) + " ago, and it's done with. It's " + when(w.clock) + " now, and this is you seeing " + you(w) + " again." : ""
        tell("NOW", [near ? m.outward + since : "You get there, and what you walk into is this: " + (last(w) ? saw(last(w)!, p) : "") + "\n" + m.outward, ...m.around].join("\n"))
        tell("AND JUST AFTER THAT", m.before.map((b) => b.name + ": " + [b.does, b.says && "“" + b.says + "”"].filter(Boolean).join(" ")).join("\n"))
        tell("YOU'VE MADE UP YOUR MIND ABOUT THIS AND IT'S NOW, IN WHATEVER WAY YOU'D GO ABOUT IT", m.job?.text)
        tell("YOU WERE ABOUT TO SAY, DO OR THINK THIS, AND YOU CAN'T HAVE, SO IT'S SOMETHING ELSE", wrongs(found))
        tell("SO", words.moment(real(p), p.age, you(w), !!m.aside && !m.job, m.amazing, m.many, !m.aside && !m.job && !m.become.length && !p.rift ? p.hopes : [], near && !m.job && !m.jump && !m.become.length && !p.rift ? p.busy : "", m.become, !m.job ? p.rift : "", p.owned))
      }),
    })
    const says = await voice(w, p, m, data, config, hooks)
    const act: Act = { who: p.id, does: unnamed(w, fresh(str(data.does, 1500))), says, thinks: str(data.thinks, 1500), wants: str(data.wants, 1000), busy: unnamed(w, str(data.busy, 200)), leaves: data.leaves === true }
    meant.set(act, { p, m, d: data })
    return act
  }

  /** What was behind something somebody said, in case it has to be said again. */
  const meant = new WeakMap<Act, { p: Person; m: Moment; d: any }>()

  async function voice(w: World, p: Person, m: Moment, d: any, config: Config, hooks: Hooks, muddled = ""): Promise<string> {
    const says = fresh(aloud(await talk(w, p, m, d, config, hooks, muddled)))
    // Somebody holding on to a point makes it once. If that was all they had, they've said it.
    const anew = pieces(says).filter((x) => !echoes(x, m.said)).join(" ")
    return anew || (m.aside || m.said.some((x) => echoes(says, [x])) ? "" : says)
  }

  /**
   * Whether the words say what was meant, to somebody who can't see inside anybody's head. Whoever writes them
   * isn't shown the thought, so somebody who's shown both has to look. It runs while the page is being written.
   */
  async function sense(w: World, a: Act, config: Config, hooks: Hooks): Promise<Catch | undefined> {
    const was = meant.get(a)
    if (!was || a.says.split(" ").length < 3) return
    const { p, m } = was
    const { data } = await ask(w, config, hooks, {
      model: config.record,
      system: words.sense,
      shape: words.senseShape,
      heat: 0,
      wait: 12000,
      max: 500,
      user: letter((tell) => {
        tell("WHAT'S BEEN GOING ON", m.jump || m.arriving !== undefined ? "" : w.turns.filter((t) => t.witnesses.includes(p.id) && t.seen).slice(-3).map((t) => saw(t, p)).join("\n\n"))
        tell("JUST NOW", [m.outward, ...m.around, ...m.before.map((b) => b.name + ": " + [b.does, b.says && "“" + b.says + "”"].filter(Boolean).join(" "))].join("\n"))
        tell("WHO'S SPEAKING", real(p) + ", to " + (m.before.length ? "whoever's there" : you(w)))
        tell("WHAT WENT THROUGH THEIR HEAD", a.thinks)
        tell("WHAT THEY MEANT TO SAY", [a.wants, str(was.d.also, 600)].filter(Boolean).join(", and then "))
        tell("WHAT THEY DO", a.does)
        tell("WHAT THEY SAY", a.says)
      }),
    })
    return data.makes_sense === false || data.is_what_they_meant === false ? { quote: a.says, why: str(data.taken_as, 400), asked: words.sense } : undefined
  }

  /** What comes out of their mouth, written by somebody who knows what they're after and not what's going through their head. */
  async function talk(w: World, p: Person, m: Moment, d: any, config: Config, hooks: Hooks, muddled: string): Promise<string> {
    const wants = str(d.wants, 1000)
    if (!wants) return ""
    // The whole of what went on, and not only what was said. Without what they did themselves, and what
    // everybody's like, whoever writes this down guesses who did what to whom, and guesses by he and she.
    const earlier = w.turns.filter((t) => t.witnesses.includes(p.id) && t.seen).slice(-3).map((t) => saw(t, p)).join("\n\n")
    const past = !!m.jump || m.arriving !== undefined
    const others = p.age < 18 ? [] : [you(w) + ", " + w.you.pronouns + ". " + w.you.looks, ...present(w).filter((q) => q !== p).map((q) => q.name + ", " + q.pronouns + ". " + body(q))]
    const { data } = await ask(w, config, hooks, {
      model: config.people,
      system: words.talk,
      shape: words.talkShape,
      heat: 1,
      wait: 15000,
      max: 800,
      user: letter((tell) => {
        tell("WHO'S TALKING", `${real(p)}, ${p.age}, ${p.pronouns}. ` + [body(p), w.tongue, w.language && words.written(w.language)].filter(Boolean).join("\n"))
        tell("WHO ELSE IS THERE", others.join("\n"))
        tell(past ? "WHAT HAPPENED THE LAST TIME THEY WERE TOGETHER, WHICH IS OVER" : "WHAT'S BEEN GOING ON", earlier)
        tell("WHAT TIME IT IS", !!m.jump && "It's " + when(w.clock) + ". " + span(m.jump) + " have gone by, and " + you(w) + " is at " + w.place + " now, seeing " + real(p) + " again.")
        tell(m.jump ? "WHAT " + you(w).toUpperCase() + " DID WITH THAT TIME, ALL OF IT DONE ALREADY" : "WHAT'S JUST BEEN SAID AND DONE", [m.outward, ...m.before.map((b) => b.name + ": " + [b.does, b.says && "“" + b.says + "”"].filter(Boolean).join(" "))].filter(Boolean).join("\n"))
        tell("WHAT " + real(p).toUpperCase() + " DOES ABOUT IT, WHILE SAYING THIS", str(d.does, 1500))
        tell("WHAT " + real(p).toUpperCase() + " IS AFTER", wants)
        // Not with something on, or from somebody it wasn't said to.
        tell("AND THEN BRINGS UP", !p.rift && !m.become.length && !m.aside && !m.job && !m.amazing && !m.many && str(d.also, 600))
        tell("HOW IT IS WITH " + real(p).toUpperCase() + " NOW", m.become.join("\n"))
        tell("WHO IT'S TO", str(d.feeling, 120))
        tell("WHAT'S WRONG BETWEEN THEM, AS " + real(p).toUpperCase() + " KNOWS", p.rift)
        // Somebody who's decided to come out with it can't be given half of it, or it's another remark.
        const open = d.lets_on === "says what they're really thinking" || (!!p.rift && !p.owned)
        tell("WHAT " + real(p).toUpperCase() + " IS REALLY THINKING, AND SAYS, STRAIGHT TO THEM AND WITH NOTHING HELD BACK TO BE CLEVER", open && str(d.thinks, 1500))
        tell("HOW MUCH " + real(p).toUpperCase() + " SAYS", open && p.rift ? "as much as it takes" : str(d.length, 60))
        tell("IT CAME OUT LIKE THIS FIRST, AND NOBODY WOULD HAVE KNOWN WHAT WAS MEANT, SO IT'S SAID SOME OTHER WAY", muddled)
      }),
    })
    return str(data.says, 4000)
  }

  /** A name nobody's told the player yet doesn't get onto the page by way of what somebody does. */
  const unnamed = (w: World, text: string) => {
    for (const p of w.people) if (p.called) for (const n of [p.called, p.called.split(" ")[0]]) if (names(text, n)) text = text.split(n).join(text.startsWith(n) ? titled(p.name) : p.name)
    return text
  }

  // ------------------------------------------------------------ the page

  function page(w: World, t: Turn, move: Move, extras: string[], arriving: Person[], job: Wish | undefined, note: string, lines: Line[]) {
    const here = present(w)
    const cast = [...here, ...arriving.filter((p) => !here.includes(p))]
    const gone = w.people.filter((p) => p.status === "dead")
    return letter((tell) => {
      tell("THE STORY", w.premise)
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
      tell("WHO KNOWS WHAT", secrets(w, move.secret))
      tell("WHO'S IN THIS WITH THE READER", w.shut && "They're shut in at " + w.place + ". " + (cast.length ? cast.map((p) => p.name).join(" and ") + (cast.length > 1 ? " are" : " is") + " in there, and nobody else is" : "Nobody else is in there") + ". The page stays inside with them, and what goes on outside isn't on it" + (extras.length ? ", apart from what it says under ALSO, AROUND NOW." : "."))
      tell("AND THIS HAS BECOME TRUE, SO SHOW IT HAPPENING", [...move.declares, ...move.people.map((x) => x.p.name + ": " + x.what)].join("\n"))
      tell("KILLED BY IT, AND DEAD BY THE END OF THIS PAGE", move.kills.map((p) => p.name + ". " + p.looks).join("\n"))
      const safe = move.hit.length ? cast.filter((p) => !move.kills.includes(p)).map((p) => p.name) : []
      tell("ALIVE AND UNTOUCHED", safe.length > 0 && safe.join(" and ") + ". Whoever " + you(w) + " just killed (" + move.hit.join(", ") + "), it's nobody named here.")
      tell("WAS DEAD, AND IS ALIVE AGAIN", move.raises.map((p) => p.name + ". " + p.looks).join("\n"))
      tell(
        t.jump ? "AND THEN, WHEN THAT TIME'S GONE BY AND NOT BEFORE, WHAT PEOPLE DO AND SAY" : "WHAT PEOPLE DO ABOUT IT",
        [...t.acts, ...here.filter((p) => p.self && !t.acts.some((a) => a.who === p.id)).map((p): Act => ({ who: p.id, does: p.busy && !t.jump ? "Gets on with this: " + p.busy : "", says: "", thinks: "" }))]
          .map((a) => {
            const p = by(w, a.who)!
            const says = lines.filter((l) => l.who === p.name).map((l) => "{" + l.who + " " + l.n + "}").join(" ")
            // What they do sometimes tells what they say as well, and then the page says it twice.
            const does = a.says ? without(a.does, (one) => repeats(one, a.says)) : a.does
            const doing = [does, says && "Says " + says, a.leaves && p.name + " leaves."].filter(Boolean).join("\n")
            return p.name + (arriving.includes(p) ? " (arriving, or getting in touch)" : "") + "\n" + (doing || "Nothing you'd notice.")
          })
          .concat(t.post ? [t.post.from + " (somewhere else, and this reaches the reader and nobody else there)\nGets in touch. It says {" + t.post.from + " 1}"] : [])
          .join("\n\n"),
      )
      tell("WHAT'S BEHIND EACH OF THOSE, SO YOU KNOW WHAT'S BEING SAID", lines.map((l) => "{" + l.who + " " + l.n + "} " + l.text).join("\n"))
      tell("ALSO, AROUND NOW", extras.join("\n"))
      tell(t.jump ? "TIME GOES BY FIRST" : "HOW FAR THIS GOES", t.jump ? span(t.jump) + " pass, in one short paragraph, and then it's " + when(w.clock) + ". Nobody says anything till then." : !cast.length && !move.strangers.length ? "It's " + when(w.clock) + ". A few minutes go by on this page and no more, and it ends with " + you(w) + " still in the middle of it." : "")
      tell("THE READER HAS ASKED FOR THIS TO HAPPEN AND IT HAPPENS ON THIS PAGE", job?.text)
      tell("THE READER SAYS THIS ABOUT THE WRITING, SO WRITE ACCORDINGLY AND DON'T MENTION IT", [move.asked, note].filter(Boolean).join("\n"))
      // Last but one, because what's said last is what's heeded.
      tell("THESE THINGS ARE SO, WHATEVER ELSE ANYTHING SAYS", [...w.truths.map((x) => x.text), ...wishes(w, undefined, "always").map((x) => x.text)].join("\n"))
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
    const [move] = await Promise.all([understand(w, typed.trim(), config, hooks), sore(w, typed.trim(), config, hooks).catch(quiet(hooks)), ...present(w).map((p) => hope(w, p, config, hooks).catch(quiet(hooks))), (w.watch && !w.watch.of.startsWith("[2,") ? undefined : rulebook(w, config, hooks))])

    // A long stretch of time is lived through before anybody writes what it was like to get to the end of it.
    if (move.minutes >= 180) {
      hooks.phase?.("time")
      await Promise.all(present(w).map((p) => journal(w, p, config, hooks)))
      w.clock += move.minutes
      // Only whoever's about to be seen. The rest of them get on with theirs while the page is being read.
      const where = (move.into || w.place).toLowerCase()
      const away = w.people.filter((p) => p.status === "alive" && p.self && (w.here.includes(p.id) || p.where.toLowerCase() === where)).sort((a, b) => a.livedTurn - b.livedTurn)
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
    if (move.secret) {
      const { past, ...s } = move.secret
      if (past) await forget(w, t, s, config, hooks)
      t.hidden = s
      t.changes.push((s.knows.length ? "Only " + s.knows.map((id) => by(w, id)!.name).join(" and ") + " and you know: " : "Only you know: ") + s.what)
    }
    /** What the player did, as far as one person can tell. */
    const plain = (p: Person) => !t.hidden || t.hidden.knows.includes(p.id)
    const did = (p: Person) => (!plain(p) ? t.hidden!.instead : t.late?.who.includes(p.id) ? t.late.seen : move.outward)
    if (move.asked) t.asked = move.asked
    if (move.into) t.into = true
    if (move.apart.length) t.shut = move.apart.map((p) => p.id)
    for (const { p, what } of move.people) {
      // What they aren't to know about, they aren't told they don't.
      if (!plain(p)) continue
      p.now = cut(p.now + "\n" + what, 3000)
      p.put = { text: what, turn: w.turns.length }
    }

    // Said once and it holds for the rest of the day, unless the player's the one who goes back to it.
    w.dropped = w.dropped.filter((x) => x.until > w.clock)
    // Asked again if nobody answers, and let go of after that.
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
      // Walked out on, they're where they were. It's only somebody who's been shut out who ends up outside.
      p.where = move.into && move.into.toLowerCase() !== w.place.toLowerCase() ? w.place : "Outside " + w.place + ", cut off from " + you(w)
      p.diary.push({ at: w.clock, text: "The last I saw or heard of " + you(w) + " before we were cut off: " + did(p) })
      t.changes.push(p.name + " isn't with you")
    }
    // A house can be called after its street, and the neighbours live on that too. Where the player's been
    // before, it's only whoever's been in there with them.
    const belongs = (p: Person) => {
      const before = w.turns.filter((x) => x.place.toLowerCase() === w.place.toLowerCase())
      return !before.length || before.some((x) => x.witnesses.includes(p.id))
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
      // Whoever's in the place they've come to is there when they come in, and does their own talking.
      if (w.place !== old) for (const p of w.people) if (p.status === "alive" && p.where === w.place && belongs(p) && !w.here.includes(p.id) && !move.apart.includes(p)) {
        w.here.push(p.id)
        t.changes.push(p.name + " is here")
        t.late = { who: [...(t.late?.who ?? []), p.id], seen: you(w) + " comes in." + (move.there ? " " + move.there : "") }
      }
      t.place = w.place
    }
    // Under the same roof is there. Left off the list, somebody gets written by whoever writes the page.
    if (!w.shut && (t.jump || move.into || !present(w).length)) for (const p of w.people) if (p.status === "alive" && p.self && !w.here.includes(p.id) && !move.apart.includes(p) && p.where.toLowerCase() === w.place.toLowerCase() && belongs(p)) {
      w.here.push(p.id)
      t.changes.push(p.name + " is here")
    }

    // Somebody the player turns to who's known to be in this place is close enough to have been turned to.
    for (const p of move.to) if (p.status === "alive" && !w.here.includes(p.id) && !move.apart.includes(p) && (p.where === w.place || p.near === w.place)) w.here.push(p.id)

    // The one thing the player has asked for next, if there is one. One at a time, so each gets its moment.
    const job = w.wishes.find((x) => x.kind === "next" && x.done === undefined)
    if (job) t.wish = job.id

    // If nobody's worked out yet whether it can get here, it gets here a page later. The player doesn't wait for it.
    const next = dueNow(w)
    const soonest = !next?.told && w.turns.slice(w.pace === "eventful" ? -2 : -5).some((x) => x.came) ? undefined : next
    const due = soonest && barred(w, soonest) && soonest.met?.of !== way(w, soonest) ? undefined : soonest
    if (due) w.coming = w.coming.filter((c) => c !== due)
    if (due) t.came = true
    const extras: string[] = []
    /** Getting in touch with the player, with no telling in what words. The page has it and nobody there does. */
    const unheard: string[] = []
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
        if (due.inPerson && due.words) {
          // They said they were coming, so that's what gets here first, and they're a little way behind it.
          t.post = { from: p.name, text: due.words }
          const { words: _, met: __, ...rest } = due
          w.coming.unshift({ ...rest, told: true, due: Math.max(due.due, w.clock + 15), dueTurn: w.turns.length + 3 })
        } else if (due.inPerson) arriving.push({ p, why: due.what })
        // What's sent to the player is the player's. Said out loud to the room, whoever's there reads it as theirs.
        else if (due.words) t.post = { from: p.name, text: due.words }
        else unheard.push(due.what)
      }
    }
    const wanted = job?.who ? by(w, job.who) : undefined
    if (wanted && wanted.status === "alive" && !w.here.includes(wanted.id) && !arriving.some((a) => a.p === wanted))
      arriving.push({ p: wanted, why: "You go to them or get in touch, whichever this takes." })

    hooks.phase?.("people")
    // Somebody spoken to for the first time is a person before they open their mouth. Left to the page,
    // they'd talk like whoever was on the one before it.
    const strangers = w.shut && !t.impossible && !move.declares.length ? [] : move.strangers.map((n) => {
      const p = person(w, { name: n, self: "", now: "" }, w.place)
      p.stranger = true
      w.people.push(p)
      w.here.push(p.id)
      move.to.push(p)
      t.changes.push("Met " + p.name)
      return p
    })
    await Promise.all(strangers.map((p) => meet(w, p, config, hooks, move.outward).catch(quiet(hooks))))
    const here = present(w).filter((p) => p.self)
    const spoke = (p: Person) => {
      for (let i = w.turns.length - 1; i >= 0; i--) if (w.turns[i].acts.some((a) => a.who === p.id && a.says)) return i
      return -1
    }
    const order = here
      .map((p) => ({ p, rank: (p === wanted ? 2e6 : 0) + (move.to.includes(p) ? 1e6 - move.to.indexOf(p) : 0) + spoke(p) }))
      .sort((a, b) => b.rank - a.rank)
      .map((x) => x.p)
      // Whoever it's to, whoever it's about, and whoever couldn't let it pass. Everybody else is just there.
      .filter((p, i) => i === 0 || p === wanted || move.to.includes(p) || move.stirs.includes(p) || move.people.some((x) => x.p === p) || (move.impossible && plain(p)) || move.kills.length > 0 || (!typed.trim() && i === 1))
      .slice(0, MINDS)
    t.impossible = move.impossible
    const moment = (p: Person, before: Moment["before"] = [], why?: string): Moment => ({
      outward: did(p),
      around: [...(plain(p) ? move.declares : []), ...move.kills.map((p) => p.name + " is dead."), ...move.raises.map((p) => p.name + ", who was dead, is alive."), ...extras],
      before,
      become: [
        // Otherwise anybody a bit like "the woman" takes it she's the one, and dies of it.
        ...(move.hit.length && !why ? ["Nothing's happened to you. You're alive, you're not hurt, and you're not who " + you(w) + " just killed. That was " + move.hit.join(", ") + ", and it's over."] : []),
        ...move.people.filter((x) => x.p === p && plain(p)).map((x) => x.what),
        // Said on one page, it isn't over by the next.
        ...(p.put && !t.jump && !move.people.some((x) => x.p === p) && w.turns.length - p.put.turn < 4 ? ["A little while ago it was like this, and it still is unless something's just changed it: " + p.put.text] : []),
      ],
      job: p === wanted ? job : undefined,
      arriving: why,
      jump: t.jump,
      amazing: move.impossible && plain(p) && w.here.includes(p.id),
      said: [...w.turns.slice(-8).flatMap((x) => x.acts.filter((a) => a.who === p.id)).flatMap((a) => pieces(a.says)), ...before.flatMap((b) => pieces(b.says))],
      many: order.length > 2,
      aside: !why && p !== order[0] && !move.to.includes(p),
    })
    const shown = [typed, ...move.declares].join("\n")
    const caught: Catch[] = []
    const kept = secrets(w, t.hidden)
    // Whoever it was said to goes first. The rest see what that person did, and answer at the same time.
    const others = (first: Act | undefined) => {
      const so = first ? [{ name: by(w, first.who)!.name, does: first.does, says: first.says }] : []
      return [...order.slice(1).map((p) => ({ p, m: moment(p, so) })), ...arriving.map((a) => ({ p: a.p, m: moment(a.p, so, a.why) }))]
    }
    const draft = async (acts: Act[], on: Hooks, last?: string, found: Catch[] = []) => {
      const lines: Line[] = acts.flatMap((a) => pieces(a.says).map((text, i) => ({ who: by(w, a.who)!.name, n: i + 1, text })))
      if (t.post) lines.push({ who: t.post.from, n: 1, text: t.post.text, sent: true })
      const got = await ask(w, config, on, {
        model: config.page,
        system: words.narrate,
        user:
          page(w, { ...t, acts }, move, [...extras, ...unheard], arriving.map((a) => a.p), job, note, lines) +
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

    // Whoever it was said to goes first, and the rest answer at the same time.
    const m0 = order.length ? moment(order[0]) : undefined
    const lead = m0 && (await decide(w, order[0], m0, config, hooks))
    const answer = (first: Act | undefined) => Promise.all(others(first).map((x) => decide(w, x.p, x.m, config, hooks)))
    t.acts = [...(lead ? [lead] : []), ...(await answer(lead))]
    hooks.phase?.("writing")

    // The page and what went through everybody's head are looked at together, once. If something's wrong
    // it goes back to whoever it came from, and that's either one of them or whoever wrote the page.
    const look = (text: string, acts: Act[], only?: Catch[]) =>
      watch(w, letter((tell) => {
        tell("THE PAGE", text)
        tell("WHAT WENT THROUGH PEOPLE'S HEADS", acts.filter((a) => a.thinks).map((a) => by(w, a.who)!.name + ", " + by(w, a.who)!.age + ": " + a.thinks).join("\n"))
      }), config, hooks, shown, kept, only)
    const theirs = (a: Act, c: Catch) => [a.thinks, a.does, ...pieces(a.says)].some((x) => x && (x.includes(bare(c.quote)) || (x.length > 12 && c.quote.includes(x))))
    // Once, and while the page is being written, so it's only ever waited for when something's wrong.
    const muddles = Promise.all(t.acts.map((a) => sense(w, a, config, hooks).catch(quiet(hooks))))
    muddles.catch(() => {})
    // Somebody decided to say something and the page has them say nothing. It's written again, once.
    const mute = (pg: { lines: Line[]; used: Set<Line> }, a?: Act) => !!a?.says && !pg.lines.some((l) => l.who === by(w, a.who)!.name && pg.used.has(l))
    const first = await draft(t.acts, hooks)
    let now = { acts: t.acts, page: mute(first, t.acts[0]) ? await draft(t.acts, hooks) : first, found: [] as Catch[] }
    hooks.phase?.("checking")
    const [wrong, muddled] = await Promise.all([look(now.page.text, now.acts), muddles])
    now.found = [...wrong, ...muddled.filter((x): x is Catch => !!x)]
    caught.push(...now.found)
    let best = now
    for (let n = 1; n < TRIES && now.found.length; n++) {
      const { page, found } = now
      const mine = (a: Act) => found.filter((c) => c.asked !== words.sense && theirs(a, c))
      // They meant it, and it only came out wrong, so they think what they thought and say it again.
      const reword = async (a: Act): Promise<Act> => {
        const was = meant.get(a)
        const c = was && found.find((c) => c.asked === words.sense && c.quote === a.says)
        return c ? { ...a, says: await voice(w, was.p, was.m, was.d, config, hooks, "“" + c.quote + "” " + c.why) } : a
      }
      const [first, ...rest] = now.acts
      let acts = now.acts
      const again = m0 && !mine(first).length ? await reword(first) : first
      if (m0 && (mine(first).length || again !== first)) {
        // What the rest did was an answer to something that never got said.
        const instead = again !== first ? again : await decide(w, order[0], m0, config, hooks, mine(first))
        acts = [instead, ...(await answer(instead))]
      } else if ((m0 ? rest : now.acts).some((a) => found.some((c) => theirs(a, c)))) {
        const ms = others(m0 && first)
        acts = [...(m0 ? [first] : []), ...(await Promise.all((m0 ? rest : now.acts).map((a, i) => (mine(a).length ? decide(w, ms[i].p, ms[i].m, config, hooks, mine(a)) : reword(a)))))]
      }
      const own = found.filter((c) => !now.acts.some((a) => theirs(a, c)))
      const next = await (own.length ? draft(acts, hooks, page.raw, own) : draft(acts, hooks))
      now = { acts, page: next, found: await look(next.text, acts, found) }
      caught.push(...now.found)
      if (now.found.length < best.found.length) best = now
    }
    const { page: woven } = best
    // What only came out wrong is left as it is. Somebody saying nothing at all is no clearer.
    const stillWrong = best.found.filter((c) => c.asked !== words.sense)
    const lines = woven.lines
    t.acts = best.acts.map((a) => ({ ...a, does: strike(a.does, stillWrong), says: strike(a.says, stillWrong), thinks: strike(a.thinks, stillWrong) }))
    t.prose = stillWrong.length ? evenly(strike(woven.text, stillWrong)).trim() || woven.text : woven.text
    t.prose = unsaid(w, t.prose)
    // One person talking on is one speech, and not a row of them.
    if (new Set(lines.map((l) => l.who)).size === 1) t.prose = t.prose.split("” “").join(" ")
    const stuck = stillWrong.find((c) => t.prose.includes(c.quote))
    if (stuck) t.slip = "The watcher couldn't get this off the page: “" + stuck.quote + "” " + stuck.why
    if (caught.length) t.caught = caught.map(({ quote, why }) => ({ quote, why }))
    // If the page forgot somebody who'd just been spoken to, or who's the one it's about, they still said it.
    // Anybody else it left out was out of earshot.
    for (const a of t.acts) {
      const name = by(w, a.who)!.name
      const mine = lines.filter((l) => l.who === name)
      if (mine.length && !mine.some((l) => woven.used.has(l)) && (a === t.acts[0] || move.to.some((p) => p.id === a.who))) t.prose += "\n\n" + titled(name) + " says, “" + a.says + "”"
      else if (a === t.acts[0] || move.to.some((p) => p.id === a.who)) {
        // Or it stopped before they had, and what they finished on is usually the bit that wants an answer.
        const rest = mine.slice(mine.findLastIndex((l) => woven.used.has(l)) + 1)
        if (rest.length && rest.length < mine.length) t.prose += "\n\n" + titled(name) + " says, “" + rest.map((l) => l.text).join(" ") + "”"
      }
    }
    if (t.post && !lines.some((l) => l.who === t.post!.from && woven.used.has(l))) t.prose += "\n\nThere's a message from " + t.post.from + ": “" + t.post.text + "”"
    // He or him is the player too, when it isn't what they'd be called themselves.
    const onYou = (p: Person, x: string) => [you(w), ...(p.pronouns === w.you.pronouns ? [] : (w.you.pronouns ?? "").split("/"))].some((n) => names(x.toLowerCase(), n.trim().toLowerCase()))
    for (const a of t.acts) {
      const p = by(w, a.who)!
      // The player isn't something anybody's in the middle of, unless that's what the player wrote. Said that
      // way, they stay on what they were on.
      const busy = a.busy && (move.people.some((x) => x.p === p) || !onYou(p, a.busy)) ? a.busy : p.busy && !onYou(p, p.busy) ? p.busy : undefined
      p.busy = a.leaves ? undefined : busy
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
    const known1 = (p: Person) => both(p) + ". " + cut(p.looks, 240)
    /** Whoever was in it is put down whole. Cut short, what was done by whom gets put down as the usual thing. */
    const there = (p: Person) => both(p) + ", " + p.pronouns + ". " + body(p)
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
        tell("THE READER", [you(w), w.you.pronouns].filter(Boolean).join(", ") + (w.you.looks ? ". " + w.you.looks : ""))
        tell("WHERE THEY WERE", w.place)
        tell("PLACES", w.places.map((p) => p.name).join("\n"))
        tell("PEOPLE THERE WITH THEM", was.map(there).join("\n") || "Nobody.")
        tell("PEOPLE WHO WERE ON THEIR WAY OR GETTING IN TOUCH", arrivals.map(there).join("\n"))
        tell("KNOWN PEOPLE WHO WERE SOMEWHERE ELSE", w.people.filter((p) => p.status === "alive" && !was.includes(p) && !arrivals.includes(p)).map(known1).join("\n"))
        tell("DEAD", w.people.filter((p) => p.status === "dead").map((p) => p.name).join("\n"))
        tell("THESE THINGS ARE SO", laws(w))
        tell("WHAT THE READER TYPED", t.typed)
        tell("WHICH LOOKED LIKE THIS TO ANYONE THERE", t.outward)
        tell("THE READER DECLARED THIS, SO IT ISN'T WRONG", t.declares.join("\n"))
        tell("WHO WAS ALREADY THERE WHEN THE READER GOT TO " + w.place.toUpperCase(), t.late?.who.map((id) => by(w, id)?.name).join("\n"))
        tell("NOT EVERYBODY KNOWS THIS", secrets(w))
        tell("THE READER HAD ASKED FOR THIS TO HAPPEN", job?.text)
        tell("ONLY THE READER GOT THIS, AND NOBODY THERE KNOWS WHAT IT SAYS", t.post && t.post.from + ": " + t.post.text)
        tell("THE PAGE", t.prose)
      }),
    })
    t.seen = str(data.seen, 6000) || t.outward
    if (t.late) t.late.seen = str(data.seen_from_there, 6000) || t.late.seen
    if (t.post) for (const x of [t.post.text, ...pieces(t.post.text)]) if (x.length > 11) {
      t.seen = t.seen.split(x).join("…")
      if (t.late) t.late.seen = t.late.seen.split(x).join("…")
    }
    // Asked by itself. Among the bookkeeping, it gave the whole thing away.
    if (t.hidden) t.hidden.instead = (await unknown(w, t.hidden.what, [t.seen], config, hooks))[0]?.text ?? t.hidden.instead
    // Finding out goes for everything it's about, on whichever page that happened.
    for (const n of list(data.found_out)) {
      const p = called(w, n)
      const all = w.turns.map((y) => y.hidden).filter((x): x is Hidden => !!x)
      if (p) for (const x of all) if (x.what === all[all.length - 1].what && !x.knows.includes(p.id)) x.told = [...new Set([...(x.told ?? []), p.id])]
    }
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
    const turned: Person[] = []
    const met: Person[] = []
    for (const n of Array.isArray(data.newcomers) ? data.newcomers.slice(0, 5) : []) {
      const name = str(n?.name, 80)
      // Nobody new turns up inside a locked house.
      if (!name || isYou(w, name) || (w.shut && !arrivals.length && !t.impossible && !t.declares.length)) continue
      const known = called(w, name) ?? called(w, n?.already)
      if (known) {
        if (known.status === "alive" && n?.talked === true) turned.push(known)
        // Somebody we'd met without catching their name.
        if (known.called?.toLowerCase() === name.toLowerCase()) {
          t.changes.push(known.name + " is " + known.called)
          known.name = known.called
          delete known.called
        }
        continue
      }
      // A face in the crowd stays one.
      if (n?.talked !== true) continue
      const p = person(w, { name, self: "", now: "" }, w.place)
      p.looks = str(n?.who, 500)
      p.written = w.turns.length - 1
      p.stranger = true
      w.people.push(p)
      met.push(p)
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
    }

    const went = new Map<string, string>()
    const close = new Set<string>()
    for (const n of Array.isArray(data.left) ? data.left : []) {
      const p = called(w, n?.name)
      if (p) {
        went.set(p.id, str(n?.where, 120))
        if (n?.same_building === true) close.add(p.id)
      }
    }
    const listed = [...list(data.here, 30).map((n) => called(w, n)), ...turned].filter((p): p is Person => !!p && p.status === "alive" && !went.has(p.id) && !shut.includes(p.id))
    // Nobody drops out of a room because a list forgot them. They're gone if the page saw them go, or if
    // nothing's been heard of them for a while, and then they're still around to be turned to.
    const quietly = (p: Person) => !w.shut && !listed.includes(p) && w.turns.length > 2 && w.turns.slice(-2).every((x) => x.witnesses.includes(p.id) && !x.acts.some((a) => a.who === p.id) && !names(x.prose.toLowerCase(), p.name.toLowerCase()))
    const drifted = moved ? [] : was.filter(quietly)
    const stayed = moved ? [] : was.filter((p) => p.status === "alive" && !went.has(p.id) && !drifted.includes(p))
    const now = [...new Set([...stayed, ...listed])]
    for (const p of was)
      if (!now.includes(p) && p.status === "alive") {
        p.where = went.has(p.id) ? went.get(p.id) || "Gone from " + old : old
        p.near = close.has(p.id) ? old : undefined
        if (!drifted.includes(p)) t.changes.push(p.name + " isn't with you")
      }
    for (const p of now) {
      if (!was.includes(p) && !t.changes.includes("Met " + p.name)) t.changes.push(p.name + " is here")
      p.where = w.place
    }
    // A voice on the phone isn't in the house.
    for (const p of met) if (!now.includes(p)) p.where = "Somewhere else"
    w.here = now.map((p) => p.id)
    t.witnesses = [...new Set([...was.map((p) => p.id), ...w.here, ...arrivals.filter((p) => went.has(p.id)).map((p) => p.id)])]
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
    p.hoped = false
    p.put = undefined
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

  /** Behind the counter at the bakery is at the bakery. */
  const spot = (w: World, where: string) => {
    const bare = (n: string) => (n.toLowerCase().startsWith("the ") ? n.slice(4) : n).toLowerCase()
    return w.places.find((x) => names(where.toLowerCase(), bare(x.name)))?.name ?? where.slice(0, 120)
  }

  /** Some hours of somebody's own life, with nobody watching. */
  async function alone(w: World, p: Person, minutes: number, config: Config, hooks: Hooks) {
    p.busy = undefined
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
    if (!w.here.includes(p.id)) {
      const now = spot(w, str(data.where, 300))
      if (now && now !== p.where) p.near = undefined
      p.where = now || p.where
    }
    for (const o of Array.isArray(data.others) ? data.others.slice(0, 4) : []) {
      const q = called(w, o?.name)
      const what = str(o?.what, 700)
      if (q && q !== p && q.status === "alive" && what && !w.here.includes(q.id)) q.diary.push({ at: w.clock, text: what })
    }
    const word = str(data.to_reader, 900)
    if (word && !w.here.includes(p.id) && w.pace !== "quiet" && !w.coming.length) {
      const sent = str(data.their_words, 900)
      const c: Coming = { who: p.id, what: word, ...(sent ? { words: sent } : {}), inPerson: data.in_person === true, ...soon(w, data.after_minutes) }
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
        tell("LATELY", w.turns.slice(-6).map((t) => saw(t)).join("\n\n"))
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

  async function meet(w: World, p: Person, config: Config, hooks: Hooks, now = "") {
    const got = await ask(w, config, hooks, {
      model: config.people,
      system: words.sketch,
      shape: words.sketchShape,
      heat: 0.9,
      wait: 20000,
      max: 1600,
      user: letter((tell) => {
        tell("THE WORLD", w.common || w.premise)
        tell("THESE THINGS ARE SO", laws(w))
        tell("THEM", p.name + ". " + p.looks)
        tell("WHERE THEY ARE", place(w))
        // Only what they were there for. Shown the page before that, they'd be made out of whoever was on it.
        tell("WHAT THEY'VE BEEN PART OF", [...w.turns.slice(-4).filter((t) => t.witnesses.includes(p.id)).map((t) => saw(t, p)), now].filter(Boolean).join("\n\n"))
        if (p.stranger) tell("NAMES THAT ARE TAKEN, BY PEOPLE THEY DON'T KNOW", w.people.filter((q) => q !== p).map(both).join("\n"))
        else tell("OTHER PEOPLE AROUND HERE", w.people.filter((q) => q !== p).map((q) => both(q) + ". " + q.looks).join("\n"))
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
    if (w.pace !== "quiet" && n - w.weathered >= (w.pace === "eventful" ? 5 : 9) && !w.coming.length) jobs.push(around(w, config, hooks))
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

/** Only what somebody felt about it, put as if it were something they'd done. */
const moody = (w: World, what: string, thought: string) => {
  const mine = wordsOf(what).filter((x) => x.length > 3 && !wordsOf(w.you.name).includes(x))
  return mine.length > 0 && mine.length < 4 && mine.every((x) => wordsOf(thought).includes(x))
}

/** Stories saved before something was added don't have it yet. */
function whole(w: World): World {
  w.dropped ??= []
  // A mood used to be put down as a secret, and then nobody could ever notice it.
  for (const t of w.turns) if (t.hidden && moody(w, t.hidden.what, t.thought)) delete t.hidden
  // Anybody the player had walked out on used to be put down as outside wherever the player went next.
  for (const p of w.people) {
    const was = p.where.startsWith("Outside ") && p.where.includes(", cut off from ") && w.turns.findLast((t) => t.witnesses.includes(p.id))?.place
    if (was && !p.where.startsWith("Outside " + was + ",")) p.where = was
  }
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
