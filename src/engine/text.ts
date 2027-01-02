// Handling text as text. No regular expressions live in this project: what something
// means is a model's to judge, and everything else is a walk over characters.

export const str = (x: unknown, max = 4000): string => {
  if (typeof x !== "string") return ""
  const s = x.trim()
  return s.length > max ? cut(s, max) : s
}

/** Shorten at a sentence or a word. Half a sentence saved as a fact is worse than none. */
export function cut(s: string, max: number): string {
  if (s.length <= max) return s
  const head = s.slice(0, max)
  const stop = Math.max(head.lastIndexOf(". "), head.lastIndexOf("? "), head.lastIndexOf("! "), head.lastIndexOf("\n"))
  if (stop > max / 2) return head.slice(0, stop + 1).trim()
  const space = head.lastIndexOf(" ")
  return head.slice(0, space > 0 ? space : max).trim()
}

export const list = (x: unknown, max = 12): string[] =>
  // One thing on its own sometimes comes without its list.
  (Array.isArray(x) ? x : typeof x === "string" ? [x] : []).map((v) => str(v, 600)).filter(Boolean).slice(0, max)

/** What somebody says, without any stage directions they've put in brackets. */
export const aloud = (s: string) => lift(s, "(", ")").rest.split(" ").filter(Boolean).join(" ").trim()

/** Pull out everything between two marks. Returns what's left and what was inside. */
export function lift(s: string, open: string, close: string): { rest: string; inside: string[] } {
  const inside: string[] = []
  let rest = ""
  let i = 0
  while (i < s.length) {
    const a = s.indexOf(open, i)
    const b = a < 0 ? -1 : s.indexOf(close, a + open.length)
    if (b < 0) {
      rest += s.slice(i)
      break
    }
    rest += s.slice(i, a)
    const t = s.slice(a + open.length, b).trim()
    if (t) inside.push(t)
    i = b + close.length
  }
  return { rest: rest.split("  ").join(" ").trim(), inside }
}

/** Read an object out of a reply that may have a fence or a sentence around it. */
export function parse(s: string): any {
  const a = s.indexOf("{")
  const b = s.lastIndexOf("}")
  if (a < 0 || b <= a) throw Error("The model's answer couldn't be read.")
  return JSON.parse(s.slice(a, b + 1))
}

const letters = (c: string) => c.toLowerCase() !== c.toUpperCase() || (c >= "0" && c <= "9")
/** Is this name in this text as a word of its own? May isn't "maybe", and case counts. */
export function names(text: string, name: string): boolean {
  if (!name) return false
  for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1)) {
    const before = text[i - 1] ?? " "
    const after = text[i + name.length] ?? " "
    if (!letters(before) && !letters(after)) return true
  }
  return false
}

/**
 * Speech in pieces small enough to put something between. A piece is a sentence, and very short
 * ones ride with the next, so a long story can be broken up and "Yeah. No." can't.
 */
export function pieces(says: string): string[] {
  const out: string[] = []
  let from = 0
  for (let i = 0; i < says.length; i++) {
    const stop = says[i] === "." || says[i] === "?" || says[i] === "!" || says[i] === "…"
    const ends = i === says.length - 1 || says[i] === "\n" || (stop && says[i + 1] === " ")
    if (!ends || (i < says.length - 1 && i - from < 24)) continue
    let one = says.slice(from, i + 1).trim()
    // A dash used as a paragraph mark between two sentences is typesetting, not speech.
    while (one.startsWith("—") || one.startsWith("–") || one.startsWith("- ")) one = one.slice(1).trim()
    if (one) out.push(one)
    from = i + 1
  }
  return out
}

/** One character for one character, so positions still line up. */
const level = (s: string) => {
  let out = ""
  for (const c of s) out += c === "’" || c === "‘" ? "'" : c === "“" || c === "”" ? '"' : c.length > 1 ? "  " : c
  return out
}

