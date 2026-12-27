# Weft — a world that reacts (GitHub Pages build)

A persistent, social world-simulation engine with an LLM narrator. **This build runs entirely in your browser** — no server, no backend. The engine, the saves, and everything else live on your device; it talks to language models through *your own* OpenRouter key.

## Geography and witnesses

Open **World → The map** to inspect a place. Rotate the relief view, select a building and open Rooms to see its interior. Select another location to check walking time, sight and speech from the player's position. **Place** is a manual correction that moves a person immediately. Use **GM view → Who noticed what** for recent incidents, including witnesses who could only make out a change in the distance.

New worlds ask the Forge for coordinates, roads and rooms. The map marks missing coordinates as estimates. Set positions in metres east, up and south under **Edit position, roads and access**. To create a room manually, create a place under Places, then set its type, enclosing place, position and door on the map. Each link creates a two-way road. Existing saves keep their old memories. Only new scenes record individual audiences.

[How the simulation works](docs/geography.md)

## Engine map

[Explore the turn loop and source dependencies](https://antiadvocate.github.io/Weft/engine-map.html) or read the [audit and testing notes](docs/engine-audit.md). Every web build generates a standalone copy at `dist/engine-map.html`.

## iPhone app

For local background turns and completion alerts, see [Weft for iOS](ios/README.md). The browser edition and the app have independent storage. Move a campaign by exporting and importing a chronicle.

## Deploy it to your repo (the easy way)

1. Create a new GitHub repository and upload these files (or push this folder to it).
2. In the repo, go to **Settings → Pages → Build and deployment → Source → GitHub Actions**.
3. Push to `main`. The included workflow (`.github/workflows/deploy.yml`) builds and publishes automatically.
4. Open the URL Pages gives you (e.g. `https://yourname.github.io/weft/`). Paste your OpenRouter key when prompted. Play.

That's it. Every push rebuilds and redeploys.

### Run it locally first (optional)

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # produces dist/ — the exact static bundle Pages serves
npm run preview  # serve the built dist/ locally
```

## Handing it to someone who has never played

The app teaches itself, so there is nothing to send along with the link.

A first-time player gets a short welcome card and lands **in the Forge**, not in a list of somebody else's worlds. From there each screen runs a brief spotlight pass the first time it is opened — one control at a time, a line each, four to six taps and it's done. That happens once per screen, ever; the **?** in the title bar replays the current screen's afterwards.

Nothing is a manual. The Play pass carries the only genuinely unguessable thing (the four ways to write a message) and the rest of the app is annotated in place. The **cheat sheet** — the four channels, what is and isn't binding on the world, and the four repairs for a bad turn — is one card, reachable from the welcome card and from **Tuning → Learning Weft**.

Anyone who already knows the game ticks **"I'm used to this — skip the guides"** at the bottom of the Forge (or *Skip the guides* on the welcome card) and nothing opens on its own again; the **?** still works. The same switch, and a **Replay guides** button, live at the top of **Tuning**.

## What gets saved after a scene

Weft checks the proposed scene against the previous location, named participants and the final prose. A place label on its own cannot move the player. Speakers can enter the cast under a role until they give a name. The narrator gets a short account of recent scenes when the group changes, with each scene’s witnesses listed separately.

A scheduled event stays pending until the scene or time skip shows an outcome. Losing the person needed to perform an action can cancel it. For example, a messenger can die before delivering a letter, but an investigation into the messenger’s death can still go ahead.

When the bookkeeper hits its output limit, Weft asks for a compact reading of the scene. If the recording fails, the saved world stays on the previous turn. The recovery journal can retain the draft for another attempt. Existing saves keep their story text. Loading clears active plans assigned to dead or departed characters. Older events without a recorded prerequisite may still need review.

## Moving a conversation forward

After three exchanges with little change, or five exchanges in a row, Play shows three options by the composer. **Let them act** spends a normal turn waiting for the other people to do something. They can follow through on an offer you accepted, but waiting never accepts an offer for you. **Skip ahead** opens the existing time and montage controls. **Keep talking** hides the options for a few more exchanges. You can also just type.

In **Cast**, edit an adult character to add private preferences and fetishes, one per line. They can affect what the character wants and does when the situation fits. Knowledge of those preferences stays with that character unless shared in the story.

Choose the narrator in **Tuning**. The fallback model can take over narration only if you enable **Allow a backup narrator**. New turns show the model requested and any different model ID reported by the provider. The bookkeeper and other jobs keep their separate settings.

## The OpenRouter key

Weft has no server to hold a secret, so it uses **your** key, entered once and stored in your browser's `localStorage` on that device only. It is sent directly to OpenRouter and to nowhere else. Get one (free and paid models available) at <https://openrouter.ai/keys>. You can change it anytime in **Tuning**.

Because the key lives in the browser, **don't** hard-code it into the source or commit it. Anyone who can use your deployed page uses their own key.

> Note: calls go from your browser straight to `openrouter.ai`, which permits cross-origin requests. If your network or an extension blocks third-party requests, the model calls won't go through.

## Is it secure?

There is no server holding everyone's worlds, so there is nothing to enumerate, read, or delete — no account, no database, no API, no `/worlds`. Two people playing on the same deployed URL share nothing: not saves, not history, not a key, not a bill. Your saves are rows in your own browser's IndexedDB and your key is a string in your own `localStorage`.

What is left after that is a shorter list than you would expect, and [SECURITY.md](SECURITY.md) is it: what a stranger can reach, what the page's Content-Security-Policy refuses, what gets taken off a save file somebody sends you (remote image URLs, which are a read receipt on when you opened their world), and what is deliberately not defended — a browser extension, an unlocked phone, a relay token you pasted in public.

The relay, if you deploy one, is the only server in the project and it is yours. Its door is documented in [relay/README.md](relay/README.md).

## Running a local model

Any of the four model slots can point at a model on your own machine instead of at OpenRouter. In **Tuning → Local AI**, set the OpenAI-compatible base URL of whatever you're running:

| server | base URL |
| --- | --- |
| KoboldCpp | `http://localhost:5001/v1` |
| llama.cpp (`llama-server`) | `http://localhost:8080/v1` |
| LM Studio | `http://localhost:1234/v1` |
| Ollama | `http://localhost:11434/v1` |

Every model picker then grows a **LOCAL** section, and picking from it writes a `local/…` id into that slot — the prefix is the whole routing mechanism. Local calls carry no OpenRouter routing, billing, or web-search parameters, need no key, skip the relay, and are allowed a very long time to first token, because a local model's silence before the first word is prompt prefill rather than a queue. `<think>` blocks are stripped from the stream, so a hybrid-reasoning GGUF never narrates its own deliberation into the story.

**What fits in a small context window.** Weft's narrator prompt is a compiled state document, not a transcript — measured on a 121-turn save it was ~26.5k tokens, of which the rules contract alone was 14.5k and replayed history only 8%. So continuity does not come from the model remembering the chat; it comes from the digest, which is rebuilt from the world state every turn. A 64k model has room for a full-fat turn (~31.5k including generation); **Tune this save for a local model** takes it to roughly 18k by switching on lean prompts, chat-log context, a slower re-anchor and a tighter digest. Treat that button as a speed setting rather than a fitting one — the turn fits either way, but every token cut is prompt not ingested before the model writes, and KV cache not held. Unwind it from the tightest end (token budget, then lean mode) if your hardware allows; chat-log context and the slow re-anchor are free and should stay on.

The useful split is a **local narrator** — the long creative call, and the expensive one — with a **cloud bookkeeper**. The reason is prefill rather than capability: the bookkeeper reads a different document, so it is a second full prompt ingest every turn, and on a local model that ingest *is* the wait between beats. A model large enough to write well can generally hold the schema too (and KoboldCpp can constrain it with a GBNF grammar); it just costs you double the slowest part of the turn. Keep the fallback slot cloud-side so a stalled local server costs you a wait rather than the turn.

> Note: a page served over `https` may refuse a plain-`http://localhost` call. Run Weft locally (`npm run dev`), or use KoboldCpp's `--remotetunnel` and paste the `https` URL it prints.

## Repairing the narrator's tics

There is a family of sentences a narrator writes when it has nothing else to write: the ones that state what somebody felt, knew, or privately decided. *She was looking at him the way she'd looked at him when they were younger. Not frightened, not grateful, just a woman doing arithmetic on a sum she hadn't expected.* The camera does not know any of that. Weft has caught these for a long time — the pattern list in `engine/reviser.ts` was mined family by family out of real saves — and until now it only ever used the catch one way: to keep the sentence out of the narrator's own replayed context, so the model would not read its worst paragraph and copy it. Good for the drift, no use at all to you, who read it.

**Tuning → Models → Repair the narrator's tics** points the catch at the page instead. Each flagged sentence goes to the **reviser** slot with the offending phrase quoted, and comes back with that phrase removed and nothing else touched. What you read is the repaired copy.

What it deliberately is *not* is a "write this plainer" pass. Asking a model for plainer prose flattens the narration's voice, which is yours to set, and flattens the world's vocabulary, which the narrator is only allowed to draw from this setting — a model reaching for the plainest word reaches for the word from *our* world. The unit of work is one sentence and one quoted phrase, and a replacement is thrown away if it drops a name, becomes dialogue, runs long, or trades one tic for another.

Three things worth knowing:

- **It never touches dialogue.** Any sentence carrying a quotation mark is passed over, so a line somebody actually said is never rewritten. A narration sentence that happens to quote two words keeps its tic; that is the trade, and it is the right way round.
- **The narrator's own words stay on the turn.** The repaired copy is a second field. The bookkeeper, presence, the Chronicle, the audit and every extraction pass read what the narrator actually wrote, so the world's record is exactly what it would have been with this switched off.
- **It is free on a clean turn and nearly free otherwise.** The detector runs locally first, so narration with nothing flagged never opens a socket. When it does fire it is a few hundred tokens — the flagged sentences, no digest, no cast, no rules — and it runs *alongside* the bookkeeper rather than after it, so it hides inside a call that was going to happen anyway. It is the one slot that genuinely wants a small local model; a `local/…` id here costs nothing and adds nothing to the wait.

Off by default, including on upgrade. Every failure path — provider down, timeout, nothing usable back — leaves you reading exactly what the narrator wrote.

## The prompt corpus is a corpus

A prompt is not only instructions; it is text the model conditions on. Weft had a detector for the sentence a character writes when it has nothing to say — the portable one, true anywhere, about nothing in the room — and it caught that in the narrator's committed prose. It never looked at the two places the same sentence enters from.

The first is the instructions themselves. Measured on `src/engine`, 262 model-facing sentences were built on "X, not Y", 151 of them in `prompts.ts`: *render the act, not the psychology*, *accurate, not invented, not withheld*. That shape is a listed marker of machine prose in three independent places, including Weft's own output detector. An instruction block that uses it hundreds of times teaches it far more reliably than one sentence asking for it to be avoided. All 262 are rewritten as the positive requirement, `npm run lint:prompts` reports what is left, and `tests/prompt-shapes.ts` holds it at zero across `src`, `tools` and `relay`.

The second is the cards. The voice forge writes diction, syntax, rhythm, an agenda and two or three sample lines per character; the bookkeeper writes a whole record for anyone who walks into the prose; the drive forge writes a want. Every one of those strings is printed into the narrator's prompt on every turn it is relevant, and one sample line is printed again each turn under the heading *ONE OF THEIR ACTUAL LINES*. A maxim there is not a bad sentence you read once — it is a model of how this person talks, standing in the cached prefix for the rest of the save. So the same shapes now screen the intake: the voice forge drops a candidate that trips and keeps sampling, the sketch pass asks once more for the field that tripped, the drive forge rejects a want that names nothing you could point at, and a sample line the bookkeeper writes in that register is struck off the card before it reaches the page. Every one of them fails open — a screened field that cannot be replaced is kept, because a figured card still beats a blank one.

`engine/aphorism.ts` holds the one list all of it reads.

## Running a local image model

The same idea one slot down: point **Tuning → Local images** at ComfyUI or an A1111-style WebUI, then set the image slot to a `local/…` id. Portraits and scene art are then drawn on your own GPU.

| Backend | URL | Start it with |
|---|---|---|
| ComfyUI | `http://127.0.0.1:8188` | `python main.py --enable-cors-header '*'` |
| A1111 / Forge / SD.Next | `http://127.0.0.1:7860` | `--api --cors-allow-origins=http://localhost:5173` |

The CORS flag is not optional — a browser calling a local server from a page it was not told to allow gets a failure indistinguishable from the server being down. **Paint a test** in that panel makes one picture and reports exactly what came back.

**Why bother.** Because it makes the picture free, and a free picture can arrive on its own. **Paint the scene every turn** (Tuning → Models) repaints the moment after every message — the story gets a moving illustration instead of a button you remember to press. It runs after the turn has committed, so the prose never waits on the GPU, and a picture that fails to paint is silent: the turn stands either way. The same toggle exists on the cloud path and will tell you what it costs there (~4¢ a message), which is the reason it was never the default.

**How the same person keeps coming back.** A diffusion model has no idea who anyone is; it has the words you give it, and it is far more literal than the multimodal models the cloud path uses. So three things hold the cast still:

1. **Locked descriptions.** When a portrait is generated, the exact words that drew it are written onto the character as their *image words* and then reused verbatim in every scene — visible and editable in **Cast → Edit**. Clothing, mood and injuries are added per scene as separate clauses, so changing a shirt never changes the face. A description re-derived from live state each turn drifts a few words at a time and returns a stranger by the tenth message; this is the single biggest lever.
2. **The portraits themselves, as reference images.** Put `%ref1%` in your ComfyUI workflow and Weft stitches the portraits of everyone in the scene into one reference sheet, uploads it, and wires it in — so any single-image reference mechanism carries the whole cast. **Flux Kontext** is the easiest (there is a ready template behind *Load Flux Kontext*); IP-Adapter, PuLID and InstantID all take the same one image. Without a `%ref%` token nothing is uploaded and consistency rests on the locked words alone.
3. **Held seeds.** A character's portrait seed follows them; a scene's seed is derived from the place and who is in it, so one room keeps its framing and palette across a dozen messages while the action changes. Asking again for a turn that already has a picture deliberately breaks that lock — "another take" means another take.

**The workflow.** Leave it blank and a plain txt2img graph is used, which needs only a checkpoint name. For anything else, export yours from ComfyUI with **Workflow → Export (API)** and replace the values Weft should fill with `%prompt%`, `%negative%`, `%seed%`, `%width%`, `%height%`, `%steps%`, `%cfg%`, `%sampler%`, `%scheduler%`, `%checkpoint%`, `%ref1%`–`%ref4%`. Numbers are substituted through their quotes, so `"seed": "%seed%"` arrives as a real number — ComfyUI rejects the string, and that is the most common way a hand-edited workflow fails.

**Prompt dialect matters.** Flux, SD3 and anything with a T5 text encoder read sentences; SD1.5, SDXL and Pony parse comma-separated tags and stop attending past roughly seventy tokens. The **Tag-style prompts** switch picks which one is built. Either way the negations go where a sampler can actually read them: a sampler has no "not", so "no watermark, no crowd, not a person" in the positive prompt is three votes *for* those things — Weft builds a negative prompt instead, and adds to it per picture (a cast of two bars the crowd; a scene with nobody human in it bars people outright).

**Storage.** A picture a turn is a save that grows by a couple of hundred kilobytes a message, and the save is rewritten on every engine call. Images are re-encoded to a 1280px JPEG on the way in, and past **Illustrations that keep their pixels** (default 12) older turns keep the record of having been illustrated and lose the bytes.

> Note: as with a local text model, a page served over `https` will refuse a plain-`http://localhost` call — run Weft locally (`npm run dev`) when you use this.

## Typing to the engine instead of the world

Two things you can put in the action box that are not story. Both are stripped before a single
character of them reaches the narrator or the bookkeeper, so nothing you type here can turn up in
the prose or in the world's record of what happened.

`((double parens))` names exactly what to ground a web search on for this turn, and forces grounding
on whether or not the toggle is: *I lead the Guard into the breach ((Astra Militarum tactics))*.

`[[beat]]` is the one that exists because of a save that spent forty turns discussing a job
application. Every turn, the engine decides whether the world presses on you and through which of
its standing sources — the palette lines you wrote, the faction clocks, the open threads, the people
offstage. That decision runs through a refractory period, a fatigue table, a rotation and a coin
flip, and each of those is defensible on its own. Stacked, they are opaque. When nothing has
happened for thirty turns you cannot tell a cooldown from a fatigued source from bad luck, and the
only way anyone ever found out was by exporting the save and reading the telemetry.

So you can just ask:

- `[[beat]]` — the world moves this turn. The engine still chooses what through.
- `[[beat: voice]]` — and it moves through the source matching that text. A word is enough; the
  palette is searched first, so if a word fits both a clock and the line you wrote about your
  story's own subject, you get the line you wrote.
- `[[beat: thread]]`, `[[beat: clock]]`, `[[beat: palette]]`, `[[beat: exogenous]]` — by kind.
- `[[beat: nothing]]` — a quiet turn on purpose.
- `[[beat: ?]]` — press with nothing, and print every source the world *could* have pressed with
  and how many turns each has been waiting. It lands in the turn's own notes, so it is still there
  when you scroll back.

A forced beat skips the cooldown, the fatigue table and every probability gate, and it can call a
source that is resting off a recent appearance. It outranks the opening grace window and a tension
dial set to rest, because a debug command that silently does nothing is worse than not having one.
What it does *not* skip is the bookkeeping afterward: the beat discharges, the source goes on the
fatigue list, and the next few turns cool off exactly as they would have. It is a way to see the
machine, not a way to cheat it.

## The prompt corpus is written in the voice it keeps catching

A player, on a forged register that read *Short, flat sentences. Says the thing and stops. Does not
soften it.*:

> Do you hear this register? It becomes a part of the fucking prose. Everywhere. At everything. The
> purpose of grounding sentence structure was to stop pontification and to stop abstract wordiness.
> Which is still happening. But it's grounded so now it just sounds like a western.

He is pointing at the instructions rather than the card. The card is three sentences. The corpus is
thousands, written by the same hand on the same days, read by the model in the seconds before it
writes. Measured the day the instrument was added: 3,841 model-facing sentences in `src/engine`, 851
of them three to nine words, and **437 of those carrying no comma, no dash and no subordinate
clause** — 11.4% of everything this engine says to a model, in the shape it then strikes out of the
finished page. Among them, from a prompt written the same week the complaint arrived: *You call and
get no answer. You ask the wrong person. You go and find the door shut.*

This is the argument `tests/prompt-shapes.ts` already makes about the contrastive epigram, which it
drove from 262 to zero. That file measured one shape. `npm run lint:prompts` now reports the density
of this one too, and `tests/prompt-staccato.ts` ratchets it: the number may fall and may never rise.
It is a proportion rather than a gate, because no single sentence of it is wrong — "One sentence is
enough." is a fine instruction, and a JSON field reading "Dialogue in quotes." is a label. What does
the damage is how many there are. The fix is never deletion: let a sentence carry the reason that was
already implied, hang the qualification off the clause instead of starting a new one, and put the
example inside the sentence that needs it. Two passes took the narrator contract from 113 to 33 and
the tree from 437 to 204.

Three things changed alongside it, all from the same complaint.

**No sample lines reach the narrator any more.** `charCard` removed three from the cached card a
while ago and recorded why — a sample written to demonstrate a voice is always a compressed one,
because nobody writes a paragraph as an example, so pasting them tells the narrator never to write
anybody a longer sentence. The per-turn directive then put one back, with better framing, and the
framing does not survive contact. What still goes through is the **register**: a stock of words, the
counter and the schedule and the closing shift, which is the part with evidence behind it (five
distinct vocabularies reaching none of 318 spoken lines was what sending them fixed). A stock of
words is a thing to draw from; a finished sentence is a thing to copy.

**A verbal tic now defaults to never.** It was printed as `tic (≤once a scene)`, which reads as a
ceiling and lands as a quota — every present character carries one, so every mouth in the room
performs, every scene. It is written as a condition instead: the habit surfaces when somebody is
tired, rattled, or talking without watching themselves, and the number of times it appears in an
ordinary scene is zero. Most of what anybody says has nothing on it at all.

**And a line is allowed to do no work.** The grounding rule — every line names something in this
room, a person, a price, a door, an errand — was written to kill pontification and it worked. Read
as a requirement that every line *land*, it produces a scene of people delivering lines, which is
the western. The contract now says what it was always missing: most of what anybody says all day is
functional and carries nothing. Asking for a coffee. Saying where they parked. Agreeing. Filling a
gap because the silence got long. Those are what let the loaded lines matter, and they are allowed
to be flat and interchangeable with what anyone else in that chair would have said.

## Why the ten-year-old talks like a gunslinger

A player: "I've got 10 year old kids in the game talking like it's the Good, the Bad and the Ugly."
Probed on a default save with a ten-year-old in the scene, three things were true at once.

**The one place the engine knew she was ten said the wrong thing, and then never ran.** The age band
was four adjectives — a child's *plain, direct* cadence, an older adult's *settled, unhurried* one,
an elder's *measured* one. Three of those four name the laconic register outright: plain, direct,
measured, settled and unhurried all mean *says less*, and short weighty speech delivered flat is
exactly the shape the maxim detector exists to strike out of the finished page. The engine was
striking it on the way out and asking for it on the way in, hardest of all from the child. A
ten-year-old is the least laconic person in any room — they have not learned to compress, which is
what "plain and direct" is. Each band is now a list of things a mouth at that age is observed doing
(takes four runs at one thing, starts in the middle, joins it with "and then", reaches the point
after everyone has guessed it), which a finished line can be checked against. And it was gated
behind voice cards, so on a default save it ran nowhere at all; being ten is a fact on the record,
like a body that is not human, so it goes whether or not you want voice cards.

**Half of a register is a vocabulary and half of it is a length.** The voice forge builds a
character's register as `diction. syntax. rhythm.` — and by their own field definitions, two of
those three are about how the sentence is built and how fast it comes. So a card arrives with a
stock of words welded to a length prescription, sent to the narrator every turn: *Short, flat
sentences. Says the thing and stops.* The vocabulary half is load-bearing — a save was measured with
318 spoken lines across 91 turns carrying none of five excellent registers, and that is what sending
them fixed. The length half is the disease. So the length is stripped, sentence by sentence, and
only where a sentence is *entirely* about shape: "clipped naval shorthand" survives whole, because
naval shorthand is a real stock of words. Length already has an owner one paragraph down — what the
speaker wants and what state their body is in.

**And the samples the narrator copies were movie lines.** *He knows what he did. I'm not the one who
lied. You already know the answer.* None of those is a maxim and none carries a figure, so both
existing screens passed them. They are the other kind of manufactured line: the one that gets its
weight by naming nothing, so the listener has to lean in. It is what a model writes when it is asked
for a line only one person could say, because withholding reads as characterisation and costs no
invention. The narrator's own contract already states the test — a line names something in this
room, a person, an object, a price, a door, a name, an errand — and it had never once been run
against the samples, which are the corpus the narrator copies from. It runs at intake now, so a
hollow sample is struck before it reaches a card, and the forge is asked for lines unmistakable in
what they name and ordinary in how they are built.

## Letting the cast move itself

Between scenes, Weft has always moved the background with one model call. That call is handed the
whole world — every place, every person's wants and blockers and week, who is standing where, every
faction clock, every open thread — and then asked, in 2,489 tokens of instruction, to behave as
though it had not been handed most of it. Read the headings of that prompt in order and they are a
casualty list. A barista the player had met once, reading a private text aloud down a phone line,
word for word, to a friend nobody had told. A smith laying out two iron rims a foreign hand had
sketched for him, when no such drawing was ever made. A woman told which flight the player was on
and why.

None of those are the model being careless. They are what happens when a fact is put in a context
and the only thing standing between it and the page is a sentence asking for it to stay unused.

**Tuning → The world offstage → People who move themselves** takes the other road. Set it to 1–4
and that many offstage characters are each handed a briefing containing what *they* know — their
own card, their own want and what is blocking it, the room they are standing in and who is in it,
their own memories, the rumours they have actually been told, what they wrongly believe about
somebody, the faction they actually stand in — and asked what they did with the next few hours.
Nothing else is in the call. A person who was never told a thing cannot repeat it.

What comes back is a world that misunderstands itself. Somebody calls and gets no answer, because
their briefing never said where the other person was. Somebody acts on news that was true two days
ago. Two people in the same room have the same afternoon from opposite sides, and each becomes a
witness to the other's, so an edge moves between two people you have never watched interact. The
stale news, the wrong guess, the crossed wire — none of it is written by a rule asking for it. It
falls out of the shape of the call.

**It costs less than the report it replaces.** A world digest grows with the cast; a briefing does
not — thirty more villagers in the world add nothing to any one person's head. The system block is
identical for every actor and every turn, so a caching provider serves it from cache after the
first one, which the world digest can never be because it changes every turn by construction.
Roughly: one world report is ~4–5k input on a ten-person cast, two briefings are ~3k. And it runs
on the schedule the world already moved on, so it adds no calls to a turn you are waiting on.

Two things stay as they were. **Nobody in your cast is the weather**, so every Nth interval (default
3, tunable, 0 to switch it off) the old omniscient report still runs and illness, a flood, a herd, a
season and the factions none of your people stand in keep happening. And **nothing new touches the
world** — an act becomes the same offstage event the applier already knew how to write, so memory,
edges, rumours, clocks, threads and the guard that catches a forged signature all keep their single
write path, and no save needs migrating.

**What one afternoon leaves behind.** An act that stops at the end of the interval buys a world of
strangers having unrelated afternoons — the next pass starts them again from a want the engine
seeded off how much one card resembles another, so nothing accumulates. So an actor can end a few
hours meaning to do something about a named person, and that intention is written onto their card
as an ordinary want with the target's id on it and the reason kept in their own words. Every piece
of machinery that already reads a want reads this one: their next briefing prints it, the drive
system protects it while it is live and shelves it when it stalls, and the narrator sees it when
that person walks into a scene.

The reason is never reconciled against what actually happened. It is what they believed at the
moment they formed it, out of a briefing that was one room's view, and it stays exactly as written
until something gets in its way. That is one person carrying a misunderstanding for a week, which
the engine could not previously hold — a want used to be a sentence with a name in it and no record
of where the sentence came from.

**And the picture moves while nobody is watching.** The mind layer — what a person *expects* of
somebody, allowed to be wrong — ran in exactly one place: the people standing in the room with you.
Everywhere else the true edge moved every interval and the belief behind it never did, so a pair
across town could wreck each other's regard completely and walk back into the story holding the same
read of each other they left with. It now runs over everyone an interval touched, including
witnesses to the old world report, and it runs through the same percept filter: a witness reads what
they saw through their own edge toward the person who did it and their own attachment style, so a
warm act from somebody they already distrust reads as a move, and a settled picture attenuates
whatever contradicts it. Zero tokens. A wrong belief formed out here can crystallise into something
concrete they are wrong about, with you nowhere near it.

Off by default, because it changes what your background is made of, and that is a choice about your
story rather than a fix for a bug.

## Asking the world, and starting from a book

A few things here were taken from a swarm-simulation project, MiroFish, which models public opinion with thousands of agents. Most of that project is plumbing around somebody else's simulator, and a lot of the stance and influence settings it generates are never read by the code that runs the simulation. The questions it asks are good ones, though, and Weft already had the state to answer them properly.

- **Start from a text.** The Forge takes a file or a paste: a chapter, a setting document, a story bible. Your idea above still says who you are; leave it blank and you arrive as a newcomer. A long text is never cut off at the beginning. It is split into parts, and evenly spaced excerpts from the first part to the last go in, so people who only appear late in the book are in the world too.
- **The cast knows each other from turn one.** The Forge now writes the characters' relationships to *each other*, one entry from each side, with the role ("her older sister") and the reason behind the numbers. Before, every pair of characters started as strangers whatever their backgrounds said, which also left rumours with no bonds to travel along. A new chapter keeps these bonds as well; it used to keep only each character's bond with you.
- **Hearing about someone changes what you think of them.** When a rumour reaches someone, their opinion of the person it's about moves a little. How much depends on how far they trust whoever told them, and on how firmly they already think otherwise. People who can't stand each other pass stories along less, and people who already agree about someone pass stories about them more. A story that grew on the way is marked as grown for the person who got it that way, and the narrator is told their version is off. The numbers are in KERNEL.md under *Hearsay*.
- **Ask several people at once.** In **Cast**, *ask several people* puts one question to a handful of characters out of scene, and nothing gets recorded. Weft suggests who to ask: the people the question touches most, picked so that their feelings about you differ. Each answers from what they actually hold, including a wrong read of you and rumours in the version they heard. You can also ask a faction, marked *official*, and get its public position back.
- **Factions say things.** A faction now has a line it gives in public beside what it is actually doing, and a way that line reaches people (a notice, a sermon, a crier). Characters who belong to it hold to that line in company. The World tab shows the line under the faction's objective. The faction's own voice is built only from what is public, so it can't let its real aim slip.
- **Ask the record.** At the top of the **Chronicle**, ask a question about your own save, such as *why does she distrust me?* or *how did the Hall find out?* A small loop has to look things up before it may answer: the turns, each person's memories and notes, who told whom each rumour, how a faction learned something. The answer cites what it found. It can see hidden state, so it can spoil things, and it changes nothing.
- **Promises the engine closed can be reopened.** When the engine marks a promise kept on its own, the Journal now says so, and *not kept — reopen* undoes exactly what that changed.

## Stories nobody opened, and a past before turn one

A second round, from reading the code of the open-source projects that do a piece of what Weft does: Talk of the Town and Neighborly (social simulation), Max Kreminski's Winnow (story sifting), Concordia (Google DeepMind's generative-agent library), Talemate (roleplay engine), and Sam Paech's anti-slop work.

