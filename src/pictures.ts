// One picture of each person and each place, made once and kept, so a face stays the same face.
// They live beside the story and not in it: the story's copied on every page, and pictures are heavy.

import { paint } from "./engine/model"
import type { Config, World } from "./engine/types"
import { copy } from "./engine/world"
import { host, scene } from "./store"

export type Pictures = Record<string, string>
export const ofPlace = (name: string) => "at " + name.toLowerCase()

const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("weft-3-pictures", 1)
    r.onupgradeneeded = () => r.result.createObjectStore("pictures", { keyPath: "id" })
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
const native = async (op: string, id: string, data = "") => host!.postMessage({ op, key: id + "::pictures", data })

export async function load(id: string): Promise<Pictures> {
  if (host) return JSON.parse((await native("get", id)) || "{}")
  const d = await open()
  return new Promise((resolve, reject) => {
    const r = d.transaction("pictures").objectStore("pictures").get(id)
    r.onsuccess = () => resolve(r.result?.all ?? {})
    r.onerror = () => reject(r.error)
    d.close()
  })
}
async function write(id: string, all: Pictures | undefined) {
  if (host) return void (await (all ? native("put", id, JSON.stringify(all)) : native("delete", id)))
  const d = await open()
  return new Promise<void>((resolve, reject) => {
    const tx = d.transaction("pictures", "readwrite")
    const s = tx.objectStore("pictures")
    if (all) s.put({ id, all })
    else s.delete(id)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    d.close()
  })
}
/** One after another, each onto what's there, so two that finish together both stay. */
let line: Promise<unknown> = Promise.resolve()
export function keep(id: string, some: Pictures): Promise<void> {
  const next = line.then(async () => write(id, { ...(await load(id)), ...some }))
  line = next.catch(() => {})
  return next
}
export const forget = (id: string) => write(id, undefined)

/** Whatever came back in a story file, if it's really pictures. */
export function sound(raw: unknown): Pictures {
  const all: Pictures = {}
  if (raw && typeof raw === "object") for (const [k, v] of Object.entries(raw)) if (typeof v === "string" && v.startsWith("data:image/jpeg;base64,")) all[k] = v
  return all
}

/** Small enough to keep a whole town of them. */
async function shrink(src: string): Promise<string> {
  const img = new Image()
  img.src = src
  await img.decode()
  const by = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight))
  const c = document.createElement("canvas")
  c.width = Math.round(img.naturalWidth * by)
  c.height = Math.round(img.naturalHeight * by)
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL("image/jpeg", 0.82)
}

/** `who` is somebody's id. Left out, it's the place the player's in. */
export async function draw(w: World, who: string | undefined, config: Config, signal: AbortSignal) {
  const seen = copy(w)
  const before = seen.spent
  const text = await scene(seen, who, config, { signal })
  const got = await paint(config, text, who ? "1024x1024" : "1536x1024", signal)
  return { src: await shrink(got.src), cost: seen.spent - before + got.cost }
}
