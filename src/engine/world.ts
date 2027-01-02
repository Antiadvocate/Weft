import { fresh, names, str } from "./text"
import type { Person, Turn, World } from "./types"

export const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x))
const pad = (n: number) => String(n).padStart(2, "0")
export const day = (clock: number) => Math.floor(clock / 1440) + 1
export const hour = (clock: number) => pad(Math.floor(clock / 60) % 24) + ":" + pad(clock % 60)
export const when = (clock: number) => "Day " + day(clock) + ", " + hour(clock)
export function span(minutes: number): string {
  if (minutes < 90) return Math.max(1, Math.round(minutes)) + (Math.round(minutes) === 1 ? " minute" : " minutes")
  if (minutes < 36 * 60) return Math.round(minutes / 60) + " hours"
  return Math.round(minutes / 1440) + " days"
}

export const by = (w: World, id: string) => w.people.find((p) => p.id === id)
export const present = (w: World) => w.here.map((id) => by(w, id)).filter((p): p is Person => !!p && p.status === "alive")
export const last = (w: World): Turn | undefined => w.turns[w.turns.length - 1]

/**
 * What a stretch of the story was, to one person. Everything anybody's told about the past goes through
 * here, so there's only one answer to who knows what. Nobody in particular is somebody who doesn't know.
 */
export const saw = (t: Turn, p?: Person): string => (t.hidden && !(p && t.hidden.knows.includes(p.id)) ? t.hidden.instead : p && t.late?.who.includes(p.id) ? t.late.seen : t.seen)

/** Find somebody by the name a model used: whole name, then a first name only one person has. */
export function called(w: World, name: string): Person | undefined {
  const n = str(name, 100).toLowerCase()
  if (!n) return
  const whole = w.people.find((p) => p.name.toLowerCase() === n || p.id === n) ?? w.people.find((p) => p.called?.toLowerCase() === n)
  if (whole) return whole
  const part = w.people.filter((p) => names(p.name.toLowerCase(), n) || names(n, p.name.toLowerCase()))
  return part.length === 1 ? part[0] : undefined
}
export const isYou = (w: World, name: string) => {
  const n = str(name, 100).toLowerCase()
  return !n || n === "you" || n === "the reader" || n === w.you.name.toLowerCase() || names(w.you.name.toLowerCase(), n)
}

export function newId(w: World, prefix: string) {
  w.serial++
  return prefix + w.serial
}

export function person(w: World, raw: any, where: string): Person {
  return {
    id: newId(w, "p"),
    name: str(raw.name, 80) || "Somebody",
    age: Number.isFinite(raw.age) ? Math.max(0, Math.min(5000, Math.round(raw.age))) : 30,
    pronouns: str(raw.pronouns, 30) || "they/them",
    looks: str(raw.looks, 900),
    self: fresh(str(raw.self, 4000)),
    voice: fresh(str(raw.voice, 1200)),
    now: str(raw.now, 2400),
    diary: [],
    where: str(raw.where, 120) || where,
    marks: [],
    status: "alive",
    written: w.turns.length,
    lived: w.clock,
    livedTurn: w.turns.length,
  }
}

export function blank(): World {
  return {
    v: 3,
    id: "save_v3_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    revision: 0,
    updated: Date.now(),
    name: "Untitled",
    premise: "",
    common: "",
    tongue: "",
    truths: [],
    wishes: [],
    you: { name: "", looks: "", known: "", secret: "" },
    style: "Second person, present tense.",
    pace: "ordinary",
    clock: 9 * 60,
    place: "",
    places: [],
    here: [],
    people: [],
    chapters: [],
    coming: [],
    dropped: [],
    turns: [],
    spent: 0,
    weathered: 0,
    serial: 0,
  }
}

// ---- undo. The state is small and the turns are the only long part, so a turn keeps what it
// needs to be taken back: everything but the turns, which are only ever appended to.
const KEEP = 12
export function mark(w: World): string {
  const { turns: _, ...rest } = w
  return JSON.stringify(rest)
}
export function trim(w: World) {
  const old = w.turns[w.turns.length - 1 - KEEP]
  if (old) delete old.before
}
export function back(w: World): World {
  const t = last(w)
  if (!t?.before) throw Error("This is as far back as it goes.")
  const rest = JSON.parse(t.before)
  const turns = copy(w.turns.slice(0, -1))
  for (const x of t.wiped ?? []) Object.assign(turns[x.n], { hidden: x.hidden, word: x.word })
  return { ...rest, turns, revision: w.revision + 1, spent: w.spent, updated: Date.now() }
}

/** Take somebody out of the story altogether, including out of what other people remember. */
export function erase(prev: World, id: string): World {
  const w = copy(prev)
  const p = by(w, id)
  if (!p) return w
  const first = p.name.split(" ")[0]
  const about = (s: string) => names(s, p.name) || names(s, first)
  w.people = w.people.filter((q) => q !== p)
  w.here = w.here.filter((x) => x !== id)
  w.coming = w.coming.filter((c) => c.who !== id && !about(c.what))
  w.wishes = w.wishes.filter((x) => x.who !== id)
  w.chapters = w.chapters.map((c) => ({ ...c, text: without(c.text, about) }))
  for (const q of w.people) {
    q.diary = q.diary.map((e) => ({ ...e, text: without(e.text, about) })).filter((e) => e.text)
    q.now = without(q.now, about)
  }
  for (const t of w.turns) {
    t.acts = t.acts.filter((a) => a.who !== id)
    t.seen = without(t.seen, about)
    if (t.hidden) t.hidden.instead = without(t.hidden.instead, about)
    delete t.before
  }
  w.truths.push({ text: "There is nobody called " + p.name + " in this story and there never was.", open: true })
  return w
}
export function without(s: string, about: (s: string) => boolean): string {
  const out: string[] = []
  let from = 0
  for (let i = 0; i < s.length; i++) {
    const end = i === s.length - 1 || s[i] === "\n" || ((s[i] === "." || s[i] === "!" || s[i] === "?") && s[i + 1] === " ")
    if (!end) continue
    const one = s.slice(from, i + 1)
    if (!about(one)) out.push(one)
    from = i + 1
  }
  return out.join("").trim()
}
