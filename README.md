# Weft 2

[Play Weft](https://antiadvocate.github.io/Weft/) · [iPhone releases](https://github.com/Antiadvocate/Weft/releases)

You arrive at a market just before the evening ferry. Marta needs change for the crossing. You can help her, ask a question or go somewhere else. In fifteen minutes the boat is due out, with or without you.

## Play

**Act** describes what you do. **Speak** addresses someone nearby. **Make happen** sets an outcome for one turn. Type “The ferry arrives early” or “There are two moons tonight.” Your character can be an ordinary traveler. People can notice the event without knowing what caused it. The game switches back to Act after that move.

Select a person or choose a target under your text when a pronoun is ambiguous. Open **Changes** to see recorded events. Select a person to change their role or pronouns or inspect private memories. The hourglass advances time. The undo arrow restores a previous moment, up to thirteen moves back.

Try **New world** for a second setting aboard a remote outpost, or choose **Custom** to start from a written brief. The two built-in worlds work locally. Local dialogue and actions use a finite set of rules. Weather, time, moons, injuries, fire, death, recovery, freezing, movement and other supported changes have direct effects. Free-form outcomes stay in the record. Use **Create** for new people or locations that should appear on the map or in the cast.

## Optional writer

Open **Settings** and enter an OpenRouter key and an exact model ID that accepts JSON responses. The writer handles open-ended conversation, custom worlds and consequences beyond local rules. It can update a speaker’s intentions, next destination and trust. It can make prose mistakes. The simulator saves your move before requesting the response, so a refusal, an outage or an interrupted request leaves your move intact. OpenRouter charges may apply. See [data handling](SECURITY.md).

## Saves

**Worlds** lists local stories and imports or exports Weft 2 JSON. Exports omit credentials. Load an export to make a separate copy. Browser and iPhone storage are independent.

Version 2 is a fresh game. It has a different save format, smaller simulation and new test suite. The previous game and tools remain in [the beta 8 source](https://github.com/Antiadvocate/Weft/tree/ios-v1.0.0-beta.8). Version 2 never migrates or deletes those saves. Export old worlds with beta 8 before uninstalling it or changing signing identities.

## Run and test

Use Node 24 and run `npm ci`, then `npm run dev`. For the full suite run `npm run lint:all`, `npm test`, `npm run build`, `node tests/play.mjs`, `node ios/bundle.mjs` and `node ios/test.mjs`. The browser test needs Chromium or Chrome and intercepts model requests locally.

## Turn flow

```mermaid
flowchart LR
  A[Player move] --> B[Resolve targets and witnesses]
  B --> C[Apply events and advance schedules]
  C --> D[Save and display]
  D --> E{Writer enabled?}
  E -->|Yes| F[Request one reaction]
  F --> G[Validate reply and save revision]
  G -->|Valid| H[Append response]
  G -->|Invalid| I[Keep original turn]
  E -->|No| I
```

The rules live in `src/engine.ts`, identities in `src/world.ts`, model requests in `src/writer.ts` and storage in `src/store.ts`. The native app runs the same writer in JavaScriptCore and retains background turn notifications when iOS permits them.