- **Story sifting.** The engine reads the relationship web for dramatic shapes nobody opened a thread for:
  - someone who wants a person who doesn't want them back, or who wants somebody else;
  - two people who want the same person, which can be you;
  - a friendship only one side feels;
  - someone trusting a person who means them no good;
  - someone bound to two people who are at war;
  - two people each after something from the same person.

  A shape that touches you is opened as a thread with the next step that would move it on, at most two at a time, and closed again when the numbers stop showing it. It never reads your own feelings: you can be the one wanted, never the one wanting.
- **Life between other people.** While you're elsewhere, people the numbers have brought there can get together, break up, fall out and patch it up. Each one becomes a memory for both of them and news they carry. It's scaled by in-world time, so a ten-minute turn almost never produces one and a fortnight's time skip can. Never you, and never anyone in your scene.
- **Formative memories.** At the Forge each character gets four to six dated memories from before the story, written from their card. A memory that names a person or place the card doesn't is thrown away, so nobody acquires a sister their background says they never had. For older saves, **Cast → ⋯ → Write their past**.
- **Stock phrases.** A list of a few hundred phrases models over-use in fiction, derived from Sam Paech's antislop-sampler (Apache-2.0; see `src/engine/stockphrases.ts`). It never goes into a prompt. With the reviser on, a narration sentence containing one is repaired. When the narrator leans on them, two in a turn or the same one again, the next turn quotes its own sentence back once. Text inside quotation marks is never read. On a local **KoboldCpp**, *Tuning → Local AI → Ban stock phrases* has the sampler refuse them as it writes. Leave that off for other servers.
- **What you're keeping track of.** In the **Journal**, pin a question ("Is the bridge still standing?") and it is re-answered from the record every few turns. It runs alongside the bookkeeper, so it adds no wait. The narrator writes consistently with the answer.
- **How background people decide.** When a background character's afternoon is decided, it first settles who they are, then what situation they're in, then what a person like that does in it.

