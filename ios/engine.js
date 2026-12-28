import { engine } from "../src/engine/turn"
import { copy } from "../src/engine/world"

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
  async startTurn({ id, config, revision, job }) {
    const read = () => JSON.parse(weftDisk("get", id, "") || "null")
    // The native host words its progress bar from these names.
    const names = { reading: "reading", time: "undertow", people: "pressure", writing: "narrator", settling: "simulator", remembering: "reflection" }
    try {
      const world = read()
      let at = world?.revision ?? -1
      if (at !== revision) throw Error("The story changed.")
      await engine().perform(job, world ?? undefined, config, {
        signal: controller.signal,
        phase(p) {
          if (names[p]) weftEmit("phase", names[p])
          weftEmit("step", p)
        },
        // Not a string on purpose: the host joins strings together while the app is in the background,
        // and each of these is the whole page so far.
        delta: (text) => weftEmit("page", { text }),
        async commit(next) {
          if ((read()?.revision ?? -1) !== at) throw Error("The story changed.")
          next.revision = at + 1
          const failed = weftDisk("put", id, JSON.stringify(copy(next)))
          if (failed) throw Error(failed.startsWith("!") ? failed.slice(1) : failed)
          at++
          weftEmit("saved", String(at))
        },
      })
      weftFinish({ kind: "completed" })
    } catch (error) {
      weftFinish({ kind: "error", message: error.message })
    }
  },
})
