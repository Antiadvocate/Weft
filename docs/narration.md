# What Warp gets right about a conversation

In a quiet scene, ask a ferryman where the boat is. A useful answer might be “Other side. You missed it.” If he wants to leave, he can pick up his coat. The player can ask another question or let him go. His motives, the town's history and the rest of his schedule can stay private.

## Where the engines differed

I compared Warp at `6db0592` with Weft at `b134475`. Three differences informed the rewrite.

* **Who has the floor?** Warp's `turn.ts`, `conversation.ts` and `speaking.ts` give a one-person exchange a dedicated speaker. Local history follows the people, place and week. A nearby character doesn't automatically get a line. Weft could send full cards for bystanders and feed old prose back as voice guidance.
* **What can the player observe?** Warp's speaker has separate fields for the basis of a reply, the speaker's aim, visible behavior, speech and a pending choice. Only the visible parts reach the player. Weft relied on prose instructions to juggle private goals, scene movement, emotion and dialogue. Directed play added many independent suggestions to the same turn. Several could ask the writer to move in different directions.
* **Who decides what happened?** Warp resolves supported actions in `runActTurn` before the writer describes their effects. This doesn't cover every free-text action. In Weft an attempt could already have a verdict in the turn record while the default narrator had never seen it. That left space for two accounts of the same action.

This comparison suggests a reason for the difference in feel. It cannot establish how often a particular model gets a scene right.

## What changed in Weft

```mermaid
flowchart TD
  A[Player input and current world] --> B[Read the action and resolve applicable rules]
  B --> C[scenePlan.ts selects one priority]
  C --> D[plain.ts builds one scene request]
  E[Current cast and witness information] --> D
  F[Bounded recent history] --> D
  D --> G[Selected narrator streams the scene]
  G --> H[Existing checks and bookkeeping]
  H --> I[World and turn record]
```

The planner gives private thought and author input their own treatment. It checks urgent dangers, powers and resolved attempts before optional scene direction. A routine question gives the addressed person room to answer or act. A private aim can change what they do without becoming a speech. Longer replies still have room when the player asks for detail. The turn record identifies the selected priority.

All narrator modes use the same rules and current state, including the current God mode setting. Directed play still supports optional scene selection. Chatlog keeps its message format. The builder limits recent prose so an old pattern has less opportunity to repeat. Older summaries and world records still support continuity. The tradeoff is that a small detail recorded only in old dialogue may leave the immediate context sooner.

Weft keeps its existing saves, streaming text, model selection, world simulation and bookkeeper. Keeping streamed prose also means that privacy guidance still depends partly on the model. A prompt cannot guarantee that every private fact stays out of dialogue. Previously recorded turns remain as played.

## Offline comparison

Each cell counts characters of message content sent in the first narrator request. The two Weft columns show the old and new builds. Warp is unchanged.

| Scene | Warp | Weft mode | Before | After |
| --- | ---: | --- | ---: | ---: |
| Ferry | 12,249 | Default | 11,159 | 2,850 |
| Ferry | 12,249 | Directed with digest | 88,588 | 2,850 |
| Ferry | 12,249 | Directed with chatlog | 89,133 | 2,932 |
| Gate | 58,726 | Default | 12,726 | 3,904 |
| Gate | 58,726 | Directed with digest | 94,601 | 3,904 |
| Gate | 58,726 | Directed with chatlog | 95,146 | 3,986 |

Warp already sent more text than default Weft for both scenes. The biggest opportunity was deciding which information and instructions belong to this particular turn.

### Method

Use a fresh world in each game with one adult present. In Warp use seed `talk` and the first owned character from a roster of four. In Weft use Lee and Nell on a pier. Start each case independently. Send “Where is the ferry?” in Say or “I snap my fingers and turn the gate to glass.” in Do with God mode enabled in Weft for the gate. Intercept the provider request and sum the JavaScript string lengths of the narrator's message contents. Exclude transport wrappers, other model calls and generated replies.

These are small fixtures in different worlds with simulated model responses. They measure request size only. Token costs, latency and live writing quality need separate tests. Run `node --import tsx tests/scene-plan.ts` to check the shared planner and outgoing Weft requests. See also [the engine map](../tools/engine-map.html).