## Leaving, your own words, and ending a storyline

- **When you say you're going, you go.** "I drive home", "I head to Juniper Cup" or "I walk out" makes that turn about getting you there. You leave, the trip takes a line or two, and the turn ends where you arrive. People can react as you go, but nobody holds you there. If you said you were going home and haven't got there yet, "Continue" or "I take the elevator" finishes the trip.
- **Lines you never typed are cut.** If the narration gives your character a line of dialogue you didn't write ("Fine," you say), that line is cut before the bookkeeper records it as something you said. The narrator is shown it on the next turn. If your action reports speech without quoting it ("I tell her I'm leaving"), the narrator can still write the line out.
- **Web search looks up your question.** With grounding on and no `((target))`, the search is built from what your turn asks, plus the place and the setting. It no longer uses the names of the people in your story.
- **Nuke a storyline.** *Tuning → World → Nuke a storyline.* Type the words that mark a plot you're done with, such as "Beacon Works, Beacon". You'll see what goes before anything changes. Wiping it removes:
  - the place and anyone named by those words;
  - other people's wants, goals, schedule blocks and voice lines about it;
  - memories, beliefs, established facts, threads, rumours and consequences about it;
  - the sentences about it in past turns and chapter summaries.

  Everyone else keeps their place in the story. Your rollback points are cleaned too, and there's an undo. Afterwards, new narration that brings it back is cut, unless you raise it yourself.

