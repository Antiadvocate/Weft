import { awake, here, type Command, type Person, type World } from "./world"
import type { Reading } from "./resolution"

// An established conversation can survive a reload or a missing reply from an older save.
// Never select a listener by matching names, quotes or phrases in the player's text.
export function partner(w: World) {
  if (w.stopped) return
  const present = here(w).filter(awake)
  if (present.length === 1) return present[0]
  const previous = w.journal.at(-1)
  if (previous?.moved) return
  const id =
    previous?.voice ?? (previous?.command?.mode === "Speak" && w.focus.length === 1 ? w.focus[0] : undefined)
  return present.find((p) => p.id === id)
}

export async function speech(
  w: World,
  c: Command,
  choose: (people: Person[]) => Promise<unknown>,
): Promise<Reading> {
  const listeners = here(w).filter(awake)
  const empty = { view: "", observations: [], minutes: 1 }
  if (!listeners.length || w.stopped) return empty
  const group = c.target === "all"
  const direct = c.target && !group ? listeners.find((p) => p.id === c.target) : partner(w)
  const id = direct?.id ?? (await choose(listeners))
  const respondent = listeners.find((p) => p.id === id)
  if (!respondent) throw Error("Choose a listener from the Target menu and send again.")
  const audience = group ? listeners : [respondent]
  return {
    ...empty,
    speaker: respondent.id,
    targets: audience.map((p) => p.id),
    observations: audience.map((p) => ({ id: p.id, seen: "", heard: c.text })),
  }
}
