import { copy, type World } from "./world"
import { enrich, type Config } from "./writer"
type Bridge = { postMessage: (message: Record<string, unknown>) => Promise<any> }
export const host: Bridge | undefined =
  typeof window !== "undefined" && location.protocol === "file:"
    ? (window as any).webkit?.messageHandlers?.weft
    : undefined
const native = async (op: string, key = "", data = "") => host!.postMessage({ op, key, data })
const db = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("weft-living", 1)
    r.onupgradeneeded = () => r.result.createObjectStore("worlds", { keyPath: "id" })
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
async function read<T>(fn: (store: IDBObjectStore) => IDBRequest<T>) {
  const d = await db()
  return new Promise<T>((resolve, reject) => {
    const req = fn(d.transaction("worlds", "readonly").objectStore("worlds"))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    d.close()
  })
}
export async function load(id: string): Promise<World | undefined> {
  return host ? JSON.parse((await native("get", id)) || "null") : read((store) => store.get(id))
}
export async function library() {
  const entries: World[] = host
    ? await Promise.all(
        JSON.parse(await native("list"))
          .filter((id: string) => id.startsWith("save_v2_"))
          .map(load),
      )
    : await read((store) => store.getAll())
  return entries.filter((w) => w?.version === 2).sort((a, b) => b.updated - a.updated)
}
export async function save(w: World, expected?: number) {
  const stale = "Another turn has been saved. Reopen this world from Worlds."
  if (host) {
    if (expected !== undefined && (await load(w.id))?.revision !== expected) throw Error(stale)
    await native("put", w.id, JSON.stringify(w))
    return
  }
  const d = await db()
  return new Promise<void>((resolve, reject) => {
    const tx = d.transaction("worlds", "readwrite"),
      store = tx.objectStore("worlds")
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? Error(stale))
    if (expected === undefined) store.add(w)
    else {
      const req = store.get(w.id)
      req.onsuccess = () => {
        if (req.result?.revision !== expected) tx.abort()
        else store.put(w)
      }
    }
    d.close()
  })
}
export async function reactToTurn(w: World, config: Config, controller: AbortController) {
  if (host) {
    const token = crypto.randomUUID()
    controller.signal.addEventListener("abort", () => void nativeCancel(token), { once: true })
    const result = await host.postMessage({ op: "run", token, id: w.id, config, revision: w.revision })
    if (result?.kind !== "completed") throw Error(result?.message || "Writer interrupted.")
    return (await load(w.id))!
  }
  let expected = w.revision
  const commit = async (next: World) => {
    next.revision = expected + 1
    await save(next, expected)
    expected++
  }
  const updated = await enrich(w, config, controller.signal, commit)
  await commit(updated)
  return updated
}
async function nativeCancel(token: string) {
  await host?.postMessage({ op: "cancel", token })
}
export async function download(w: World) {
  const filename = w.name.replace(/[^\p{L}\p{N} _-]/gu, "") + ".weft.json"
  const json = JSON.stringify(w)
  if (host) return host.postMessage({ op: "export", filename, json })
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }))
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function imported(raw: any): World {
  const error = Error("Choose a Weft 2 world export. Earlier saves work in beta 8.")
  if (raw?.version !== 2 || !Array.isArray(raw.journal) || !raw.journal.length) throw error
  const w: World = copy(raw)
  const valid = (s: unknown) => typeof s === "string"
  function check(v: World | NonNullable<World["journal"][number]["before"]>) {
    if (
      !Number.isSafeInteger(v.clock) ||
      !Array.isArray(v.places) ||
      !v.places[v.place] ||
      !Array.isArray(v.people) ||
      !Array.isArray(v.focus)
    )
      throw error
    if (
      v.journey &&
      (!["outside", "aboard", "airborne"].includes(v.journey.kind) ||
        !valid(v.journey.scene) ||
        (v.journey.vehicle !== undefined && !valid(v.journey.vehicle)))
    )
      throw error
    if (v.belongings && (!Array.isArray(v.belongings) || !v.belongings.every(valid))) throw error
    if (v.clock < 0 || v.clock > 1e9 || !Number.isInteger(v.moons) || v.moons < 0 || v.moons > 3) throw error
    if (
      v.event &&
      (!Number.isInteger(v.event.due) ||
        !v.people[v.event.actor] ||
        !v.places[v.event.location] ||
        !valid(v.event.action) ||
        !valid(v.event.blocked))
    )
      throw error
    for (const pl of v.places)
      if (
        !valid(pl.name) ||
        !valid(pl.scene) ||
        (pl.exits !== undefined &&
          (!Array.isArray(pl.exits) ||
            pl.exits.length > 300 ||
            pl.exits.some((x) => !Number.isInteger(x) || !v.places[x]))) ||
        (pl.traces !== undefined &&
          (!Array.isArray(pl.traces) ||
            pl.traces.length > 2 ||
            pl.traces.some((t) => !Number.isInteger(t?.at) || !valid(t.detail))))
      )
        throw error
    for (const [index, p] of v.people.entries())
      if (
        p.id !== "p" + index ||
        !v.places[p.location] ||
        !v.places[p.destination] ||
        (p.consideredAt !== undefined && (!Number.isInteger(p.consideredAt) || p.consideredAt > v.clock)) ||
        (p.decision !== undefined &&
          (!p.decision ||
            !Number.isInteger(p.decision.at) ||
            !Number.isInteger(p.decision.until) ||
            !Number.isInteger(p.decision.place) ||
            !v.places[p.decision.place] ||
            !valid(p.decision.activity) ||
            !valid(p.decision.model) ||
            !["near", "regional", "distant"].includes(p.decision.detail))) ||
        (p.belief !== undefined && !valid(p.belief)) ||
        (p.localNews !== undefined &&
          (!Array.isArray(p.localNews) ||
            p.localNews.some((n) => !valid(n?.account) || !Number.isInteger(n.turn)))) ||
        !Array.isArray(p.memories) ||
        !p.memories.every(valid) ||
        !Number.isSafeInteger(p.next) ||
        Math.abs(p.next - v.clock) > 100000 ||
        ![p.name, p.role, p.pronouns, p.goal, p.line, p.work, p.state].every(valid)
      )
        throw error
  }
  if (
    !Number.isInteger(w.moons) ||
    w.moons < 0 ||
    w.moons > 3 ||
    w.people.length > 300 ||
    w.places.length > 300
  )
    throw error
  if (![w.player, w.premise, w.name, w.weather].every(valid)) throw error
  if ([w.commonKnowledge, w.known, w.landscape].some((x) => x !== undefined && !valid(x))) throw error
  check(w)
  for (const e of w.journal) {
    if (
      (e.offscreen !== undefined &&
        (!Number.isInteger(e.offscreen?.attempted) || !Number.isInteger(e.offscreen.applied))) ||
      (e.needsReply !== undefined && typeof e.needsReply !== "boolean") ||
      (e.conversation !== undefined && typeof e.conversation !== "boolean") ||
      (e.pending && (!e.command || !e.before || e !== w.journal.at(-1))) ||
      (e.perception !== undefined &&
        (!e.perception || typeof e.perception !== "object" || !Object.values(e.perception).every(valid))) ||
      !Number.isInteger(e.clock) ||
      !w.places[e.place] ||
      !Array.isArray(e.lines) ||
      !e.lines.every(valid) ||
      !Array.isArray(e.targets) ||
      !Array.isArray(e.witnesses) ||
      (e.automatic && !e.automatic.every(valid)) ||
      (e.command && (!valid(e.command.text) || !valid(e.command.mode))) ||
      (e.fact && (!valid(e.fact.text) || !Array.isArray(e.fact.targets) || !Array.isArray(e.fact.witnesses))) ||
      [e.model, e.notice, e.reply].some((v) => v !== undefined && !valid(v))
    )
      throw error
    if (e.before) check(e.before)
  }
  w.id = "save_v2_" + crypto.randomUUID().replaceAll("-", "")
  w.revision = 0
  w.updated = Date.now()
  return w
}