## When someone won't leave

- **Nobody is put back in the world on top of you.** Someone who has been offstage for a while comes back at home, at a place their goal names, or somewhere else. If they want you, the story has to write them arriving.
- **No means no.** Telling someone to stay away marks it and lowers their attraction to you. So do "leave me alone", "get out of my house", "I can't leave my wife", or naming them while calling the police. Their goals stop being about you, and the game gives them goals about their own life instead. It lifts if you warm to them again. An angry line at your partner doesn't count; "I want a divorce" does.
- **Arrests stick.** "Police arrest Ellie" or "held for 90 days without bond", whether you write it or the story does, keeps that person held until the story releases them.
- **Gentle stories stay gentle.** When the tone is slice of life (or cozy, wholesome, and so on), or your forbidden list names betrayal, affairs or jealousy, the game doesn't open threads about love triangles, rivals or someone wanting a person who doesn't want them back. It never treats your partner as a "rival" for you.
- **"Drop it" drops it.** "Stop asking", "it's not my project" or "if you ask me another question" closes the subject. The people in the room let it go, and for the next four turns nobody brings it back unless you do.
- **Instructions about the story aren't played as actions.** "Change the story… remove X from the story" typed into the action box opens a card instead of being sent as your character's action. It offers:
  - wiping X;
  - making the facts you stated true;
  - playing it as an action anyway.
