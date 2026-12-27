// JavaScriptCore entry point. Reuse the real turn loop, including model routing,
// checkpoints and cancellation. Only the browser APIs that loop uses live here.
import { streamTurn, resumePending } from "../src/lib/api";

class Controller {
  listeners = new Set();
  signal = {
    aborted: false,
    addEventListener: (_, f) => this.listeners.add(f),
    removeEventListener: (_, f) => this.listeners.delete(f),
  };
  abort() {
    if (this.signal.aborted) return;
    this.signal.aborted = true;
    for (const f of this.listeners) f();
    this.listeners.clear();
  }
}

let serial = 0;
const calls = new Map(), timers = new Map();
const controller = new Controller();
const noop = () => {};
Object.assign(globalThis, {
  console: { log: noop, info: noop, warn: noop, error: noop, debug: noop },
  location: { origin: "https://antiadvocate.github.io" },
  AbortController: Controller,
  // URLSession passes complete UTF-8 lines, including their newline.
  TextDecoder: class { decode(value) { return value; } },
  setTimeout(f, ms) {
    const id = ++serial;
    timers.set(id, f);
    weftTimer(id, ms);
    return id;
  },
  clearTimeout(id) { timers.delete(id); },
  fireTimer(id) { timers.get(id)?.(); timers.delete(id); },
  stopTurn() { controller.abort(); },
  receive(id, type, value) { calls.get(id)?.(type, value); },
  fetch(url, { headers, body, signal }) {
    return new Promise((resolve, reject) => {
      const id = ++serial, chunks = [];
      let wake, failure, ended = false;
      const abort = () => {
        weftCancel(id);
        receive(id, "error", "Cancelled");
      };
      async function read() {
        while (!chunks.length && !ended) await new Promise(r => { wake = r; });
        if (failure) throw failure;
        return chunks.length ? { done: false, value: chunks.shift() } : { done: true };
      }
      async function text() {
        let result = "";
        for (;;) {
          const part = await read();
          if (part.done) return result;
          result += part.value;
        }
      }
      calls.set(id, (type, value) => {
        if (type === "status") {
          const status = Number(value);
          resolve({ status, ok: status >= 200 && status < 300, text,
            json: async () => JSON.parse(await text()), body: { getReader: () => ({ read }) } });
        } else if (type === "chunk") chunks.push(value);
        else {
          ended = true;
          if (type === "error") {
            failure = new Error(value);
            if (signal?.aborted) failure.name = "AbortError";
            reject(failure);
          }
          signal?.removeEventListener("abort", abort);
          calls.delete(id);
        }
        wake?.();
        wake = undefined;
      });
      if (signal?.aborted) return abort();
      signal?.addEventListener("abort", abort);
      weftRequest(id, url, headers, body);
    });
  },
  async startTurn({ id, key, endpoint, action, mode, options, resume, decision, preflight }) {
    const journal = "weft:journal:" + id;
    globalThis.localStorage = {
      getItem(k) {
        if (k === "weft-openrouter-key") return key;
        if (k === "weft-local-endpoint") return endpoint;
        return k === journal ? weftDisk("get", id + "::journal", "") || null : null;
      },
      setItem(k, data) { if (k === journal) weftDisk("put", id + "::journal", data); },
      removeItem(k) { if (k === journal) weftDisk("delete", id + "::journal", ""); },
    };
    const events = {
      onPhase: s => weftEmit("phase", s),
      onMeta: m => weftEmit("meta", m),
      onRead: r => weftEmit("read", r),
      onDelta: t => weftEmit("delta", t),
      onInstruction: preflight ? found => weftFinish({kind:"instruction",found}) : undefined,
      onDone: () => weftFinish({kind:"completed"}),
      onError: (message,retry) => weftFinish({kind:"error", message, ...(retry ? {retry} : {})}),
      onCancel: () => weftFinish({kind:"cancel"}),
    };
    try {
      if (resume) {
        const {save, ...result} = await resumePending(id, events, decision);
        weftFinish(result);
      } else {
        await streamTurn(id, action, mode, events, {...options, signal:controller.signal});
      }
    } catch (e) { events.onError(e.message); }
  },
});