/** Where each quotation on a page starts and ends. One that never closes stops with its paragraph. */
function quoted(page: string): { from: number; to: number; shut: boolean }[] {
  const out: { from: number; to: number; shut: boolean }[] = []
  let from = -1
  for (let i = 0; i < page.length; i++) {
    if (from >= 0 && page[i] === "\n") {
      out.push({ from, to: i, shut: false })
      from = -1
    } else if (from < 0 ? page[i] === '"' || page[i] === "“" : page[i] === '"' || page[i] === "”") {
      if (from < 0) from = i
      else {
        out.push({ from, to: i + 1, shut: true })
        from = -1
      }
    }
  }
  if (from >= 0) out.push({ from, to: page.length, shut: false })
  return out
}

const speaking = ["say", "ask", "tell", "answer", "reply", "murmur", "whisper", "add", "call", "shout"]
/** A line the page gives the player that they never typed. */
export function invented(page: string, typed: string): string {
  for (const q of quoted(page)) {
    const next = page.slice(q.to, q.to + 24).trimStart()
    if (!speaking.some((v) => next.startsWith("you " + v))) continue
    let line = page.slice(q.from + 1, q.to - 1)
    if (line.endsWith(",")) line = line.slice(0, -1)
    if (!same(typed, line)) return line
  }
  return ""
}

/** Take the markers out of a stretch and leave the words. */
function bare(s: string) {
  let out = ""
  for (let i = 0; i < s.length; i++) {
    const b = s[i] === "{" ? s.indexOf("}", i) : -1
    if (b > 0) {
      out += " "
      i = b
    } else out += s[i]
  }
  return out
}

const long = (s: string) => plain(s).filter((x) => x.length > 3)
/** Saying over again what's in one of these, near enough word for word. */
export function echoes(line: string, before: string[]): boolean {
  const mine = long(line)
  if (mine.length < 4) return false
  return before.some((b) => {
    const theirs = new Set(long(b))
    return mine.filter((x) => theirs.has(x)).length >= mine.length * 0.7
  })
}

/** Telling what somebody says, near enough in the words they say it in. */
export const repeats = (one: string, says: string) => {
  const mine = long(one)
  const said = new Set(long(says))
  return mine.length >= 4 && mine.filter((x) => said.has(x)).length >= mine.length * 0.5
}

/** Cut at the quotation marks, so every other piece is somebody talking. */
const apart = (page: string) => page.split("“").flatMap((x, i) => (i ? [x.slice(0, x.indexOf("”") < 0 ? x.length : x.indexOf("”") + 1), x.indexOf("”") < 0 ? "" : x.slice(x.indexOf("”") + 1)] : [x]))

/** Whether these words were really copied out of that, give or take the punctuation. */
export const copied = (from: string, words: string) => {
  const want = plain(words).join(" ")
  return !!want && (" " + plain(from).join(" ") + " ").includes(" " + want + " ")
}

const somebody = ["i", "me", "my", "you", "your", "yours", "she", "her", "hers", "he", "him", "his", "they", "them", "their", "we", "us", "our", "somebody", "someone"]
/**
 * A page without the sentences that are on one of the others already, or that have nobody in them and
 * nothing that wasn't there before. What people say is never touched. `cast` is everybody's names, and is
 * only given for a page in English, where who's in a sentence can be told from it.
 */
export function again(page: string, others: string[], cast?: string[]): string {
  const old = others.flatMap((t) => apart(t).filter((_, i) => i % 2 === 0)).flatMap(pieces)
  const people = new Set([...somebody, ...(cast ?? []).flatMap(plain)])
  const empty = (one: string) => !plain(one).some((x) => people.has(x))
  const seen = new Set(cast ? old.flatMap(long) : [])
  const stale = (one: string) => {
    // Half a sentence is the other half of something somebody says.
    const half = !".!?…".includes(one.slice(-1)) || one[0] !== one[0].toUpperCase()
    const mine = cast && !half && empty(one) ? long(one) : []
    return mine.length > 1 && mine.filter((x) => seen.has(x)).length >= mine.length * 0.6
  }
  const left = apart(page)
    .map((x, i) => {
      if (i % 2) return "“" + x
      const kept = pieces(x).reduce((t, one) => (echoes(one, old) || stale(one) ? t.replace(one, "") : t), x)
      return kept
    })
    .join("")
  const tidy = (x: string) => x.split(" ").filter((y, i) => y || !i).join(" ").trim()
  return left.split("\n\n").map(tidy).filter(Boolean).join("\n\n")
}

