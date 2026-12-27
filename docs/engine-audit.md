# Weft engine audit

[Explore the engine map](https://antiadvocate.github.io/Weft/engine-map.html) · [Continuity regression tests](../tests/automatic-continuity.ts)

## How a scene becomes a fact

A single mistake can reach several later prompts. For example, a writer can put a destroyed key back in someone's hand. If the recorder accepts the sentence, the key may return in summaries, recent scenes, memories and later actions. The safest time to catch this is before any of those writes.

| Boundary | Code to inspect | What can go wrong | Protection |
| --- | --- | --- | --- |
| Player → action reader | [actionread](../src/engine/actionread.ts), [conversation](../src/engine/conversation.ts) | The description of an attack can survive while the danger flag is empty. | Show the outward action and recent injuries alongside the tags. Exclude private thoughts from the fallback excerpts. |
| Simulation → narrator | [turn](../src/engine/turn.ts), [resolution](../src/engine/resolution.ts), [physical](../src/engine/physical.ts) | An old character card or a familiar routine can dominate current circumstances. | Share recent physical effects with the narrator and recorder. Let witnesses choose different responses. |
| Writer → recorder | [schema](../src/engine/schema.ts), [prosecheck](../src/engine/prosecheck.ts) | The bookkeeper may agree with impossible prose. A partial rewrite could replace the initial record. | Ask for a specific offending sentence. One rewrite is allowed. Require a complete record. If excision is necessary, record the surviving prose again and use its review fields. |
| Recorder → characters | [reconcile](../src/engine/reconcile.ts), [turn](../src/engine/turn.ts) | A title changes, a victim is recorded twice or an offstage marker is mistaken for a journey. | Require evidence for a shortened title. Preserve known travel and custody limits. Permit an existing wound to be updated by its owner and ID. |
| Save → import or rewind | [state](../src/engine/state.ts), [api](../src/lib/api.ts) | An old snapshot carries a different campaign ID. Cleanup can prune a live role. A missing location can be assigned arbitrarily. | Restore into the active save. Check for repairable identity splits before cleanup. Keep unknown occupants offstage unless prior presence says otherwise. |
| Stream → crash recovery | [api](../src/lib/api.ts), [iOS entry](../ios/engine.js) | A discarded draft or its relay job can survive the rewrite. A rollback can land on the same turn number. | Reset the journal on restream. Check the story revision and turn on resume. A turn that never advanced cannot issue a successful save callback. |
| Turn → storage | [store](../src/store.ts), [Play](../src/views/Play.tsx) | Optional work finishes after a later turn, rollback or deletion and replaces the world. | Run optional jobs in sequence. Check the revision and write in one IndexedDB transaction. Serialize the corresponding calls in the native JS runtime. |

## What the automatic repair can decide

Weft rechecks local saves when opened and imported. An old automatic death can be undone when the original scene, summary and detector metadata identify an errand, with no conflicting injury, correction or later mention. A recent duplicate can be rejoined when a unique previous occupant, a recorded travel rejection, an injury, the closing scene and an otherwise empty provisional record agree. Unknown structural references block that merge. Repair leaves player actions and narration alone.

Before those migrations, Weft saves a local checkpoint. Tuning → Data lists recent repairs and can put a pre-repair copy in the library. That copy skips legacy repair. The checkpoint is separate from rollback recovery, excluded from exports and removed with the campaign. If there is no room for it, Weft skips the migration. Ordinary live rewrites use the existing turn history and snapshot system.

The physical record retains up to three excerpts per accepted turn, each 12–240 characters, verified against narration outside double quotes. At prompt time it considers ten visible turns and sends up to six recent changes from the same place. A later event can retire a change by ID. Time skips and cleared context break the chain. When records are sparse, up to three recent opening lines can supply context if the current cast witnessed them. A quote verifies what was written. The model still judges what happened, who understood it and whether a contradiction exists. The feature adds prompt text and can trigger the existing retry. It adds no permanent review call.

## Structure and remaining risks

At this revision the map scans 170 files including 122 engine modules. Three static import cycles were removed. Schedule and state now share ID generation. Facts and memory share fact validation. Character intent and the turn loop share speaker interpretation. The standalone coverage audit in `src/engine/audit.ts` is outside the game entry graph. Its diagnostic probes should stay off the live save.

The largest remaining concentration of responsibility is `turn.ts`. It coordinates prompts, streaming, retries, simulation, mutation and history. The API also handles UI edits, imports and long-running jobs. The next useful split is to isolate draft acceptance from world mutation and test each with recorded inputs. Ordinary manual editors still rely on single-user sequencing. A turn can supersede optional results. The web relay can finish narration while the browser is suspended, but completion of the web turn still requires the client. Native background execution depends on the operating system.

## Reproduce the review

Run `npm ci` and `npm run build` to generate `dist/engine-map.html` or use `node tools/engine-map.mjs /tmp/weft-map.html` for the map alone. Select a stage, then a file. The inspector follows dependencies in either direction and links selected operations to source lines. The labeled platform connections and process order are curated. Static links exclude external packages. Direct write counts use syntax and omit indirect mutations through aliases. A dependency scan cannot establish behavioral correctness.

Run `npm run lint`, `npm run lint:tests`, `node --import tsx tests/automatic-continuity.ts` and `node --import tsx tests/world-integrity.ts`. For the bundled native engine, use `node ios/bundle.mjs && node ios/test.mjs`. The scripted model exercises the turn loop without sending a campaign to a provider. Check background notification delivery separately on hardware.
