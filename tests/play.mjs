import { chromium } from "playwright"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { existsSync } from "node:fs"
const browser = await chromium.launch(
  existsSync("/usr/bin/chromium") ? { executablePath: "/usr/bin/chromium" } : { channel: "chrome" },
)
try {
  for (const [width, height] of [
    [1360, 900],
    [390, 844],
  ]) {
    const p = await browser.newPage({ viewport: { width, height } })
    const errors = [],
      models = [],
      requests = [],
      queue = [
        undefined,
        {
          view: "A handgun appears in your palm.",
          items: ["handgun"],
          speaker: "p0",
          observations: [{ id: "p0", seen: "A metal object appeared from nowhere." }],
        },
        { detail: "Marta drops the basket.", words: "How did you do that?" },
        { words: "Try the next stall." },
        {},
        { words: "I said the next stall." },
        {
          view: "The coast stretches below.",
          movement: { kind: "airborne", vehicle: "jet" },
          observations: [],
          speaker: "p0",
        },
      ]
    p.on("pageerror", (e) => errors.push(e.message))
    p.setDefaultTimeout(4500)
    await p.route("**/*", async (route) => {
      const u = new URL(route.request().url())
      if (u.origin === "https://openrouter.ai") {
        const payload = route.request().postDataJSON()
        models.push(payload.model)
        requests.push(payload.messages[1].content)
        const input = JSON.parse(payload.messages[1].content)
        const reply = input.self
          ? {
              activity: "seals a letter",
              minutes: 20,
              destination: input.location,
              trace: "A pool of wax cools on the table.",
            }
          : queue.shift()
        return route.fulfill({
          json: { model: "test/served", choices: [{ message: { content: JSON.stringify(reply) } }] },
        })
      }
      if (u.origin !== "http://localhost") return route.abort()
      const path = u.pathname === "/" ? "/index.html" : u.pathname
      await route.fulfill({
        body: await readFile("dist" + path),
        contentType: path.endsWith(".js")
          ? "text/javascript"
          : path.endsWith(".css")
            ? "text/css"
            : path.endsWith(".png")
              ? "image/png"
              : "text/html",
      })
    })
    await p.goto("http://localhost")
    const click = (name) => p.getByRole("button", { name, exact: true }).first().click()
    const shoot = async (stage) => {
      if (process.env.SHOTS) await p.screenshot({ path: "../scratch/" + stage + width + ".png" })
    }
    const move = async (text) => {
      const n = await p.locator("article").count()
      await p.getByLabel("Your move").fill(text)
      await click("Send move")
      await p.locator("article").nth(n).waitFor()
      await p.getByRole("button", { name: "Send move" }).waitFor()
      console.log(width, (await p.locator("article").last().innerText()).replaceAll("\n", " "))
    }
    await p.getByText("Opening scene", { exact: true }).waitFor()
    await shoot("start")
    assert.equal(await p.getByLabel("Your move").getAttribute("placeholder"), "What do you do?")
    await move("I rest my hand on my pocket.")
    await p.getByText(/Recorded offline/).waitFor()
    await click("Undo turn")
    await click("Wait")
    await p.locator("dialog button").filter({ hasText: "15 minutes" }).click()
    await click("Travel")
    await p.locator("dialog button").filter({ hasText: "Old Chapel" }).click()
    await p.getByRole("heading", { name: "Old Chapel" }).waitFor()
    await click("Worlds")
    await click("Fresh arrival")
    await p.locator("dialog select").selectOption("0")
    await click("Enter world")
    await p.getByRole("heading", { name: "Market Square" }).waitFor()
    await click("Settings")
    await p.locator("dialog input[type=password]").fill("test")
    await p.locator("dialog input[placeholder='provider/model']").fill("deepseek/test")
    assert.equal(await p.getByLabel("Offscreen decisions").inputValue(), "2")
    await p.getByLabel("Offscreen decisions").selectOption("0")
    await click("Save settings")
    await move("I make a handgun appear in my hand.")
    await p.reload()
    await click("Retry interpretation")
    await p.getByText("Marta drops the basket.").waitFor()
    assert.doesNotMatch(requests[2], /handgun/)
    await click("Speak")
    await p.getByRole("option", { name: "To Marta" }).waitFor({ state: "attached" })
    await move('"Where do I go?"')
    await p.getByText("“Try the next stall.”").waitFor()
    await move('"Hello?"')
    await p.getByText('"Hello?"', { exact: true }).waitFor()
    await p.reload()
    await click("Retry reply")
    await p.getByText("“I said the next stall.”").waitFor()
    await shoot("replies")
    for (const r of requests.slice(3, 6)) {
      assert.equal(JSON.parse(r).speaker.name, "Marta")
      assert.doesNotMatch(r, /handgun|drops the basket/)
    }
    await move("I leave in a jet to look around.")
    await p.getByRole("heading", { name: "Above Market Square" }).waitFor()
    await p.getByText("The coast stretches below.").waitFor()
    await shoot("jet")
    assert.deepEqual(models, Array(7).fill("deepseek/test"))
    await p.reload()
    await p.getByRole("heading", { name: "Above Market Square" }).waitFor()
    await click("Undo turn")
    await p.getByRole("heading", { name: "Market Square" }).waitFor()
    await click("New world")
    await p.locator("dialog select").selectOption("Pale Meridian")
    await click("Enter world")
    await p.getByRole("heading", { name: "Mess Hall" }).waitFor()
    await click("Settings")
    await p.getByLabel("Offscreen decisions").selectOption("1")
    await shoot("lives")
    await click("Save settings")
    await click("Wait")
    await p.locator("dialog button").filter({ hasText: "5 minutes" }).first().click()
    await p.getByRole("button", { name: "Send move" }).waitFor()
    await click("Worlds")
    await p.getByText(/1 of 1 offscreen decisions/).waitFor()
    await click("Close")
    assert.deepEqual(models, Array(8).fill("deepseek/test"))
    assert.equal(JSON.parse(requests[7]).self.name, "Sora")
    await p.reload()
    await click("Travel")
    await p.locator("dialog button").filter({ hasText: "Airlock" }).click()
    await p.getByText("Sora seals a letter.").waitFor()
    await p.getByText("A pool of wax cools on the table.").waitFor()
    await p.getByRole("button", { name: "Send move" }).waitFor()
    await shoot("returned")
    const previousRequests = requests.length
    await click("Wait")
    await p.locator("dialog button").filter({ hasText: "15 minutes" }).click()
    await p.locator(".date").filter({ hasText: "18:05" }).waitFor()
    await p.getByRole("button", { name: "Send move" }).waitFor()
    assert.equal(requests.length, previousRequests + 1)
    await click("Undo turn")
    await p.locator(".date").filter({ hasText: "17:50" }).waitFor()
    assert.deepEqual(errors, [])
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await p.close()
  }
} finally {
  await browser.close()
}
