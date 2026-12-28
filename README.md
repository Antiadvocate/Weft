# Weft 2

[Play Weft](https://antiadvocate.github.io/Weft/) · [iPhone releases](https://github.com/Antiadvocate/Weft/releases)

You arrive at a market just before the evening ferry. Marta needs change for the crossing. You can help her, ask a question or go somewhere else. In fifteen minutes the boat is due out, with or without you.

## Play

**Act** describes what you do. **Speak** addresses someone nearby. **Make happen** sets an outcome for one turn. Type “The ferry arrives early” or “There are two moons tonight.” Your character can be an ordinary traveler. People can notice the event without knowing what caused it. The game switches back to Act after that move.

Select a person or choose a target under your text when a pronoun is ambiguous. Open **Changes** to see recorded events. Select a person to change their role or pronouns or inspect private memories. The hourglass advances time. The undo arrow restores a previous moment, up to thirteen moves back.

Choose **New world → Custom** to generate a place and residents from a brief. You can leave both character fields blank. **Worlds → Fresh arrival** creates a separate save with the same locations and cast, a starting place you choose and no prior conversation. The original stays in Worlds. Reused descriptions and roles can still contain details from an older world.

## Model and offline play

In **Settings**, enter an OpenRouter key and a model ID that supports JSON. A free-form move uses one request for its meaning and physical results. A witness can respond in one more request to the same selected model. The first request saves its results before the second begins. If interpretation fails, use **Retry interpretation** on the saved move or undo it. Model interpretation and prose can still be wrong. OpenRouter charges may apply. See [data handling](SECURITY.md).

**Travel**, **Wait**, **Create**, schedules, undo and the two built-in settings work offline. Offline free-form text goes into the journal. Offline **Make happen** also records the declaration as a fact. The game does not infer physical changes or dialogue from offline prose.

## Saves

**Worlds** lists local stories and imports or exports Weft 2 JSON. Exports omit credentials. Load an export to make a separate copy. Browser and iPhone storage are independent.

Version 2 is a fresh game. It has a different save format, smaller simulation and new test suite. The previous game and tools remain in [the beta 8 source](https://github.com/Antiadvocate/Weft/tree/ios-v1.0.0-beta.8). Version 2 never migrates or deletes those saves. Export old worlds with beta 8 before uninstalling it or changing signing identities.

## Run and test

Use Node 24 and run `npm ci`, then `npm run dev`. For the full suite run `npm run lint:all`, `npm test`, `npm run build`, `node tests/play.mjs`, `node ios/bundle.mjs` and `node ios/test.mjs`. The browser test needs Chromium or Chrome and intercepts model requests locally.

## Turn flow

```mermaid
flowchart LR
  A[Save online move] --> B[Interpret action and generate observations]
  B -->|Invalid or unavailable| C[Retry or undo]
  C -->|Retry| B
  B -->|Valid| D[Apply state, viewpoint and schedules]
  T[Local controls] --> D
  D --> E[Save world]
  E -->|Eligible witness| F[Send personal observations and private memory]
  F --> G[Append visible reaction and update private plans]
  E -->|No witness| H[Done]
  G --> H
```

The world clock and direct controls live in `src/engine.ts`. The model interprets language. `src/resolution.ts` applies typed changes and checks identities and presence. `src/writer.ts` builds separate requests. The narrator sees the player's move and physical world. The character gets their own observations, earlier experiences and local reports. Their private goals and impressions stay out of the narrator request. The player can inspect those in **Private life**. The native app runs the same logic in JavaScriptCore.

## Related projects

* [Canonarc](https://github.com/jovistos/canonarc/blob/main/docs/epistemics-and-pov.md) distinguishes direct observations and secondhand reports. In Weft a listener may remember a warning without learning what frightened the witness.
* [Concordia](https://github.com/google-deepmind/concordia/blob/main/concordia/environment/engines/sequential.py) separates action resolution and observations for individual participants.
* [AI Town](https://github.com/a16z-infra/ai-town/blob/main/convex/aiTown/conversation.ts) models joining and leaving conversations. Weft checks presence again after movement.
* [Generative Agents](https://github.com/joonspk-research/generative_agents/blob/main/reverie/backend_server/persona/cognitive_modules/perceive.py) limits what nearby agents notice. Weft uses places and per-witness observations, without a tile grid.

These are design references. Weft does not bundle their code.