/** A sentence somebody says, under the name the page calls it by: {Nora 1}, {Nora 2}. */
export interface Line {
  who: string
  n: number
  text: string
  /** It's a message, and whoever sent it isn't there to say it. */
  sent?: boolean
}
const tag = (l: Line) => "{" + l.who + " " + l.n + "}"
/** Which lines a marker means. A name on its own means everything they've got. */
function meant(inside: string, lines: Line[]): Line[] {
  const s = inside.trim().toLowerCase()
  const one = lines.find((l) => (l.who + " " + l.n).toLowerCase() === s)
  return one ? [one] : lines.filter((l) => l.who.toLowerCase() === s)
}

/** A marker the model started and dropped before the end of the paragraph. One line it could mean: that one. */
function finish(page: string, lines: Line[], partial: boolean): string {
  for (let at = page.indexOf("{"); at >= 0; at = page.indexOf("{", at + 1)) {
    const stop = page.indexOf("\n", at)
    if (stop < 0 && partial) break
    const end = stop < 0 ? page.length : stop
    const bit = page.slice(at, end).trimEnd()
    if (bit.includes("}")) continue
    const could = lines.filter((l) => tag(l).startsWith(bit) && !page.includes(tag(l)))
    if (could.length || bit === "{") page = page.slice(0, at) + (could[0] ? tag(could[0]) : "") + page.slice(end)
  }
  return page
}

/**
 * Small models sometimes write a line out as well as, or instead of, putting its marker down.
 * Turn every copy back into the marker, so it's said once and said right. And when the page opens
 * by reading the player's own line back to them, start after that.
 */
export function mend(page: string, lines: Line[], typed: string, partial = false): string {
  page = finish(page, lines, partial)
  for (const l of [...lines].reverse()) {
    // A marker that lost its brackets on the way.
    const name = l.who + " " + l.n
    for (let at = page.indexOf(name); at >= 0; at = page.indexOf(name, at + name.length + 1))
      if (page[at - 1] !== "{" && !letters(page[at - 1] ?? " ") && !letters(page[at + name.length] ?? " ")) page = page.slice(0, at) + tag(l) + page.slice(at + name.length)
    const line = level(l.text)
    if (line.length < 12) continue
    for (let at = level(page).indexOf(line); at >= 0; at = level(page).indexOf(line)) page = page.slice(0, at) + tag(l) + page.slice(at + line.length)
  }
  let out = ""
  let from = 0
  for (const q of quoted(page)) {
    out += page.slice(from, q.from)
    from = q.to
    // Still arriving, so there's no telling yet whose words these are.
    if (partial && !q.shut && q.to === page.length) return out
    const text = page.slice(q.from, q.to)
    const words = bare(text)
    const said = plain(words)
    const whole = lines.filter((l) => text.includes(tag(l)) || (said.length > 2 && same(words, l.text)))
    if (whole.length) {
      out += whole.map(tag).join(" ")
      continue
    }
    // Only the start of a line, or a bit of one: it belongs to whoever this paragraph is about.
    const about = page.slice(page.lastIndexOf("\n", q.from) + 1, (page.indexOf("\n", q.to) + 1 || page.length + 1) - 1)
    const part = lines.filter((l) => said.length > 0 && (said.length > 2 ? same(l.text, words) : (plain(l.text).join(" ") + " ").startsWith(said.join(" ") + " ") && names(about, l.who)))
    const one = part.find((l) => names(about, l.who)) ?? part[0]
    out += one ? tag(one) : q.shut ? "“" + text.slice(1, -1) + "”" : text
  }
  out += page.slice(from)
  if (typed) {
    const end = out.indexOf("\n\n")
    const top = end < 0 ? out : out.slice(0, end)
    const qs = quoted(top)
    const said = qs.map((q) => top.slice(q.from, q.to)).join(" ")
    if (qs.length && !top.includes("{") && same(typed, said) && plain(said).length * 2 >= plain(top).length) out = end < 0 ? "" : out.slice(end).trimStart()
  }
  return out
}

