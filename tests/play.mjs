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
      models = []
    p.on("pageerror", (e) => errors.push(e.message))
    p.setDefaultTimeout(4500)
    await p.route("**/*", async (route) => {
      const u = new URL(route.request().url())
      if (u.origin === "https://openrouter.ai") {
        const payload = route.request().postDataJSON()
        models.push(payload.model)
        const reply =
          models.length === 1 ? { detail: "Nothing happens." } : { detail: "Cold mist beads on the hatch." }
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
      console.log(width, (await p.locator("article").last().innerText()).replaceAll("\n", " "))
    }
    await p.getByText("Opening scene", { exact: true }).waitFor()
    await shoot("start")
    assert.equal(await p.getByLabel("Your move").getAttribute("placeholder"), "What do you do?")
    await move("I hand her three coins.")
    await p.getByText(/counts the coins/).waitFor()
    await click("Make happen")
    await move("The ferry arrives early.")
    await p.getByText(/A horn sounds/).waitFor()
    await click("Undo turn")
    await p.getByText(/A horn sounds/).waitFor({ state: "detached" })
    await click("Undo turn")
    await p.getByText(/counts the coins/).waitFor({ state: "detached" })
    await click("Speak")
    await move("What’s your name?")
    await click("Act")
    await move("I snap my fingers and set her ablaze. And go back to my music.")
    await p.getByText("Fire engulfs Marta.", { exact: true }).waitFor()
    await move("I set all of them on fire. Using my god like power.")
    await p.getByText("Fire engulfs Marta, Ivar, Pelle.", { exact: true }).waitFor()
    await shoot("fire")
    await p.reload()
    await p.getByText("Fire engulfs Marta, Ivar, Pelle.", { exact: true }).waitFor()
    await move("I restore everyone to life.")
    await click("Travel")
    await p.locator("dialog button").filter({ hasText: "Old Chapel" }).click()
    await p.getByRole("heading", { name: "Old Chapel" }).waitFor()
    await click("Make happen")
    await move("I bring a second moon into the sky.")
    assert.equal(await p.getByLabel("Your move").getAttribute("placeholder"), "What do you do?")
    await click("Undo turn")
    await p.getByText("I bring a second moon into the sky.").waitFor({ state: "detached" })
    await click("New world")
    await p.locator("dialog select").selectOption("Pale Meridian")
    await click("Enter world")
    await p.getByRole("heading", { name: "Mess Hall" }).waitFor()
    await shoot("space")
    await click("Settings")
    await p.locator("dialog input[type=password]").fill("test")
    await p.locator("dialog input[placeholder='provider/model']").fill("deepseek/test")
    await click("Save settings")
    await move("I freeze Jun")
    await p.getByText(/Move saved/).waitFor()
    await p.getByText("Jun freezes in place.").waitFor()
    await click("Make happen")
    await move("I bring back the moon")
    await p.getByText("Cold mist beads on the hatch.").waitFor()
    assert.deepEqual(models, ["deepseek/test", "deepseek/test"])
    await p.reload()
    await p.getByText("Cold mist beads on the hatch.").waitFor()
    await click("Worlds")
    await p.locator("dialog button").filter({ hasText: "Greyhaven" }).click()
    await p.getByRole("heading", { name: "Old Chapel" }).waitFor()
    assert.deepEqual(errors, [])
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await p.close()
  }
} finally {
  await browser.close()
}
