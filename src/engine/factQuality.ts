import { collapseSpaces } from "./text";

/** LEDGER QUALITY GATE — a fact must stand alone, cold, to a stranger reading the ledger.
 *  "She's good at that" is not a fact; it is a pronoun pointing at a vanished moment. Rejects:
 *  bare-pronoun subjects, quoted dialogue lines, sub-6-word fragments, and transient states.
 *  Deterministic on purpose — the gate itself must never hallucinate. */
export function factGate(content: string): { ok: boolean; why?: string } {
  const f = content.trim();
  const tokens = f ? collapseSpaces(f).split(" ") : [""];
  const first = [...(tokens[0] ?? "").toLowerCase()].filter((ch) => (ch >= "a" && ch <= "z") || ch === "'").join("");
  if (["she", "he", "they", "it", "her", "his", "their", "she's", "he's", "they're", "it's"].includes(first))
    return { ok: false, why: "the subject is a bare pronoun, so nobody can tell who this is about" };
  if (tokens.length < 6) return { ok: false, why: "a fragment that's too short to mean anything on its own" };
  if (f.includes('"') || f.startsWith("'") || f.startsWith("“")) return { ok: false, why: "quoted dialogue, so state the claim in your own words instead, and keep quotes for the anchor" };
  if (/\b(currently|right now|at this moment|for now|is making (her|his|their) way)\b/i.test(f))
    return { ok: false, why: "a passing state that's true today and gone tomorrow, which makes it a memory, not a fact" };
  return { ok: true };
}

/** Fuzzy near-duplicate merge: high content-word overlap keeps ONE entry — the more detailed. */
function contentWords(x: string): Set<string> {
  const stop = new Set(["the","a","an","and","or","of","in","on","to","is","are","was","were","has","have","had","that","this","with","for","at","by","from","her","his","their","she","he","they","it","i","my","me","who","about","as","be"]);
  const kept = [...x.toLowerCase()].map((ch) => ((ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9") || ch === "'" ? ch : " ")).join("");
  return new Set(kept.split(" ").filter((w) => w.length > 2 && !stop.has(w)));
}
export function factOverlap(a: string, b: string): number {
  const A = contentWords(a), B = contentWords(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const w of A) if (B.has(w)) inter++;
  return inter / Math.min(A.size, B.size);
}