const quotes = "\"“”"
/**
 * Put people's own words where the page left room for them. The page is written with markers
 * standing for lines, so whichever model writes it, what somebody said is what they said.
 * `partial` hides a marker that's still arriving.
 */
/** Whoever, of the people talking on this page, was named last. */
function nearest(out: string, lines: Line[]): string {
  let who = ""
  let at = -1
  for (const l of lines) {
    const i = out.toLowerCase().lastIndexOf(l.who.toLowerCase())
    if (i > at) {
      at = i
      who = l.who
    }
  }
  return who
}

/** Somebody known by a description needs an article in front of it at the start of a sentence. */
export const titled = (name: string) => (name.startsWith("the ") ? "T" + name.slice(1) : name[0] && name[0] === name[0].toLowerCase() && name[0] !== name[0].toUpperCase() ? "The " + name : name)

export function weave(page: string, lines: Line[], partial = false): { text: string; used: Set<Line> } {
  const used = new Set<Line>()
  let out = ""
  let who = "" // whose run of speech this is, while one's open
  let i = 0
  const shut = (next: string) => {
    if (!who) return
    const says = next.trimStart().startsWith(who + " says")
    who = ""
    // "It's late." she says. Turn the stop into a comma when the sentence carries on.
    const c = next.trimStart()[0]
    if (c && (says || (c.toLowerCase() === c && c.toUpperCase() !== c)) && !next.startsWith("\n") && out.endsWith(".") && !out.endsWith("..")) out = out.slice(0, -1) + ","
    out += "”"
  }
  while (i < page.length) {
    if (page[i] !== "{") {
      // A closing bracket that never opened is the model's slip and nobody's punctuation.
      if (page[i] !== "}") out += page[i]
      i++
      continue
    }
    const b = page.indexOf("}", i)
    if (b < 0) {
      if (partial) break
      i++
      continue
    }
    const mark = page.slice(i + 1, b)
    const known = meant(mark, lines)
    const said = known.filter((l) => !used.has(l))
    // A marker with the wrong number on it, or none of the name, is still somebody about to speak.
    if (!known.length) {
      const next = lines.find((l) => !used.has(l) && (names(mark.toLowerCase(), l.who.toLowerCase()) || (mark.toLowerCase() === mark.toUpperCase() && lines.every((x) => x.who === l.who))))
      if (next) said.push(next)
    }
    i = b + 1
    for (const l of said) {
      used.add(l)
      if (who === l.who) out = out.trimEnd() + " " + l.text
      else {
        if (who) {
          shut("")
          out = out.trimEnd() + "\n\n"
        }
        // The model may have put its own quotation marks round the marker.
        if (out && quotes.includes(out.slice(-1)) && (out.length < 2 || " \n".includes(out[out.length - 2]))) out = out.slice(0, -1)
        // Nora {Nora 1}, or She says {Nora 1}. Finish the sentence that leads into it.
        const lead = out.slice(out.lastIndexOf("\n") + 1).trimEnd()
        if (lead && letters(lead.slice(-1))) {
          const word = lead.slice(lead.lastIndexOf(" ") + 1)
          out = out.trimEnd() + (word[0] !== word[0].toLowerCase() ? " says, " : ", ")
        }
        // A line with nobody's name near it could be anybody's, so say whose it is.
        else if (!lead && lines.some((x) => x.who !== l.who)) {
          const from = page.lastIndexOf("\n", b) + 1
          const to = page.indexOf("\n", b)
          const whole = to >= 0 || !partial
          const about = bare(page.slice(from, to < 0 ? page.length : to))
          if (whole && !names(about, l.who) && !names(about, l.who.split(" ")[0]) && nearest(out, lines) !== l.who) out += l.sent ? "There's a message from " + l.who + ": " : titled(l.who) + " says, "
        }
        out += "“" + l.text
        who = l.who
      }
    }
    while (who && page[i] && quotes.includes(page[i])) i++
    // Nothing but space before the same person's next line means it's the same breath.
    let j = i
    while (page[j] === " " || page[j] === "\n" || (page[j] && quotes.includes(page[j]) && page[j + 1] === "{")) j++
    if (who && page[j] === "{") {
      const e = page.indexOf("}", j)
      if (e < 0 && partial) break
      const next = e < 0 ? [] : meant(page.slice(j + 1, e), lines)
      if (next.length && (next[0].who === who || !page.slice(i, j).includes("\n"))) {
        i = j
        continue
      }
    }
    if (j >= page.length && partial) break
    shut(page.slice(i))
  }
  if (who) out += "”"
  return { text: out.split("\n").map((x) => x.trim()).filter(Boolean).join("\n\n"), used }
}

