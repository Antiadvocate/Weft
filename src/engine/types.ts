// What Weft keeps. Everything that means something is a sentence somebody wrote.
// The only numbers are clocks and counters, because those are the only things code can judge.

export interface Page {
  at: number
  text: string
}

export interface Person {
  id: string
  name: string
  /** Their real name, while the player only knows them as the woman with the stool. */
  called?: string
  age: number
  pronouns: string
  /** What anyone in the room can see. The narrator gets this and nothing else about them. */
  looks: string
  /** Who they are. The player and the forge write this. The engine never does. */
  self: string
  /** How they talk, described, never quoted. A sample line is a thing to copy. */
  voice: string
  /** They'd never met the player before the story did, and aren't handed a name nobody gave them. */
  stranger?: boolean
  /** What they're in the middle of, whoever's watching. Carried from one page to the next while they're in the same place. */
  busy?: string
  /** What the player last wrote about them, and the page it was on. It holds for a while without being said again. */
  put?: { text: string; turn: number }
  /** What the player's upset with them about. Stays till the player's over it. */
  rift?: string
  /** In another room of this place, where they'd hear if they were called. */
  near?: string
  /** They've said what they did, and that they're sorry. */
  owned?: boolean
  /** What they're after for themselves, out of what they like and who they are. Renewed after each scene. */
  hopes?: string[]
  hoped?: boolean
  /** How things are with them at the moment, in their own words, rewritten by them. */
  now: string
  /** What they have lived through since the story began. Only ever added to. */
  diary: Page[]
  /** Where they are when they aren't in the scene. */
  where: string
  /** Lasting things that happened to their body or their belongings. */
  marks: string[]
  status: "alive" | "dead" | "away"
  /** Turns before this one are already in the diary. */
  written: number
  /** Clock and turn when they last had some time of their own offstage. */
  lived: number
  livedTurn: number
}

export interface Wish {
  id: string
  text: string
  /** next: it happens now. slowly: it works its way in. always: it stays true. */
  kind: "next" | "slowly" | "always"
  /** Whose business it is. Empty means the world's. */
  who?: string
  done?: number
}

export interface Act {
  who: string
  does: string
  says: string
  /** Private. Never sent to the narrator or to anybody else. */
  thinks: string
  /** What they were saying it for. Theirs as well, so they can say what they meant if somebody asks. */
  wants?: string
  /** What they're getting on with by the end of it, whoever's there. */
  busy?: string
  leaves?: boolean
}

export interface Coming {
  /** On the clock, or after this many turns, whichever is first. Talk hardly moves a clock. */
  due: number
  dueTurn: number
  who: string
  what: string
  /** A message, word for word. */
  words?: string
  /** They've said they're coming, so there's nothing left but for them to get here. */
  told?: boolean
  inPerson: boolean
  /** Whether it can get past what the player's put up, worked out beforehand, and what that went by. */
  met?: { of: string; stopped?: { dies: boolean; noticed: string } }
}

export interface Catch {
  quote: string
  why: string
  /** The question it came from, while it's being put right. */
  asked?: string
}

/** Something that happened that not everybody there knows about. */
export interface Hidden {
  what: string
  /** Who knows it. Anybody who isn't here doesn't. */
  knows: string[]
  /** The same stretch as it went for everybody else. */
  instead: string
  /** Who's been told since. */
  told?: string[]
}

export interface Turn {
  typed: string
  /** The part of what was typed that somebody in the room could see or hear. */
  outward: string
  /** The part they couldn't. */
  thought: string
  /** Things the player simply made true. */
  declares: string[]
  prose: string
  /** What happened, as anyone standing there would tell it. This is what people remember. */
  seen: string
  hidden?: Hidden
  /** Who the player walked in on, and as much of this page as went on in front of them. */
  late?: { who: string[]; seen: string }
  /** Earlier pages this one made people forget, as they were before, so it can be taken back. */
  wiped?: { n: number; hidden?: Hidden; word?: string }[]
  witnesses: string[]
  acts: Act[]
  clock: number
  place: string
  changes: string[]
  /** Something in the prose that can't be right. Shown to the player, who decides. */
  wrong?: string
  settled: boolean
  jump?: number
  /** The player's own move took them somewhere closed off, and who it left on the other side. */
  into?: boolean
  shut?: string[]
  /** There when the player killed somebody, and it wasn't them. */
  spared?: string[]
  /** What anybody who wasn't in on it would have seen or heard about it, as they'd tell it. */
  word?: string
  /** Something that reached the player on this page and nobody else, word for word. */
  post?: { from: string; text: string }
  /** Something turned up on this page that nobody here had asked for. */
  came?: boolean
  /** The player did something nobody can do, where people could see it. */
  impossible?: boolean
  /** Who the player's own move killed. */
  fell?: string[]
  asked?: string
  wish?: string
  /** What the watcher stopped before anybody read it. */
  caught?: Catch[]
  /** Something it couldn't get rid of. */
  slip?: string
  /** The player wrote this page over, so everything on it is their word. */
  theirs?: boolean
  model?: string
  cost?: number
  before?: string
}

export interface Place {
  name: string
  look: string
}

export interface World {
  v: 3
  id: string
  revision: number
  updated: number
  name: string
  /** What's going on. The narrator reads it. The people in it never do. */
  premise: string
  /** What anybody who lives there would know. This is all the people get of the above. */
  common: string
  /** Which way of talking people grew up with here, so a kitchen in Tacoma doesn't drift to Kent. */
  tongue: string
  /** What the player writes in, so everybody's put down in it whatever they'd really be speaking. */
  language?: string
  /** Things that are so. The player's word, above everything else. */
  truths: { text: string; open: boolean; made?: boolean }[]
  /** Questions asked of everything that's written before it's let into the story. */
  watch?: {
    /** The rules they were made from, so a change of rules is noticed. */
    of: string
    asks: string[]
    /** The ones about love and bodies, asked when everybody there is grown up. */
    grown?: string[]
    mine: string[]
    /** What anybody under eighteen is told about the world, in place of the rest. */
    kids: string
  }
  wishes: Wish[]
  you: {
    name: string
    looks: string
    known: string
    secret: string
    pronouns?: string
    /** What grown people feel around them without knowing why, when that's part of the story. */
    pull?: string
  }
  style: string
  pace: "quiet" | "ordinary" | "eventful"
  clock: number
  place: string
  places: Place[]
  /** The player's behind something nobody else gets through, so what's outside stays off the page. */
  shut?: boolean
  /** Who is in the scene. Kept as a list on purpose: never worked out from place names. */
  here: string[]
  people: Person[]
  /** The story so far, a paragraph per scene, as the player lived it. */
  chapters: { upto: number; text: string }[]
  coming: Coming[]
  /** What the player asked people to leave alone, and when that wears off. */
  dropped: { text: string; until: number }[]
  turns: Turn[]
  spent: number
  weathered: number
  serial: number
}

export interface Config {
  key: string
  /** Is the people. This is where a good model earns its money. */
  people: string
  /** Writes the page. */
  page: string
  /** Reads what was typed, says what's now true, writes the diaries. Called most, matters least. */
  record: string
  /** Draw everybody and everywhere as they turn up, without being asked. */
  pictures?: boolean
}

export interface Hooks {
  signal: AbortSignal
  phase?: (p: string) => void
  delta?: (text: string) => void
  /** Called whenever the world is safe to save. */
  commit?: (w: World) => Promise<void>
}
