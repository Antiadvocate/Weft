// The built site in a real browser, with the models answered locally. Nothing leaves the machine.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { answer, jobOf } from "./fake.mjs"

const browser = await chromium.launch().catch(() => chromium.launch({ channel: "chrome" }))
const types = { html: "text/html", js: "text/javascript", css: "text/css", png: "image/png", webmanifest: "application/json" }

const model = (id, name, price, created, more = {}) => ({ id, name, created, context_length: 128000, pricing: { prompt: String(price / 1e6), completion: String((price * 4) / 1e6) }, supported_parameters: ["structured_outputs"], architecture: { output_modalities: ["text"] }, ...more })
const models = [
  model("deepseek/deepseek-v4.1-flash-1214", "DeepSeek: V4.1 Flash", 0.02, 1765700000),
  model("acme/big", "Acme: Big One", 5, 1798000000),
  model("acme/gift", "Acme: Gift", 0, 1700000000),
  model("acme/loose", "Acme: Loose", 0.01, 1700000000, { supported_parameters: [] }),
  model("acme/painter", "Acme: Painter", 1, 1700000000, { architecture: { output_modalities: ["image"] } }),
]

const dot = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
async function session([width, height], colorScheme) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme })
  const p = await context.newPage()
  p.setDefaultTimeout(6000)
  const errors = []
  const twist = {}
  const jobs = []
  const painted = []
  let refuse = ""
  p.on("pageerror", (e) => errors.push(e.message))
  await p.route("**/*", async (route) => {
    const u = new URL(route.request().url())
    if (u.origin === "https://openrouter.ai") {
      if (u.pathname.endsWith("/models")) return route.fulfill({ json: { data: models } })
      if (u.pathname.endsWith("/images")) return (painted.push(route.request().postDataJSON()), route.fulfill({ json: { data: [{ b64_json: dot, media_type: "image/png" }], usage: { cost: 0.01 } } }))
      const { messages, model } = route.request().postDataJSON()
      const job = jobOf(messages[0].content)
      jobs.push([job, model])
      if (refuse === job) return route.fulfill({ status: 402, json: { error: { message: "no credit" } } })
      const said = answer(messages[0].content, messages[1].content, twist)
      const line = (x) => "data: " + JSON.stringify(x) + "\n\n"
      return route.fulfill({ contentType: "text/event-stream", body: line({ model, choices: [{ delta: { content: said } }] }) + line({ choices: [], usage: { cost: 0.001 } }) + "data: [DONE]\n\n" })
    }
    if (u.origin !== "http://localhost") return route.abort()
    const path = u.pathname === "/" ? "/index.html" : u.pathname
    await route.fulfill({ body: await readFile("dist" + path), contentType: types[path.split(".").at(-1)] })
  })
  const button = (name, exact = true) => p.getByRole("button", { name, exact })
  const say = async (text) => {
    await p.getByLabel("What you do").fill(text)
    await button("Send").click()
    await button("Wait").waitFor()
  }
  const wide = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth)

  await p.goto("http://localhost/")
  // A save from the first Weft is on this device, and has to still be there at the end.
  await p.evaluate(
    () =>
      new Promise((done) => {
        const r = indexedDB.open("weft", 1)
        r.onupgradeneeded = () => r.result.createObjectStore("saves", { keyPath: "id" })
        r.onsuccess = () => {
          const tx = r.result.transaction("saves", "readwrite")
          tx.objectStore("saves").put({ id: "save_old", name: "The old place", updated_at: "2026-10-12T05:52:24Z", world_bible: {}, world: { places: { a: { name: "Pier" } }, player_location: "a" }, characters: { char_player: { name: "Ada" }, b: { character_id: "b", name: "Bea", location: "a" } }, history: [{ player_action: "Hi", narrator_prose: "She waved." }] })
          tx.oncomplete = () => (r.result.close(), done())
        }
      }),
  )
  await p.reload()
  await button("The old place", false).click()
  await p.getByText("She waved.").waitFor()
  await button("Stories").click()

  // Start one. No key yet, so it asks for that and keeps what was written.
  await button("Start a story").click()
  await p.getByLabel("Your story").fill("A house by the water")
  await button("Add a key").click()
  await p.getByLabel("OpenRouter key").fill("sk-test")
  await button("Save").click()
  assert.equal(await p.getByLabel("Your story").inputValue(), "A house by the water")
  await button("Build it").click()
  await p.getByText("Bea is at the stove.").waitFor()
  assert.equal(await wide(), 0)

  // A turn, on the model it ships with.
  await say("“Morning.”")
  await p.getByText("“Morning. You’re up early for once.”").waitFor()
  assert.ok(jobs.every(([, model]) => model === "deepseek/deepseek-v4.1-flash-1214"))
  assert.ok(await p.getByText("With you: Bea").isVisible())

  // Choosing models: sorted, searched, filtered, and one picked.
  await button("Stories").click()
  await button("Settings").click()
  await button("The page V4.1 Flash", false).click()
  const listed = () => p.getByRole("list", { name: "The page, models" }).locator("strong").allTextContents()
  await p.getByText("3 models.", { exact: false }).waitFor()
  assert.deepEqual(await listed(), ["Gift", "V4.1 Flash", "Big One"])
  await p.getByLabel("Sort by").selectOption("newest")
  assert.equal((await listed())[0], "Big One")
  await p.getByLabel("Has what Weft needs").uncheck()
  assert.equal((await listed()).length, 4)
  await p.getByLabel("Free only").check()
  assert.deepEqual(await listed(), ["Gift"])
  await p.getByLabel("Free only").uncheck()
  await p.getByLabel("Search models").fill("acme big")
  assert.deepEqual(await listed(), ["Big One"])
  assert.equal(await wide(), 0)
  await p.getByRole("list", { name: "The page, models" }).getByRole("button").click()
  await button("The page Big One", false).waitFor()
  await button("Save").click()
  await button("Mornings", false).first().click()
  jobs.length = 0
  await say("“Tea?”")
  assert.ok(jobs.every(([job, model]) => model === (job === "narrate" ? "acme/big" : "deepseek/deepseek-v4.1-flash-1214")))

  // Failing gives the words back and leaves the story where it was.
  refuse = "mind"
  await p.getByLabel("What you do").fill("“Anyone home?”")
  await button("Send").click()
  await p.getByRole("alert").waitFor()
  assert.equal(await p.getByLabel("What you do").inputValue(), "“Anyone home?”")
  refuse = ""

  // Something it got wrong, and writing it again.
  Object.assign(twist, { narrate: "“I love you,” you say. {Bea}", settle: { put_in_mouth: "I love you" } })
  await button("Send").click()
  await p.getByText("This page has you say something you didn't", { exact: false }).waitFor()
  Object.assign(twist, { narrate: "Rain on the roof. {Bea}", settle: {} })
  await button("Write it again").click()
  await p.getByText("Rain on the roof.").waitFor()
  assert.equal(await p.getByText("I love you").count(), 0)

  // Edit the page, then take it back, and get the words back too.
  await button("Change this page").click()
  await button("Edit it").click()
  await p.getByLabel("This page").fill("Snow on the roof.")
  await button("Keep this version").click()
  await p.getByText("Snow on the roof.").waitFor()
  await button("Change this page").click()
  await button("Take it back").click()
  await p.getByText("Snow on the roof.").waitFor({ state: "detached" })
  assert.equal(await p.getByLabel("What you do").inputValue(), "“Anyone home?”")

  // People: ask one for something, look inside, change them, ask them.
  await button("People").click()
  await button("Bea", false).click()
  await p.getByLabel("In a sentence").fill("She offers Ada a job")
  await button("Ask for it").click()
  await button("Drop").waitFor()
  await p.getByText("What's going on inside them").click()
  await p.getByLabel("Ask them something").fill("Hungry?")
  await button("Ask").click()
  await p.getByText("Honestly, I'm hungry.").waitFor()
  await p.getByText("Change who they are").click()
  await p.getByLabel("Pronouns").fill("they/them")
  await button("Save changes").click()
  await button("Save changes").waitFor({ state: "detached" })
  await button("Everybody").click()
  await p.getByLabel("Name").fill("Dov")
  await p.getByLabel("Who they are").fill("The postman")
  await button("Add them").click()
  await button("Dov", false).waitFor()
  await button("Close").click()

  // Nothing's drawn till it's asked for. Then it's one each, and it's kept.
  assert.equal(painted.length, 0)
  await button("People").click()
  await button("Bea", false).click()
  await button("Draw them").click()
  await p.getByRole("img", { name: "Bea" }).waitFor()
  assert.equal(painted.length, 1)
  await button("Close").click()
  await button("Stories").click()
  await button("Settings").click()
  await p.getByLabel("Draw people and places", { exact: false }).check()
  await button("Save").click()
  await button("Mornings", false).first().click()
  await p.locator("article").getByRole("img", { name: "The Kitchen" }).waitFor()
  assert.equal(await p.locator(".here img").count(), 1)
  assert.equal(painted.length, 2, "Bea's already been drawn")
  await say("“Biscuit?”")
  assert.equal(painted.length, 2)
  assert.equal(await wide(), 0)

  // The story itself.
  await button("Story").click()
  await p.getByLabel("Something that's so").fill("It never snows here")
  await button("Add it").click()
  await p.getByText("It never snows here").waitFor()
  await p.getByLabel("Quiet", { exact: false }).check()
  const saved = p.waitForEvent("download")
  await button("Save to a file").click()
  const file = await (await saved).path()
  const w = JSON.parse(await readFile(file, "utf8"))
  assert.equal(w.people[0].pronouns, "they/them")
  assert.equal(w.people.find((x) => x.name === "Dov").self, "Drives a van.")
  assert.equal(w.pace, "quiet")
  assert.equal(Object.keys(w.pictures).length, 2)
  assert.ok(!JSON.stringify(w.turns).includes("data:image"), "a story isn't carrying them round on every page")
  assert.ok(!JSON.stringify(w).includes("sk-test"))
  await button("Close").click()

  // It's all there after a reload, a file makes a second copy, and deleting takes only one.
  await p.reload()
  await button("Mornings", false).waitFor()
  await p.setInputFiles("input[type=file]", file)
  await p.getByText("Bea is at the stove.").waitFor()
  await p.locator("article").getByRole("img", { name: "The Kitchen" }).waitFor()
  assert.equal(painted.length, 2, "they came with the file")
  await button("Stories").click()
  await button("Mornings", false).first().waitFor()
  assert.equal(await button("Mornings", false).count(), 2)
  await button("Mornings", false).first().click()
  await button("Story").click()
  await p.getByText("Delete this story").click()
  await button("Delete it for good").click()
  await button("Start a story").waitFor()
  await p.waitForFunction(() => [...document.querySelectorAll("strong")].filter((x) => x.textContent === "Mornings").length === 1)
  assert.equal(await button("The old place", false).count(), 2, "the copy, and the original where it always was")
  assert.equal(await wide(), 0)
  assert.deepEqual(errors, [])
  await context.close()
}

try {
  await Promise.all([session([390, 844], "dark"), session([1280, 800], "light")])
  console.log("PASS browser: old story, new story, a turn, models, failure, rewrite, edit, undo, people, story, files, delete")
} finally {
  await browser.close()
}
