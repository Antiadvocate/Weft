import { enrich } from "../src/writer"

class Controller {
  listeners = new Set()
  signal = {
    aborted: false,
    addEventListener: (_, f) => this.listeners.add(f),
    removeEventListener: (_, f) => this.listeners.delete(f),
  }
  abort() {
    if (this.signal.aborted) return
    this.signal.aborted = true
    for (const f of this.listeners) f()
    this.listeners.clear()
  }
}

let serial = 0
const calls = new Map(),
  timers = new Map()
const controller = new Controller()
const noop = () => {}
Object.assign(globalThis, {
  console: { log: noop, info: noop, warn: noop, error: noop, debug: noop },
  location: { origin: "https://antiadvocate.github.io" },
  AbortController: Controller,
  // URLSession passes complete UTF-8 lines, including their newline.
  TextDecoder: class {
    decode(value) {
      return value
    }
  },
  setTimeout(f, ms) {
    const id = ++serial
    timers.set(id, f)
    weftTimer(id, ms)
    return id
  },
  clearTimeout(id) {
    timers.delete(id)
  },
  fireTimer(id) {
    timers.get(id)?.()
    timers.delete(id)
  },
  stopTurn() {
    controller.abort()
  },
  receive(id, type, value) {
    calls.get(id)?.(type, value)
  },
  fetch(url, { headers, body, signal }) {
    return new Promise((resolve, reject) => {
      const id = ++serial,
        chunks = []
      let wake,
        failure,
        ended = false
      const abort = () => {
        weftCancel(id)
        receive(id, "error", "Cancelled")
      }
      async function read() {
        while (!chunks.length && !ended)
          await new Promise((r) => {
            wake = r
          })
        if (failure) throw failure
        return chunks.length ? { done: false, value: chunks.shift() } : { done: true }
      }
      async function text() {
        let result = ""
        for (;;) {
          const part = await read()
          if (part.done) return result
          result += part.value
        }
      }
      calls.set(id, (type, value) => {
        if (type === "status") {
          const status = Number(value)
          resolve({
            status,
            ok: status >= 200 && status < 300,
            text,
            json: async () => JSON.parse(await text()),
            body: { getReader: () => ({ read }) },
          })
        } else if (type === "chunk") chunks.push(value)
        else {
          ended = true
          if (type === "error") {
            failure = new Error(value)
            if (signal?.aborted) failure.name = "AbortError"
            reject(failure)
          }
          signal?.removeEventListener("abort", abort)
          calls.delete(id)
        }
        wake?.()
        wake = undefined
      })
      if (signal?.aborted) return abort()
      signal?.addEventListener("abort", abort)
      weftRequest(id, url, headers, body)
    })
  },
  async startTurn({ id, config, revision }) {
    // The move is already on disk. Checkpoint its effects before requesting dialogue.
    const load = () => JSON.parse(weftDisk("get", id, ""))
    try {
      const before = load()
      if (before.revision !== revision) throw Error("The story changed.")
      let expected = revision
      const commit = (next) => {
        if (load().revision !== expected) throw Error("The story changed.")
        next.revision = expected + 1
        const result = weftDisk("put", id, JSON.stringify(next))
        if (result.startsWith("!")) throw Error(result.slice(1))
        expected++
      }
      const next = await enrich(before, config, controller.signal, commit)
      commit(next)
      weftFinish({ kind: "completed" })
    } catch (error) {
      weftFinish({ kind: "error", message: error.message })
    }
  },
})
