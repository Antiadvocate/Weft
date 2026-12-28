// Bringing a story over from the first Weft.
//
// What it wrote about people comes across: who they are, what happened to them, what happened.
// What it calculated about them doesn't: the dials, and the speech patterns that were mostly
// instructions about sentence length and are why everybody ended up sounding alike.

import { cut, str } from "./text"
import type { Page, Turn, World } from "./types"
import { blank, person } from "./world"

const say = (x: unknown): string =>
  Array.isArray(x)
    ? x.map((v) => (typeof v === "string" ? v : str(v?.content ?? v?.text ?? v?.trait ?? v?.label ?? v?.belief))).filter(Boolean).join(". ")
    : x && typeof x === "object"
      ? Object.entries(x).map(([k, v]) => k + ": " + str(v)).join(". ")
      : str(x)
const line = (label: string, body: string) => (body ? label + body + (body.endsWith(".") ? "" : ".") : "")
const join = (...s: string[]) => s.filter(Boolean).join("\n")

function clockOf(s: unknown): number | undefined {
  // "Day 5, 14:30", or whatever it was. Take the numbers in the order they come.
  const n: number[] = []
  let digits = ""
  for (const c of str(s, 60) + " ") {
    if (c >= "0" && c <= "9") digits += c
    else if (digits) {
      n.push(Number(digits))
      digits = ""
    }
  }
  if (n.length >= 3 && n[0] < 5000 && n[1] < 24 && n[2] < 60) return (Math.max(1, n[0]) - 1) * 1440 + n[1] * 60 + n[2]
}

export const isOlder = (raw: any) => !!raw && typeof raw === "object" && !!raw.characters && !!raw.world_bible && !!raw.world

