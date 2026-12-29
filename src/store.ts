// Where stories live: a database in the browser, or one file each inside the iPhone app.
// Neither the first Weft's saves nor the second's are ever written to from here.

import { bringOver, isOlder } from "./engine/older"
import { engine, type Job } from "./engine/turn"
import type { Config, Hooks, World } from "./engine/types"
import { blank, copy } from "./engine/world"

type Bridge = { postMessage: (message: Record<string, unknown>) => Promise<any> }
export const host: Bridge | undefined =
  typeof window !== "undefined" && location.protocol === "file:" ? (window as any).webkit?.messageHandlers?.weft : undefined
const native = async (op: string, key = "", data = "") => host!.postMessage({ op, key, data })

const open = (name: string, store?: string) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(name, store ? 1 : undefined)
    r.onupgradeneeded = () => {
      if (store) r.result.createObjectStore(store, { keyPath: "id" })
      // Looking for an old library shouldn't leave an empty one behind.
      else r.transaction!.abort()
    }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
const mine = () => open("weft-3", "worlds")

async function ask<T>(d: IDBDatabase, name: string, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const r = fn(d.transaction(name, "readonly").objectStore(name))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
    d.close()
  })
}

export async function load(id: string): Promise<World | undefined> {
  if (host) return JSON.parse((await native("get", id)) || "null") ?? undefined
  return ask(await mine(), "worlds", (s) => s.get(id))
}
export async function library(): Promise<World[]> {
  const all: World[] = host
    ? await Promise.all(JSON.parse(await native("list")).filter((id: string) => id.startsWith("save_v3_")).map(load))
    : await ask(await mine(), "worlds", (s) => s.getAll())
  return all.filter((w) => w?.v === 3).sort((a, b) => b.updated - a.updated)
}

const stale = "This story was changed somewhere else, in another tab maybe. Go back to your stories and open it again."
/** `expected` is the revision this one was made from, so two tabs can't write over each other. */
export async function save(w: World, expected?: number) {
  if (host) {
    if (expected !== undefined && (await load(w.id))?.revision !== expected) throw Error(stale)
    await native("put", w.id, JSON.stringify(w))
    return
  }
  const d = await mine()
  return new Promise<void>((resolve, reject) => {
    const tx = d.transaction("worlds", "readwrite")
    const s = tx.objectStore("worlds")
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? Error(stale))
    if (expected === undefined) s.put(w)
    else {
      const r = s.get(w.id)
      r.onsuccess = () => (r.result?.revision === expected ? s.put(w) : tx.abort())
    }
    d.close()
  })
}
export async function remove(id: string) {
  if (host) return void (await native("delete", id))
  const d = await mine()
  return new Promise<void>((resolve, reject) => {
    const tx = d.transaction("worlds", "readwrite")
    tx.objectStore("worlds").delete(id)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    d.close()
  })
}

/** Save an edit made by hand. */
export async function change(w: World, edit: (w: World) => void): Promise<World> {
  const next = copy(w)
  edit(next)
  next.revision = w.revision + 1
  next.updated = Date.now()
  await save(next, w.revision)
  return next
}

// ---------------------------------------------------------------- doing the work

export interface Watch {
  signal: AbortSignal
  phase: (p: string) => void
  delta: (text: string) => void
  /** Something finished is on disk, and there may be more to come. */
  saved: (w: World) => void
}
const shop = engine()

/** Run one job against a saved story. Everything it finishes is on disk before anybody hears about it. */
export async function perform(job: Job, w: World | undefined, config: Config, watch: Watch): Promise<World> {
  const id = job.kind === "forge" ? job.id : w!.id
  if (host) return away(job, id, w?.revision ?? -1, config, watch)
  let at = w?.revision
  const hooks: Hooks = {
    ...watch,
    commit: async (next) => {
      next.revision = (at ?? -1) + 1
      await save(next, at)
      at = next.revision
      watch.saved(copy(next))
    },
  }
  await shop.perform(job, w, config, hooks)
  return (await load(id))!
}