const plain = (s: string) => {
  let out = ""
  for (const c of s.toLowerCase()) out += letters(c) ? c : " "
  return out.split(" ").filter(Boolean)
}
export { plain as wordsOf }
/** Whether nearly all of these words are in that text. For "did they type this?", not for meaning. */
export function same(text: string, words: string): boolean {
  const have = new Set(plain(text))
  const want = plain(words)
  return want.length > 0 && want.filter((x) => have.has(x)).length / want.length >= 0.7
}

/**
 * Things language models write whoever's talking and whatever's going on. Asking a model not to say
 * them puts them in its head, so nothing in the prompts mentions them and they're taken out here.
 */
const worn = [
  "goes quiet", "gets quiet", "get quiet", "gets very quiet", "go quiet", "going quiet", "went quiet", "gone quiet", "goes very quiet", "goes still", "goes very still", "went still", "gone still", "gone very still", "goes completely still",
  "not nothing", "isn't nothing", "load-bearing", "load bearing", "doing a lot of work", "doing a lot of heavy lifting", "doing the heavy lifting",
  "lets that sit", "lets that land", "let that sit", "let that land", "lets the silence", "lets it hang", "hangs in the air", "hangs between you",
  "something shifts", "something in her shifts", "something in his shifts", "something in their", "something like recognition", "something unreadable",
  "breath she didn't know", "breath he didn't know", "breath they didn't know", "breath you didn't know", "breath she hadn't", "breath he hadn't",
  "jaw works", "jaw tightens", "not unkindly", "not unkind", "doesn't reach her eyes", "doesn't reach his eyes", "isn't a question", "not a question", "that's a new one on me",
]
const built = ["wall", "beam", "post", "pillar", "column", "joist", "timber", "girder"]

function stale(sentence: string): boolean {
  const s = level(sentence)
  return worn.some((x) => s.includes(x) && !(x.startsWith("load") && built.some((b) => s.includes(b))))
}

/** The same words without the sentences that lean on one of those. If that's all there was, it stays. */
export function fresh(text: string): string {
  let out = ""
  let from = 0
  let depth = 0
  const take = (to: number) => {
    const bit = text.slice(from, to)
    from = to
    // Never lose a marker or half a quotation along with it.
    const whole = !bit.includes("{") && !bit.includes("}") && !bit.includes('"') && !bit.includes("“") && !bit.includes("”")
    if (!whole || !stale(bit)) return void (out += bit)
    // Keep the paragraph break it stood in front of.
    if (bit.endsWith("\n")) out = out.trimEnd() + bit.slice(bit.trimEnd().length)
  }
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") depth++
    if (text[i] === "}") depth = Math.max(0, depth - 1)
    if (depth && text[i] !== "\n") continue
    if (text[i] === "\n") {
      depth = 0
      while (text[i + 1] === "\n") i++
      take(i + 1)
    } else if (".!?…".includes(text[i]) && text[i + 1] === " ") {
      while (text[i + 1] === " ") i++
      take(i + 1)
    }
  }
  take(text.length)
  return out.trim() ? out.trim() : text
}
