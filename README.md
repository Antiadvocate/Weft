# Weft

[Play it](https://antiadvocate.github.io/Weft/) · [iPhone builds](https://github.com/Antiadvocate/Weft/releases)

You describe a place and who you are in it. The people there have their own lives, go after what they want, and only know what they've seen, heard or been told.

You need an [OpenRouter](https://openrouter.ai) key. It ships set up for DeepSeek V4.1 Flash, where a page costs around a fifth of a cent.

## Playing

Type what you say or do, however you'd write it. Four marks are always taken at their word:

| You type | What it means |
| --- | --- |
| `"Morning."` | You say it out loud. |
| `*she looks tired*` | You think it. Nobody hears it, and it can change what you notice. |
| `I put the kettle on` | You do it. |
| `((It starts to snow.))` | It's so, because you say it is. |

Send nothing to wait. **Change this page** lets you write a page again, with a note about what should be different, edit it yourself, or take it back, up to twelve pages.

**People** has everybody you've met. You can ask for something from one of them: now, slowly, or always. You can also change who they are, look inside their head, ask them a question they won't remember, or take them out of the story.

**Story** has what's always so, what should happen next, how much goes on, and everything about the world and you.

## How it works

Nobody in the engine knows everything. That's the whole design.

```mermaid
flowchart LR
  A[What you typed] --> B[Read: what could be seen or heard, and what couldn't]
  B --> C1[One person decides]
  C1 --> C2[The others decide, side by side]
  C2 --> D[The page]
  D --> E[You read]
  D --> F[What happened, who's where]
  F --> G[People write it down in their own words]
  F --> H[Somebody who wasn't there gets on with their day]
```

**Each person is their own call.** It holds who they are, what they've lived through, how things are with them, and what they just saw. It never holds your thoughts, the plot, or anybody else's reasons. They can't let a secret slip because they were never told it.

**The narrator is your attention.** It's given what people do and never why. When you're at ease not much gets in, and when you're wound up the room does.

**What people say can't be rewritten.** The narrator doesn't get to write their lines. It puts down a marker such as `{Nora 1}`, and code puts Nora's own words there. If it writes the line out anyway, code swaps the marker back in.

**What happened is kept as what happened.** People remember an evening as a few sentences in their own words. There are no trust scores or stress levels. The only numbers are clocks and counters.

**Code decides only what code can know:** the time, who's in the room, who's dead. Somebody you kill is dead before anyone's asked what they do about it.

Everything a model is told is in [`src/engine/words.ts`](src/engine/words.ts). A turn is in [`src/engine/turn.ts`](src/engine/turn.ts).

### Rules for changing it

* If somebody shouldn't know a thing, leave it out of their call. Don't tell them and ask them not to use it.
* Don't fix a bad line by adding a rule against it. A banned phrase in a prompt is an example of the phrase.
* Never turn what somebody feels into a number and back.
* No regular expressions. What words mean is for a model to judge. A test checks this.
* The engine tests cover promises such as "the dead stay dead". Whether a page is any good, you find out by playing.

## Models

**Settings** has three: the people, the page, and the record. Pick each from OpenRouter's own list, which you can search, filter by maker or free, and sort by price, date, memory or name. If you spend more on one, make it the people.

**Pictures** are off until you turn them on in Settings. Then everybody you meet and everywhere you go is painted once, for about a cent, and kept, so a face stays the same. You can also have one drawn from People or Story, or have it drawn again.

## Stories from before

Stories from the first Weft that are still in the same browser or phone are listed under your own. Opening one makes a copy with its people, their memories and the story so far. The scores and speech patterns stay behind, and the original isn't touched. Exported files from the first Weft open too. Weft 2 stories don't come across.

## Working on it

Node 22 or later.

```sh
npm ci
npm run dev
npm run lint:all && npm test
npm run build && node tests/play.mjs
node ios/bundle.mjs && node ios/test.mjs
```

The tests answer every model call themselves, so they cost nothing. The browser test needs Playwright's Chromium or Chrome.