/** On the phone the same job runs outside the page, so it carries on when the app is put away. */
async function away(job: Job, id: string, revision: number, config: Config, watch: Watch) {
  const token = crypto.randomUUID()
  ;(window as any).weftEvent = (from: string, name: string, value: any) => {
    if (from !== token) return
    if (name === "step") watch.phase(value)
    if (name === "page") watch.delta(value.text)
    if (name === "saved") void load(id).then((w) => w && watch.saved(w))
  }
  const stop = () => void host!.postMessage({ op: "cancel", token })
  watch.signal.addEventListener("abort", stop, { once: true })
  try {
    const result = await host!.postMessage({ op: "run", token, id, revision, config, job })
    if (result?.kind !== "completed") throw Error(watch.signal.aborted ? "Stopped." : result?.message || "That was interrupted.")
    return (await load(id))!
  } finally {
    watch.signal.removeEventListener("abort", stop)
    delete (window as any).weftEvent
  }
}

export const question = shop.question
export const scene = shop.scene
export const newWorldId = () => blank().id

// ---------------------------------------------------------------- files, and the first Weft

export async function download(w: World, pictures: Record<string, string> = {}) {
  let name = ""
  for (const c of w.name) name += '\\/:*?"<>|'.includes(c) ? " " : c
  const filename = name.trim() + ".weft.json"
  const json = JSON.stringify({ ...w, pictures })
  if (host) return void (await host.postMessage({ op: "export", filename, json }))
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }))
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** A file somebody chose. It's always a new copy, and it's only trusted as far as its shape. */
export function read(raw: any): World {
  if (isOlder(raw)) return bringOver(raw)
  if (raw?.version === 2) throw Error("That's a Weft 2 story. There isn't enough of a person in those to bring across.")
  if (raw?.v !== 3 || !Array.isArray(raw.people) || !Array.isArray(raw.turns) || !raw.turns.length) throw Error("That isn't a Weft story.")
  const fresh = blank()
  const w: World = { ...fresh, ...copy(raw), id: fresh.id, revision: 0, updated: Date.now() }
  // They're kept somewhere else.
  delete (w as any).pictures
  for (const key of ["truths", "wishes", "places", "here", "chapters", "coming", "dropped", "asking"] as const) if (!Array.isArray(w[key])) throw Error("That Weft story is damaged.")
  for (const p of w.people) if (typeof p?.id !== "string" || typeof p.name !== "string" || !Array.isArray(p.diary) || !Array.isArray(p.marks)) throw Error("That Weft story is damaged.")
  for (const t of w.turns) {
    if (typeof t?.prose !== "string" || !Array.isArray(t.acts) || !Array.isArray(t.witnesses) || !Array.isArray(t.changes)) throw Error("That Weft story is damaged.")
    delete t.before
  }
  return w
}

export interface Old {
  id: string
  name: string
  when: number
  open: () => Promise<any>
}
/** Stories from the first Weft that are still on this device. */
export async function older(): Promise<Old[]> {
  try {
    let all: any[]
    if (host) {
      const ids: string[] = JSON.parse(await native("list")).filter((id: string) => !id.startsWith("save_v2_") && !id.startsWith("save_v3_"))
      all = await Promise.all(ids.map(async (id) => JSON.parse((await native("get", id)) || "null")))
    } else {
      const d = await open("weft")
      if (!d.objectStoreNames.contains("saves")) return d.close(), []
      all = await ask(d, "saves", (s) => s.getAll())
    }
    return all
      .filter(isOlder)
      .map((x) => ({ id: String(x.id ?? x.save_id ?? x.name), name: String(x.name ?? "An older story"), when: Date.parse(x.updated_at ?? x.last_played ?? "") || 0, open: async () => x }))
      .sort((a, b) => b.when - a.when)
  } catch {
    return []
  }
}

// ---------------------------------------------------------------- settings

export const deepseek = "deepseek/deepseek-v4.1-flash-1214"
const place = "weft-3-settings"
export function settings(): Config {
  const base: Config = { key: "", people: deepseek, page: deepseek, record: deepseek }
  try {
    const kept = { ...base, ...JSON.parse(localStorage.getItem(place) || "{}") }
    // Whoever played before has already been asked for this once.
    if (!kept.key) kept.key = localStorage.getItem("weft-openrouter-key") ?? ""
    return kept
  } catch {
    return base
  }
}
export const keep = (c: Config) => localStorage.setItem(place, JSON.stringify(c))
