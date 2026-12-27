# How Weft handles space and privacy

## One turn

1. The narrator receives the layout, the immediate situation, recent witness limits and outward behaviour. A character's existing intent pass can read their own private business. The bookkeeper receives the hidden plan and records changes in the same request it uses for the rest of the turn.
2. The recorder quotes movement, changes of audience and consequential actions separately. The engine checks the quotes against the accepted scene and orders them by their position in the text. Someone who spoke at the start stays there unless the prose supports moving them. A travelling companion needs evidence of travelling together.
3. The engine checks who could perceive each incident. A nearby witness can learn a fact. A distant observer can learn that a large change happened or hear indistinct shouting. A private aside has an intended recipient. A person whose only evidence is a report carries that source in their memory.
4. The world clock advances. A plan with a destination has a delay, travel and an arrival. A messenger can deliver a known report only when both people are alive and occupy the same place. A held character cannot leave on an errand. Silence prevents delivery. A private goal can persist without a scheduled action.
5. The turn and its witness list enter history together. The narrator can use a partial witness's memories, but the full conversation is shared only with people recorded throughout the encounter.

## Practical limits

Positions represent places, including individual rooms. People at the same place share its position. Terrain, weather, lighting, noise and doors approximate visibility and hearing. A building blocks a ray within six metres of its centre if the ray passes below its roof. Walking time uses authored connections and distances where available. The map draws straight links and shows travel progress at each clock update. The simulation advances on story time, including skips.

The engine checks where a quote occurs and who could perceive it. The writer and bookkeeper still interpret what it means. They can omit an event, mistake a motive or place a landmark badly. An estimated point alone never grants a witness in a different location. Editing the map changes future decisions. It leaves accepted scenes alone.

## Verification

Run `node --import tsx tests/geography.ts` with tsx installed. The test uses synthetic characters and a mock provider for a complete turn. The browser check runs separately in CI with Chrome and Playwright. It exercises the real map component and browser save store at phone width.