export function bringOver(raw: any): World {
  if (!isOlder(raw)) throw Error("This isn't a story Weft knows how to read.")
  const w = blank()
  const b = raw.world_bible
  const chars: any[] = Object.values(raw.characters)
  const player = raw.characters.char_player ?? chars.find((c) => c.is_player) ?? {}
  w.name = str(raw.name ?? b.name, 80) || "An older story"
  w.common = cut(
    join(
      line("", str(b.era)),
      line("", str(b.technology_level)),
      line("", str(b.climate_and_geography)),
      line("", str(b.cultures_and_languages)),
      line("Money and dates: ", str(b.calendar_and_currency)),
    ),
    3000,
  )
  w.premise = cut(
    join(
      w.common,
      line("How the impossible works here: ", str(b.magic_rules)),
      line("", str(b.political_situation)),
      line("What this story is: ", str(b.tone)),
      line("", str(b.narrator_direction)),
      line("Where it might go: ", str(b.destination)),
    ),
    5000,
  )
  if (str(b.absent)) w.truths.push({ text: str(b.absent), open: false })
  for (const c of Array.isArray(raw.world.canon) ? raw.world.canon : []) {
    const text = str(typeof c === "string" ? c : (c?.text ?? c?.content ?? c?.title), 500)
    if (text) w.truths.push({ text, open: true })
  }
  for (const r of Array.isArray(raw.retcons) ? raw.retcons : []) {
    const text = str(typeof r === "string" ? r : (r?.text ?? r?.statement), 400)
    if (text) w.truths.push({ text: "This is not so and never was: " + text, open: false })
  }
  w.you = {
    name: str(player.name, 80),
    looks: str(player.appearance_facts, 900),
    known: "",
    secret: cut(join(str(player.background), line("", say(player.core_traits))), 1500),
  }
  w.clock = clockOf(raw.world.current_time) ?? w.clock
  const places: Record<string, any> = raw.world.places ?? {}
  w.places = Object.values(places).map((p: any) => ({ name: str(p.name, 120), look: str(p.description_facts ?? p.identity, 500) })).filter((p) => p.name)
  w.place = str(places[raw.world.player_location]?.name, 120) || w.places[0]?.name || "Here"

  const ids: Record<string, string> = {}
  const edges: any[] = Array.isArray(raw.world.edges) ? raw.world.edges : []
  for (const c of chars) {
    if (c === player || !str(c.name)) continue
    const where = str(places[c.location]?.name, 120)
    const p = person(w, { name: c.name, age: c.age, pronouns: c.pronouns, looks: c.appearance_facts }, where || "somewhere else")
    p.self = cut(
      join(
        str(c.background),
        line("", say(c.core_traits)),
        line("Cares about: ", say(c.values)),
        line("Good at: ", say(c.skills)),
        line("", say(c.texture)),
        line("Likes, privately: ", say(c.private_preferences ?? c.preferences)),
        line("Has become: ", say(raw.traits?.[c.character_id])),
      ),
      4000,
    ) || c.name + "."
    const mine = edges.filter((e) => e.from === c.character_id)
    p.now = cut(
      join(
        line("What I'm after: ", str(c.current_goal)),
        ...mine.map((e) => {
          const who = e.to === "char_player" ? w.you.name : str(raw.characters[e.to]?.name)
          return line(who + ": ", join(say(e.roles), str(e.notes)).split("\n").join(". "))
        }),
      ),
      2400,
    )
    const bank = raw.memory?.[c.character_id] ?? {}
    p.diary = (Array.isArray(bank.episodic) ? bank.episodic : [])
      .filter((m: any) => str(m?.full_content ?? m?.content))
      .map((m: any): Page & { order: number } => ({
        order: Number(m.event_turn ?? m.turn) || 0,
        at: 0,
        text: join(str(m.when_label) && "(" + str(m.when_label) + ")", str(m.full_content ?? m.content, 1200)).split("\n").join(" "),
      }))
      .sort((a: any, z: any) => a.order - z.order)
      .map((m: any) => ({ at: 0, text: m.text }))
    p.status = c.status === "dead" ? "dead" : c.status === "gone" || c.status === "left" ? "away" : "alive"
    ids[c.character_id] = p.id
    w.people.push(p)
    if (p.status === "alive" && c.location && c.location === raw.world.player_location) {
      w.here.push(p.id)
      p.where = w.place
    }
  }

  const history: any[] = Array.isArray(raw.history) ? raw.history : []
  for (const c of Array.isArray(raw.chapters) ? raw.chapters : []) {
    const text = str(c?.summary ?? c?.text, 1500)
    if (text) w.chapters.push({ upto: 0, text })
  }
  const recent = history.slice(-10)
  const before = history.slice(0, -recent.length).map((t) => str(t.summary, 500)).filter(Boolean)
  // Older saves summarised every turn. Without chapters those are the only account of what happened.
  if (!w.chapters.length) for (let i = 0; i < before.length; i += 12) w.chapters.push({ upto: 0, text: before.slice(i, i + 12).join(" ") })
  for (const t of recent) {
    const prose = str(t.narrator_prose ?? t.prose, 8000)
    const seen = str(t.summary, 1500)
    if (!prose && !seen) continue
    const turn: Turn = {
      typed: str(t.player_action, 4000),
      outward: "",
      thought: "",
      declares: [],
      prose: prose || seen,
      seen: seen || prose,
      witnesses: (Array.isArray(t.present) ? t.present : []).map((x: string) => ids[x]).filter(Boolean),
      acts: [],
      clock: w.clock,
      place: w.place,
      changes: [],
      settled: true,
    }
    w.turns.push(turn)
  }
  if (!w.turns.length) w.turns.push({ typed: "", outward: "", thought: "", declares: [], prose: w.place + ".", seen: "", witnesses: [...w.here], acts: [], clock: w.clock, place: w.place, changes: [], settled: true })
  for (const p of w.people) {
    p.written = w.turns.length
    p.lived = w.clock
    p.livedTurn = w.turns.length
  }
  for (const c of w.chapters) c.upto = 0
  return w
}