- **New chapters can leave things behind.** When you start a new chapter, you can type words in the field under the chapter brief. That storyline is wiped before the new chapter is written, and the old save keeps it.

## Deleting people, threads and chapters

- **A person, completely.** *Cast → a character → ⋯ → Delete completely.* You see what goes before it goes. Their card goes, and so does everything said about them: other people's memories and beliefs, rumours, relationships, threads, and the sentences that mention them in past turns and chapter summaries. Their name is retired so the bookkeeper can't register someone new under it. If new narration mentions them, that sentence is cut, unless you name them yourself. Names are matched as written, so deleting May leaves the word "may" alone. To edit any part of a character instead, use *⋯ → Raw edit*.
- **A thread.** *World → Threads*, including dormant and closed ones: **edit** changes the title, description, tension or status, and **delete** removes it for good. A deleted thread leaves a tombstone, so neither the bookkeeper, the offstage world nor story sifting can open it again, even under a reworded title.
- **A chapter.** *Chronicle → The story so far.* The narrator reads the last six chapter summaries every turn, so a summary of a storyline you're done with keeps it alive. **edit** rewrites the title or summary. **delete** empties it, and the narrator stops reading it. The empty marker stays, so those turns aren't summarised again.

Every delete keeps an undo: *⋯ → Undo rollback*.

