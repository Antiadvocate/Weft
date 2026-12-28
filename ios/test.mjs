// Run the packaged engine the way the phone does: no page, no fetch, only the native callbacks.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import vm from "node:vm"
import { answer, jobOf } from "../tests/fake.mjs"

const source = readFileSync("build/Payload/Weft.app/engine.js", "utf8")
const config = { key: "example-key", people: "people/m", page: "page/m", record: "record/m" }

/** One job, start to finish, in a realm of its own. `on` can interfere with a request or a write. */
function run(job, disk, { on = () => undefined, put = () => "", revision } = {}) {
  return new Promise((resolve) => {
    const seen = { jobs: [], events: [], puts: 0 }
    const sandbox = vm.createContext({
      weftFinish: (result) => resolve({ result, disk, ...seen }),
      weftEmit: (name, value) => seen.events.push([name, value]),
      weftDisk(op, id, data) {
        if (op === "get") return disk
        const failed = put(++seen.puts)
        if (!failed) disk = data
        return failed
      },
      weftTimer: () => {},
      weftCancel: () => {},
      weftRequest(id, url, headers, body) {
        assert.equal(url, "https://openrouter.ai/api/v1/chat/completions")
        assert.equal(headers.Authorization, "Bearer example-key")
        const { messages } = JSON.parse(body)
        const kind = jobOf(messages[0].content)
        seen.jobs.push(kind)
        queueMicrotask(() => {
          const said = on(kind, sandbox) ?? answer(messages[0].content, messages[1].content)
          if (said === false) return
          sandbox.receive(id, "status", "200")
          const half = Math.floor(said.length / 2)
          for (const content of [said.slice(0, half), said.slice(half)]) sandbox.receive(id, "chunk", "data: " + JSON.stringify({ model: "served/m", choices: [{ delta: { content } }] }) + "\n")
          sandbox.receive(id, "chunk", "data: " + JSON.stringify({ choices: [], usage: { cost: 0.001 } }) + "\n")
          sandbox.receive(id, "chunk", "data: [DONE]\n")
          sandbox.receive(id, "end", "")
        })
      },
    })
    vm.runInContext(source, sandbox)
    sandbox.startTurn({ id: "save_v3_test", config, job, revision: revision ?? (disk ? JSON.parse(disk).revision : -1) })
  })
}
const play = { kind: "play", typed: "“Morning.”" }

const made = await run({ kind: "forge", brief: "a house", id: "save_v3_test" }, "")
assert.equal(made.result.kind, "completed")
assert.equal(JSON.parse(made.disk).id, "save_v3_test")

const good = await run(play, made.disk)
assert.equal(good.result.kind, "completed", good.result.message)
const w = JSON.parse(good.disk)
assert.equal(w.turns.length, 2)
assert.ok(w.turns[1].settled)
assert.ok(w.turns[1].prose.includes("“Morning. You're up early for once.”"), w.turns[1].prose)
assert.deepEqual(good.jobs.filter((x) => x !== "check"), ["read", "mind", "narrate", "keep", "keep", "settle"])
// What people say is checked, and so is the page, and both before the page is out.
assert.ok(good.jobs.indexOf("check") < good.jobs.indexOf("narrate") && good.jobs.lastIndexOf("check") > good.jobs.indexOf("narrate"))
assert.ok(good.jobs.lastIndexOf("check") < good.jobs.indexOf("settle"))
assert.ok(good.events.some(([name, v]) => name === "page" && v.text.includes("kettle")))
assert.ok(!good.events.some(([name]) => name === "delta"))
assert.ok(!good.disk.includes("example-key"))

// The page is on disk before anything's worked out from it, so losing the rest loses nothing.
const cut = await run(play, made.disk, { on: (kind, s) => (kind === "settle" ? (s.stopTurn(), false) : undefined) })
assert.equal(cut.result.kind, "completed")
assert.equal(JSON.parse(cut.disk).turns.length, 2)
assert.equal(JSON.parse(cut.disk).turns[1].settled, false)
const next = await run(play, cut.disk)
assert.ok(JSON.parse(next.disk).turns.every((t) => t.settled))

const stopped = await run(play, made.disk, { on: (kind, s) => (kind === "mind" ? (s.stopTurn(), false) : undefined) })
assert.equal(stopped.result.kind, "error")
assert.equal(stopped.disk, made.disk)

const full = await run(play, made.disk, { put: () => "!Storage full" })
assert.equal(full.result.message, "Storage full")
const stale = await run(play, made.disk, { revision: 40 })
assert.equal(stale.result.message, "The story changed.")
assert.equal(stale.jobs.length, 0)

console.log("PASS packaged iPhone engine: new story, a turn, interrupted, stopped, storage full, stale")
