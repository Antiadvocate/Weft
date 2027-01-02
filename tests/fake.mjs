// A stand-in for the models. Every call Weft makes opens differently, so the opening says which it is.
export const jobs = {
  read: "Somebody is playing a story",
  mind: "You're going to be one person",
  sayso: "Somebody's writing a story together",
  hopes: "Here's one person. Say what",
  talk: "Somebody is about to say something out loud",
  sore: "Somebody's playing a character in a story, and you say how",
  later: "Somebody's playing a character in a story and has just",
  sense: "Somebody in a story is about to say something",
  narrate: "You write the page of a story",
  settle: "You're given one page",
  remember: "You're one person, looking back",
  live: "You're one person getting on",
  weather: "You look after everything",
  killed: "The reader of a story has just killed somebody. Going",
  death: "The reader of a story has just killed somebody. You're",
  divide: "The reader of a story has just moved",
  keep: "Someone playing a story has just typed a move",
  cross: "Somebody or something is about",
  sketch: "Somebody has just walked in",
  forge: "Somebody wants a world",
  chapter: "You're given what happened in a stretch",
  ask: "You're one person from a story",
  rules: "Somebody has made a world",
  check: "You hold something written",
  heard: "Somebody asked for a world",
  picture: "A painter is going to paint",
  fix: "Something's been written",
  lose: "Some people in a story",
}
export const jobOf = (system) => Object.keys(jobs).find((k) => system.startsWith(jobs[k])) ?? "?"

const base = {
  read: { outward: "Ada says “Morning.”", thought: "", to: ["Bea"], declares: [], minutes: 0, until_hour: -1, kills: false, raises: [], drop: "", impossible: false, stirs: [], strangers: [], secret: { what: "", knows: [], aimed_at: [], others: "", past: false }, divides: false, to_the_game: "" },
  mind: { notices: "", thinks: "BEA PRIVATE", does: "Bea puts the kettle on.", says: "Morning. You're up early for once.", leaves: false },
  sore: { shows: "", upset: false, with: "", over: "", made_up: false, owned: "" },
  later: { way: "", skips: false, minutes: 0, until_hour: -1, until_minute: 0 },
  sense: { taken_as: "", makes_sense: true, is_what_they_meant: true },
  sayso: { mentions: [] },
  hopes: { small: "a dance", close: "", big: "", doing: "" },
  settle: {
    seen: "Ada said good morning and Bea said she was up early.",
    seen_from_there: "",
    found_out: [],
    minutes: 2,
    place: "The Kitchen",
    place_look: "",
    here: ["Bea"],
    newcomers: [],
    named: [],
    left: [],
    dead: [],
    marked: [],
    asked_for_happened: false,
    put_in_mouth: "",
    up_and_talking: [],
    word: "",
  },
  remember: { entry: "Ada was up early.", now: "Fine." },
  live: { did: "I went to work.", where: "The Yard", now: "Tired.", others: [], to_reader: "", their_words: "", in_person: false, after_minutes: 30 },
  rules: { questions: [{ rule: 0, question: "Is there a dragon in it?", nothing_to_ask: false, private: false }, { rule: 0, question: "PRIVATE QUESTION?", nothing_to_ask: false, private: true }], for_kids: "FOR KIDS" },
  check: { quote: "", why: "", yes: false },
  heard: { language: "English", player: "Ada", pronouns: "she/her", twisted: [], extra: [] },
  fix: {},
  lose: { in_it: false, again: "" },
  weather: { happens: "The bins get collected.", after_minutes: 10 },
  killed: { killed: [{ words: "Bea", how: "by name" }] },
  death: { words: "", others: "", is_them: true },
  divide: { way: "", place: "The Kitchen", with_them: ["Bea"], cut_off: [], closed: false, once_there: "" },
  keep: { step_by_step: "", lasting: [], over: [] },
  cross: { way: "", happens: "reaches them", noticed: "" },
  sketch: { name: "x", age: 40, pronouns: "he/him", looks: "Tall.", self: "Drives a van.", voice: "Plain.", now: "Late." },
  forge: {
    name: "Mornings",
    premise: "A house. THE SECRET IS THE LETTER.",
    common: "It's a small town.",
    laws: [],
    tongue: "Plain modern English.",
    you: { name: "Ada", pronouns: "she/her", pull: "", looks: "Red coat", known: "Lives here", secret: "Won the lottery" },
    style: "Second person, present tense.",
    start: "The Kitchen",
    places: [{ name: "The Kitchen", look: "Small." }, { name: "The Yard", look: "Boats." }],
    people: [
      { name: "Bea", age: 41, pronouns: "she/her", looks: "Grey plait", self: "Fixes boats.", voice: "Chatty.", now: "Hungry.", where: "The Kitchen", here: true },
      { name: "Cal", age: 30, pronouns: "he/him", looks: "Beard", self: "Paints signs.", voice: "Mumbles.", now: "Broke.", where: "The Yard", here: false },
      { name: "Ada", age: 38, pronouns: "she/her", looks: "", self: "", voice: "", now: "", where: "The Kitchen", here: true },
    ],
    hour: 8,
    opening: "Bea is at the stove.",
  },
}
const text = { picture: "A small kitchen.", narrate: "Bea puts the kettle on. {Bea 1} {Bea 2}", chapter: "Things happened.", ask: "Honestly, I'm hungry." }

/** `twist` changes an answer for one kind of call: an object to merge in, a string, or a function. */
export function answer(system, user, twist = {}) {
  const job = jobOf(system)
  const t = typeof twist[job] === "function" ? twist[job](user) : twist[job]
  // These say exactly what they're after, so a test can give somebody their words by way of `mind`.
  if (job === "mind") {
    const { says, ...rest } = { ...base.mind, ...t }
    return JSON.stringify({ wants: says, length: "one sentence", feeling: "a friend", busy: "scraping a pan", ...rest })
  }
  if (job === "talk") return JSON.stringify({ says: user.split(" IS AFTER\n")[1].split("\n\nHOW MUCH ")[0].split("\n\nWHO IT'S TO")[0], ...t })
  if (job in text) return t ?? text[job]
  return JSON.stringify({ ...base[job], ...t })
}