## Who's in the room

- **Dismissed means gone.** When the prose shows someone leaving through a pronoun ("She walks out", "as they walk her out", "the door closes behind her"), the engine works out who that pronoun means and takes them out of the scene. Names that are only the object of a sentence ("she does not look at Emily") no longer count as the person leaving.
- **Left behind stays behind.** Someone calling after you across a garden, seen through a window, or "where you left her" isn't with you. The presence rules no longer bring them along to where you go next, and the bookkeeper is told the same. "I go back to the castle" now finds the palace.
- **Nobody appears unseen.** If the narrator lists someone in the scene who wasn't there and the prose never names them, they aren't added.
- **People stop narrating you to your face.** Dialogue like "you're down in the grass being eaten by your own cats" or "instead you stand up and shout for them" is caught when it recurs, or at once if you complain about it in the scene. The narrator is told to answer what you did, not report it.
- **People can be afraid of you.** Fear is a number each person carries toward you, alongside warmth and trust. It rises when someone watches you hurt or kill somebody, when you do it to them, when they walk in soon after a killing, when you threaten them, and when they hear it talked about. How much a sight frightens someone depends on who they are to the people in it: an ally who watches you cut down a man coming for you both isn't afraid of you, and anyone who watches you burn an unarmed woman is. It fades slowly with in-world time, and someone who saw you kill stays wary of you until something between you changes it. The bookkeeper can move it too, for danger the words don't show, like a drawn weapon. Someone afraid for their life is described to the narrator that way: their wants wait, their usual stress habits and pursuit of you drop out, and what they do comes from who they are. Most go quiet and comply, some beg, some freeze, and a few fight back. Fear from what you do is read before the turn is written, so the turn that shows it shows them afraid, and the person it's done to suffers what it would do to anyone's body. Nothing scripts what anyone does. You get one line when someone becomes afraid of you.
- **Rank is real.** Every person has a station: a few words for where they sit in their world ("a seamstress from the slums", "the king") and a rank from 0 to 100. Every world says how much rank governs the way people deal with each other, high for a court with a throne and low for a modern office. Two people's standing toward each other starts from the gap between their ranks, scaled by that, and what happens between them moves it from there. Family, lovers and close friends feel half the gap. A commoner speaking to the king is shown to the narrator as exactly that, and keeps the forms her world expects of her station in front of his. The forge writes stations for the opening cast and the bookkeeper for anyone who arrives later or whose place changes. Older saves get a guess from titles and backgrounds, which the bookkeeper replaces. You can set a person's station on their card, and the world's rank weighting under Tuning → World.
- **What the world adds fits the world.** When the engine sends pressure into a scene (the story's themes, an open thread, someone's plan), it has to agree with what the world has established about itself, and it reaches you the way things reach someone of your station: a king hears news, reports and petitions, and his orders get carried out, not answered with a fee. It comes after the answer to what you just said or ordered, never instead of it, and it comes through someone whose life it's already part of.
- **Nobody walks in on a king.** Someone far beneath you who comes looking for you is stopped at the door, and word is brought to you of who it is and what they want; they come in only if you have them brought in. Whoever does arrive reacts to what they walk into before anything they came to say, and someone who died on the way doesn't arrive.
- **Gone means gone.** If the last thing a turn says about someone is that they left, they've left, even if they spoke first. People the story only knew by their job ("Advisor") get the name their own record gives them, with the job kept as an alias.
- **Notices read properly.** Feelings are worded for the kind of word they are ("keeps going back over what left her exposed", not "the exposed"). The dead don't get notices. Fear of you isn't called "possessive". "Everyone has gone cold on you" isn't reported as a fault right after your own violence. A room full of unnamed guards no longer trips the "you were written in the third person" check.

## Where your data lives

Saves (including any AI-generated portraits and scene art) are stored in your browser via **IndexedDB**. They persist across reloads but are tied to that browser/profile. Use **Tuning → Export save** to download a `.weft.json` you can back up or move; **Library → Import** to load one anywhere.

## What's inside

The full engine ported to the browser:

