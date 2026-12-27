import { complete, EmptyCompletion, isCancel, narratorFallback, narratorPrefs } from "../llm";
import { openingMessages } from "./plain";
import { stripScaffolding } from "./echo";
import { storyOnly } from "./prosecheck";
import { salvageProse } from "./turn";
import type { SaveState, TurnHistoryEntry } from "./types";

/** Generate a candidate without touching history. Only the caller can commit it. */
export async function writeOpening(s:SaveState, onRetry?:()=>void):Promise<TurnHistoryEntry> {
  const settings=s.model_settings;
  const selected=settings.narrator_model;
  const writer=narratorPrefs(settings);
  const fallback=narratorFallback(settings);
  const models=fallback ? [selected,fallback] : [selected];
  for (const model of models) {
    const messages=openingMessages(s,model);
    // Retry a blank page once on the chosen model, before any opted-in fallback.
    // Reasoning-capable routes may spend the entire output budget before writing.
    let omitReasoning=false;
    const attempts=model===selected ? 2 : 1;
    for (let attempt=0;attempt<attempts;attempt++) {
      try {
        const budget=attempt ? 8192 : writer.narratorReasoning ? 5000 : 3000;
        const out=await complete(messages,model,"",false,budget,{writer,omitReasoning});
        const candidate=salvageProse(stripScaffolding(out.text,true)).prose.trim();
        if (!candidate) throw new EmptyCompletion(out.truncated);
        const prose=(await storyOnly(candidate,settings.simulator_model,settings.fallback_model)).trim();
        if (!prose) throw new EmptyCompletion(out.truncated);
        return {
          narrator:{selected,requested:out.requested ?? out.model,reported:out.reported},
          turn:0,kind:"opening",player_action:"",narrator_prose:prose,
          summary:"The opening.",offscreen:[],time_label:s.world.current_time,weather:s.world.weather,
        };
      } catch (e) {
        if (isCancel(e)) throw e;
        const unsupported=!writer.narratorReasoning && e instanceof Error &&
          /OpenRouter (400|422).*reasoning/i.test(e.message);
        if (attempt+1<attempts && (e instanceof EmptyCompletion || unsupported)) {
          omitReasoning=unsupported;
          onRetry?.();
          continue;
        }
        if (model!==fallback && fallback) break;
        if (e instanceof EmptyCompletion) {
          const why=e.truncated ? "ran out of output space before writing the opening" : "returned no usable scene";
          throw new Error(model+" "+why+". Your save is unchanged. Retry the opening or choose another narrator in Tuning.");
        }
        throw e;
      }
    }
  }
  throw new Error("No narrator available for the opening.");
}
