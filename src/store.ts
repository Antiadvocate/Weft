/** IndexedDB save store. Plain JSON values; comfortably holds image data URLs. */
import type { SaveState } from "./engine/types";
import { enforceWorld } from "./engine/resolution";
import { sanitize, uid } from "./engine/state";

import { disk, ios } from "./ios";

const native = () => !!(ios || globalThis.weftDisk);
// Native writes go through the same queue as the read/compare/write pair.
// The app owns the disk exclusively while its background engine runs.
let pending: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>) {
  const next = pending.then(work, work);
  pending = next.catch(() => {});
  return next;
}
const read = async (id: string): Promise<SaveState | undefined> => native()
  ? JSON.parse(await disk("get", id) || "null")
  : tx("readonly", store => store.get(id));
const write = (s: SaveState) => native()
  ? serial(() => disk("put", s.id, JSON.stringify(s)))
  : tx("readwrite", store => store.put(s));
const remove = (id: string) => native()
  ? serial(() => disk("delete", id))
  : tx("readwrite", store => store.delete(id));

const DB = "weft";
const STORE = "saves";

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "id" }); };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then((db) => new Promise<T>((res, rej) => {
    // A successful request can still be rolled back when the transaction
    // commits (for example, quota exhaustion). Keep the scene journal until then.
    try {
      const transaction = db.transaction(STORE, mode);
      const r = fn(transaction.objectStore(STORE));
      transaction.oncomplete = () => res(r.result as T);
      transaction.onabort = () => rej(transaction.error ?? new Error("Save transaction aborted"));
    } finally { db.close(); }
  }));
}

/**
 * WRITE A SAVE — and do not serialise the whole world twice to do it.
 *
 * This was `store.put(JSON.parse(JSON.stringify(s)))`, which is two full passes over the entire
 * save — every memory, every fact ledger, every base64 portrait and scene illustration, plus the
 * seven snapshot blobs — producing one enormous intermediate string and one complete second copy,
 * and then handing the result to IndexedDB, which structured-clones it AGAIN internally. Three
 * copies of a save that can reach tens of megabytes on a long illustrated campaign.
 *
 * And it runs on EVERY api call, not once a turn: a single turn writes the save many times over.
 * On a big save that is seconds of blocked main thread and hundreds of megabytes of garbage per
 * turn, which is what "it locks up, and then it shuts down" looks like from the outside — the tab
 * stops painting, and on a phone the OS eventually takes the process.
 *
 * The round trip was doing one real job: dropping values structured clone refuses (`undertow` is
 * typed `unknown` and has held class instances). So try the direct write first — IndexedDB does
 * its own clone, correctly, without a string in the middle — and pay for the JSON scrub only on
 * the DataCloneError that says it was needed.
 */
export async function putSave(s: SaveState): Promise<void> {
  enforceWorld(s);
  s.revision = s.story_revision = uid("rev");
  s.updated_at = new Date().toISOString();
  try {
    await write(s);
  } catch (err) {
    if (native() || !(err instanceof DOMException) || err.name !== "DataCloneError") throw err;
    console.warn("[store] save held a value structured clone refused — falling back to a JSON scrub");
    await tx("readwrite", (store) => store.put(JSON.parse(JSON.stringify(s))));
  }
}

/** Optional work loses to any edit. A paid turn may supersede optional
 * enrichment, but never a rollback, deletion, edit or another committed turn. */
export async function commitCurrent(s: SaveState, kind: "background" | "turn"): Promise<boolean> {
  const field = kind === "turn" ? "story_revision" : "revision";
  const expected = s[field];
  const matches = (old?: SaveState) => !!old && old[field] === expected;
  enforceWorld(s);
  s.revision = uid("rev");
  if (kind === "turn") s.story_revision = s.revision;
  s.updated_at = new Date().toISOString();
  if (native()) return serial(async () => {
    if (!matches(await read(s.id))) return false;
    await disk("put", s.id, JSON.stringify(s));
    return true;
  });
  const db = await open();
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    db.close();
    const store = tx.objectStore(STORE);
    const get = store.get(s.id);
    let written = false;
    tx.oncomplete = () => resolve(written);
    tx.onabort = () => reject(tx.error ?? new Error("Save transaction aborted"));
    get.onsuccess = () => {
      if (!matches(get.result)) return;
      try {
        try { store.put(s); }
        catch (err) {
          if (!(err instanceof DOMException) || err.name !== "DataCloneError") throw err;
          store.put(JSON.parse(JSON.stringify(s)));
        }
        written = true;
      } catch (err) { tx.abort(); reject(err); }
    };
  });
}

export async function getSave(id: string): Promise<SaveState | null> {
  const raw = await read(id);
  return raw ? sanitize(raw) : null;
}

export async function deleteSave(id: string): Promise<void> {
  await remove(id);
  if (native()) await remove(id+"::journal");
  // side rows (recovery/backup) carry full state copies incl. image data — deleting the save
  // used to orphan them in IndexedDB forever
  await remove(`${id}::recovery`).catch(() => {});
  await remove(`${id}::backup`).catch(() => {});
  await remove(id+"_continuity::backup").catch(() => {});
}

export async function listSaves(): Promise<{ id: string; name: string; updated_at: string; turn: number; world_name: string }[]> {
  if (native()) {
    const list = [];
    for (const id of JSON.parse(await disk("list")) as string[]) {
      const s = await read(id);
      if (s) list.push({ id, name: s.name, updated_at: s.updated_at, turn: s.world.current_turn, world_name: s.world_bible.name });
    }
    return list.sort((a,b) => b.updated_at.localeCompare(a.updated_at));
  }
  const all = await tx<SaveState[]>("readonly", (store) => store.getAll());
  return (all ?? [])
    .filter((s) => !s.id.includes("::"))  // recovery/backup rows are internal
    .map((s) => ({ id: s.id, name: s.name, updated_at: s.updated_at, turn: s.world.current_turn, world_name: s.world_bible.name }))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

/** ── SAFETY RAILS ─────────────────────────────────────────────────────────────
 * Side rows in the same store, keyed `${id}::recovery` and `${id}::backup`.
 * recovery = the FULL pre-rollback state (snapshots included), written the moment
 * a rollback executes — one level of undo for the "oh fuck" moment.
 * backup   = a rolling checkpoint written every 25 turns, so catastrophic loss is
 * bounded even when no export exists. Neither appears in save lists. */
export async function putSideRow(id: string, kind: "recovery" | "backup", s: SaveState): Promise<void> {
  const clone = JSON.parse(JSON.stringify(s)) as SaveState;
  clone.id = `${id}::${kind}`;
  await write(clone);
}
export async function getSideRow(id: string, kind: "recovery" | "backup"): Promise<SaveState | null> {
  const raw = await read(`${id}::${kind}`);
  if (!raw) return null;
  const s = sanitize(raw);
  s.id = id; // restore under the original identity
  return s;
}
export async function deleteSideRow(id: string, kind: "recovery" | "backup"): Promise<void> {
  await remove(`${id}::${kind}`);
}