- **It explains itself** — a welcome card on first run, and a brief one-control-at-a-time spotlight pass on each screen the first time you open it (a line per step; the **?** in the title bar replays it). A one-card cheat sheet covers the four input channels, what is and isn't binding on the world, and the four repairs for a bad turn. One checkbox at the Forge turns the automatic guides off for good.
- **Two-call turn loop** — a streamed narrator and a single strict-JSON simulator; everything else is deterministic and free.
- **The Undertow** — the continuous substrate: logit Quantal Response Equilibrium stances, a frustrated Kuramoto network with a Benettin Lyapunov estimate of the world's regime, cusp-catastrophe psyches that home to each person's set point, and Scheffer early-warning signals.
- **Time-and-place-stamped memory** — every memory records *when* (in-world time) and *where* it happened, and the narrator sees lived distance ("Day 5, ≈3 weeks ago, at the Loom") so old events read as old, not as fresh shocks. Moving somewhere auto-writes a "left X for Y" memory, so a companion of a thousand turns actually remembers where she's been.
- **Identity that earns its changes** — acquired traits and beliefs are now visible in the Cast drawer (with intensity/integration), and a full **raw JSON editor** is back — for characters (identity, condition, traits, memory) AND for the **world** (Tuning → Raw world edit: bible, threads, faction clocks, places, edges, canon), so you can fix anything the forge over-baked right at turn 1 (per-character: identity, condition, traits, memory — add traits/beliefs by hand). Speech is **derived live** every turn from baseline + strong acquired traits + age + current mood + the relationship to whoever's being addressed (a character is cutting to a hostile cop, soft to a lover). And deeply-held acquired traits **consolidate**: reinforced across a long arc, they fold permanently into core traits and the spoken voice — earned slowly, never from a single scene.
- **Grounded complications** — a higher pressure reading no longer licenses invented lore. Complications must grow from what's already established (a thread, a known player, the scene), proportionate to what's happening; the engine will never spring a world-altering revelation, secret identity, or "you were a different species all along" retcon to fill a pressure quota. If there's no grounded friction, a quiet beat is correct. And in focus mode the controller can no longer push pressure UP to hit its target at all — a quiet stretch stays quiet.
- **Focus phases (converge, then escalate)** — focus on an event and the story *builds* toward it: new unrelated chaos is suppressed and every scene bends toward the throughline, while the controller is forbidden from manufacturing friction to hit a quota. When the event actually fires on the clock, the phase **auto-advances** — "prepare for war" flips to "fighting the war," and the tension default flips from suppressed to hot, on its own. Fully generic; driven by the scheduled event firing, not by any keywords. Tap the X to release. 
- **Set the clock by hand** — when the bookkeeper's time drifts from the prose (it says morning, the clock says 18:00), fix it from the Play screen's time control or in Raw world edit. 
- **Events fire on the clock, not the turn counter** — when the fiction says something happens "in two days" or "at dawn", it's now scheduled against in-world time and held there. It won't spring in minutes just because several fast conversational turns passed; it comes due only when the calendar actually reaches it (including across time-skips), then arrives on its own.
- **Story beats, not a talking simulator** — the narrator is now required to MOVE the situation every turn (an action, a discovery, an arrival, a position won or lost), action is fast and physical (no lengthy dialogue mid-fight), and low pressure means "no threat" rather than "nothing happens." Crucially, conflict no longer converges on everyone turning out good: hostility, contempt, and irreconcilable difference are valid lasting endpoints, and a character softening is a rare earned event, not a scene's default arc.
- **Your direction is law** — your standing direction now sits at the TOP of the prompt as a supreme override, above the world bible, the cast, the clocks, and the model's own sense of drama. If you say a power/trait/topic is incidental and NOT the story, the narrator and simulator are bound to keep it peripheral every turn and never spin faction objectives or threads around it. The model subverting your stated premise to chase "interesting tension" is now defined as its worst possible failure.
- **Token usage is visible** — the Chronicle shows a running token breakdown (input/output/total, per-turn average, and which model is your narrator and what share of spend it is), and flags when the narrator is a premium model so a $50 surprise can't sneak up on you. (Weft sees token counts, not prices — check openrouter.ai/activity for live billing.)
- **Neutral is the default** — characters no longer manufacture suspicion or menace from ordinary input. The clench/paranoia physics applies only to characters whose state is actually clenched or whose traits are genuinely hostile; a calm, intact character reads situations accurately and reacts like a normal adult (curious, mildly skeptical, busy). A nervous newcomer asking for help gets a conversation, not a containment protocol. Escalation must be earned by events, not generated from vibes — and the narrator won't invent threatening backstory the state doesn't contain.
- **Lucid villains** — the clench/openness physics governs the *wounded*; it no longer forces antagonists to be secretly good. Characters marked dark (manipulative, ruthless, predatory) are written as clearly, comfortably cruel.
- **A real location model** — every character (you included) has a *place*, tracked by the bookkeeper from the prose: walk somewhere and your location follows; teleport or summon someone and the engine actually moves them there; name a far-off character and they're referenced, not teleported. Places (including in-between ones like "walking outside the dome") are auto-created on first mention. Who's "in the scene" is *derived* from co-location — never authored — so people stop materialising across the world mid-sentence.
- **Editable opening** — generate, hand-edit, or clear the scene you start in (Tuning → Opening scene), shown as "the beginning" before turn 1.
- **New chapter (RECAP)** — the Sprout button on any save distills its whole world-state into a fresh game after a time skip: surviving cast carried forward with evolved traits and relationships baked in, canon preserved, opening narrated as "RECAP: …". A season-2 generator.
- **Character texture** — every character carries a few small standing interests, quirks, and sensitivities (generated from their background at forge, and the engine can quietly grow one when the story earns it — someone who keeps fishing "has taken to fishing"). The narrator surfaces these lightly in quiet moments — a tree-lover pausing at a good one — as seasoning, never the meal, never during tense scenes. Paired with a familiarity rule so long-established situations read as worn-in routine instead of perpetual revelation (no more "we're really doing this" about a six-month marriage).
- **World tension dial (0–10)** — Tuning → World tension. The master control for how much the world throws at you. At **0 the engine introduces nothing new** — no fresh threats, threads, scheduled consequences, faction-clock moves, or background NPC drives; it only responds to what you do, pure breathing room. Low settings keep friction mild and stop new complications from being manufactured; the default 5 is the normal rhythm; high settings escalate fast and often. Independent of focus and lean mode.
- **Lean mode & token budget (one app, two dials)** — Tuning → Token economy. *Lean mode* swaps in compressed instructions and sends only present/tracked characters, roughly halving input tokens at a small cost to prose richness. *Token budget* sets a hard per-turn ceiling: when set, context is trimmed toward it — shedding offscreen detail, old memories, and rumors first, and collapsing only the least-involved present characters as a last resort, so no one in your scene is ever dropped. Use either or both, per save.
- **Identity consolidation & importance-aware memory** — central characters no longer lose who they've become. Memory eviction now protects high-salience moments (a first night together, a death, a betrayal) from the cap instead of dropping them by recency, and identity-defining memories (importance 8+) fold permanently into a separate life-history layer that shapes how the character is written — while the original forge identity stays untouched bedrock. As that history grows it self-compresses (oldest beats trimmed, and re-summarized by a cheap model only when it really piles up), so it never bloats — paired with relationship roles so "girlfriend" is a tracked fact, not an inference.
- **Ground a reply with live web search** — a Globe ("web") toggle by the composer. Flip it on for a turn and that single narrator reply runs through OpenRouter's web search, so a story set in a real place or based on real subject matter gets the actual facts, locations, layouts, and details right. You control when (and only pay for search on those turns); off by default. Pairs well with the strangers-by-default fix so a known setting starts honest and stays accurate when you ask it to.
- **Strangers by default** — new characters no longer arrive pre-attached to the player. The forge and simulator start anyone the player hasn't actually met at zero warmth with no relationship roles, and known-IP scenarios stop importing the source material's relationship web onto you — so you get real introductions instead of a stranger acting like an old friend.
- **Speech / thought / action channels** — within a single message you can mix what you say, think, and do: "double quotes" are spoken aloud and others hear them, *asterisks* are a private thought no character can perceive or react to, and plain text is physical action. The narrator and the bookkeeper both respect the wall — a thought in asterisks never leaks to anyone in the scene, and no one forms knowledge or reactions from it.
- **Coherence — pinned identity & continuity** — every character has explicit pronouns (no more guessing gender / he-she slips), and each present character's pronouns + core traits are restated right beside their live state instead of only in a far-away cast card, so cheaper models stop dropping them mid-context. The immediately-previous prose is also carried forward each turn so voices and facts stay consistent rather than drifting.
- **Relationship roles** — bonds now carry labeled, possibly multiple relationships ("boss" *and* "girlfriend"; "older sister" *and* "rival"), tracked as facts separate from the warmth/trust temperature. The Simulator sets them when the fiction makes a relationship explicit, the narrator always knows them, and they show in the cast drawer's Bonds and on the relationship web. Multiplicity is first-class — one person can be several things to another at once.
- **The web — a relationship graph** in the World tab: the whole cast as a diagram, player at center, edges colored by warmth (green warm / amber cool / red hostile) and weighted by strength. Tap any face to isolate their ties. Makes the social simulation legible at a glance — and surfaces an all-allies or all-hostile cast instantly.
- **Who's here** — the Play screen now shows a strip of exactly which characters are in the scene with you (with their faces) and where, so no one is silently present.
- **Characters actually grow** — acquired traits now fire on any meaningful beat (a betrayal, a kindness, a humiliation, a faced fear), planted at low intensity and strengthening with repetition, visible in the Cast drawer's "becoming" section.
- **The dead leave the stage** — when a character is killed or permanently leaves the story, the Simulator records it; they're pulled from the scene and every room, stop getting new drives, vanish from the relationship web, and move to a collapsed "Gone" section in the cast (greyed, with how they exited) — instead of lingering as an active being. (You can revive or remove anyone by hand in the raw character editor by setting their status.)
- **An optional schedule — where somebody has to be, and when** (Cast → Their week). The engine only ever knew what a person *wanted*, which is open-ended, so nobody ever had to be anywhere: a character with a job in her background was at your flat at eleven on a Tuesday morning for the same reason she was there at eleven on a Sunday. Now any character can carry a standing week — a shift, a watch, lessons, a market day — with hours, a place, how they get there, and *why it is in their life* (which ties it to their background, their drives and what they are trying to get). Three things follow. **They know what is coming**: their card carries the next thing on their day and how long they have, so they cut a conversation short, turn down an errand that will not fit, or tell you they are free until five. **They go on their own**: offscreen, the engine puts them where their hours say they are — deterministically, no tokens — so the yard has men in it at six and the market has stallholders at market hours. **A night that keeps them costs them**: nobody is ever teleported out of a live scene, the narrator is told to write them leaving and staying is a choice with a price; only a scene that holds them *far* past the hour makes the engine act itself, and then they left late, and remember it. Missing something they could not afford to miss lands later as an ordinary scheduled consequence. **Weekday and weekend are real** — every save has a week whether or not it keeps a calendar (with no start date, Day 1 is a Monday), so "catch her before her shift" and "he's off Sunday" are things you can plan around. Write a week by hand, or tap **read it off their background** and one cheap call reads the week already implied by who they are. Entirely optional: a character without one behaves exactly as before.
- **Multiple drives per character** — each tracked character can hold a priority stack of up to three goals. They pursue the top one, but when it stalls, completes, or the scene goes quiet, they switch to a higher- or equal-priority backup — leaving a calm thread to chase a more pressing one elsewhere instead of hovering near you.
- **NPC autonomy & tracking** — named characters you engage join the "long game": offscreen they keep wanting things. When a character finishes a drive (or has none), the engine seeds a new one from *who they are* — their traits, values, and how they feel about everyone else — so a detective starts a new case, a thief plans a score, a rival regroups, all without you authoring it. Follow/unfollow any character with the eye toggle in **Cast**; the narrator can also pull a character into the long game when a thread makes them matter. Unfollowed bit-players recede into the background.
- **Continuity** — let the world turn (deterministic multi-day skips with an interlude), and vessels (leave your character, become another, full identity swap).
- **Canon** — world-altering public events every mind remembers forever.
- **Park-style memory** with reflection, a social fabric of edges + rumor cascades, faction clocks, deterministic pressure control, the full world-bible & character editors, God Mode, dark/light, image generation, and the Chronicle's arcs, records, and regime read-outs.

**Art direction you control** (Tuning → Art direction): set the visual style once — "muted painterly chiaroscuro", "90s cel anime", "gritty photoreal" — and it governs all images. Portraits are full-body, head-to-toe, on a white studio background, and the prompt reads the *whole* character (appearance, core + acquired traits, current bearing, even a guiding belief) so the figure looks like who they actually are. Those portraits are then fed as reference images when illustrating a scene, so the cast stays visually consistent (on image models that accept multimodal input, e.g. the Gemini flash-image family — and on a local ComfyUI workflow with a `%ref1%` node, see *Running a local image model*).

You can choose any OpenRouter image model for portraits and scene art in **Tuning → Images** (Gemini, FLUX, GPT-Image, etc.), and tap any portrait or scene illustration to view it full-screen.

Built with React 19 + Vite + Tailwind 4 + Motion. `base: "./"` means it works from a user root *or* a project subpath with no per-repo configuration.
