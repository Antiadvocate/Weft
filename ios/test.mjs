// Run the shipped WebKit companion in a separate realm with scripted native
// callbacks. Opening the game and committing the move require no model.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import vm from "node:vm"
import { build } from "esbuild"
const app = "build/Payload/Weft.app/"
const source = readFileSync(app + "engine.js", "utf8")
const fixture = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      'import {begin,harbour} from "./src/world"; import {play} from "./src/engine"; globalThis.saved=play(begin(harbour),{text:"I set her ablaze",mode:"Make happen"},"pending");',
  },
  bundle: true,
  write: false,
})
const world = vm.runInNewContext(fixture.outputFiles[0].text + ";saved")
for (const variant of ["lives", "success", "interrupted", "blank", "cancel", "stale", "disk"]) {
  let disk = JSON.stringify(world),
    calls = 0,
    finish
  const result = new Promise((resolve) => {
    finish = resolve
  })
  const sandbox = vm.createContext({
    weftFinish: finish,
    weftDisk: (op, id, data) => {
      assert.equal(id, world.id)
      if (op === "get") return disk
      assert.equal(op, "put")
      if (variant === "disk") return "!Storage full"
      disk = data
      return ""
    },
    weftTimer: () => {},
    weftCancel: () => {},
    weftRequest: (id, url, headers, body) => {
      const sequence = ++calls
      assert.equal(JSON.parse(body).model, "deepseek/fixture")
      assert.equal(headers.Authorization, "Bearer example")
      queueMicrotask(() => {
        if (variant === "cancel") {
          sandbox.stopTurn()
          return
        }
        if (variant === "stale") disk = JSON.stringify({ ...world, revision: 4 })
        const report = {
          view: "Flames.",
          targets: ["p0"],
          state: "burning",
          observations: [{ id: "p1", seen: "Flames!" }],
          speaker: "p1",
        }
        if (sequence >= 2) assert.equal(JSON.parse(disk).people[0].state, "burning")
        const content =
          variant === "blank" || (variant === "interrupted" && calls === 2)
            ? ""
            : JSON.stringify(
                sequence === 1
                  ? report
                  : sequence === 2
                    ? { detail: "Ivar jumps back." }
                    : { activity: "folds a letter", minutes: 8, destination: 3 },
              )
        sandbox.receive(id, "status", "200")
        sandbox.receive(id, "chunk", JSON.stringify({ choices: [{ message: { content } }] }))
        sandbox.receive(id, "end", "")
      })
    },
  })
  vm.runInContext(source, sandbox)
  sandbox.startTurn({
    id: world.id,
    revision: world.revision,
    config: { offscreen: variant === "lives" ? 2 : 0, online: true, key: "example", model: "deepseek/fixture" },
  })
  const status = await result
  const resolved = ["lives", "success", "interrupted"].includes(variant)
  assert.equal(calls, variant === "lives" ? 4 : resolved ? 2 : 1)
  assert.equal(status.kind, ["stale", "disk"].includes(variant) ? "error" : "completed")
  const saved = JSON.parse(disk)
  assert.equal(saved.people[0].state, resolved ? "burning" : "well")
  assert.equal(!!saved.journal[1].pending, !resolved)
  assert.equal(saved.journal.length, 2)
  assert.equal(
    saved.journal[1].automatic?.[0],
    variant === "success" || variant === "lives" ? "Ivar jumps back." : undefined,
  )
  if (variant === "stale") assert.equal(saved.revision, 4)
  if (variant === "interrupted") assert.equal(saved.journal[1].needsReply, true)
  if (variant === "lives") {
    assert.equal(saved.journal[1].offscreen.applied, 2)
    assert.equal(saved.people[3].decision.activity, "folds a letter")
    assert.equal(saved.people[4].decision.detail, "regional")
  }
  assert.ok(!disk.includes("example"))
}
console.log(
  "PASS packaged iOS writer, concurrent offscreen decisions, blank, interrupted reaction, cancellation, stale revision and storage failure",
)
