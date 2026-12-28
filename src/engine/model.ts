import { parse } from "./text"
import type { Config } from "./types"

export interface Ask {
  model: string
  system: string
  user: string
  max: number
  heat?: number
  /** A JSON schema. The answer is parsed when this is set. */
  shape?: Record<string, unknown>
  signal: AbortSignal
  delta?: (text: string) => void
  wait?: number
  /** Let the model think before it answers, if it can. */
  think?: boolean
}
export interface Answer {
  text: string
  data: any
  cost: number
  model: string
}

export class ModelError extends Error {}

const url = "https://openrouter.ai/api/v1/chat/completions"

/** Every field required and nothing extra, which is what strict providers insist on. */
export function shape(props: Record<string, unknown>): Record<string, unknown> {
  return { type: "object", properties: props, required: Object.keys(props), additionalProperties: false }
}

export type Caller = (config: Config, ask: Ask) => Promise<Answer>

/** Models that won't answer without thinking first. They say so when they're asked not to, and it's remembered. */
const thinkers = new Set<string>()

async function once(config: Config, ask: Ask, plain: boolean, more = 0): Promise<Answer> {
  const think = ask.think || thinkers.has(ask.model)
  const quit = new AbortController()
  const stop = () => quit.abort()
  ask.signal.addEventListener("abort", stop, { once: true })
  if (ask.signal.aborted) quit.abort()
  // The clock restarts whenever something arrives, so a long page is never cut off for being long.
  let late = false
  const expire = () => {
    late = true
    quit.abort()
  }
  let timer = setTimeout(expire, ask.wait ?? 60000)
  try {
    const body: Record<string, unknown> = {
      model: ask.model,
      messages: [
        { role: "system", content: ask.system },
        { role: "user", content: ask.user },
      ],
      // Left to itself a model may think as well, and that comes out of the same allowance.
      max_tokens: (think || plain ? ask.max + 3000 : ask.max) + more,
      stream: true,
      usage: { include: true },
    }
    if (ask.heat !== undefined) body.temperature = ask.heat
    if (!plain) {
      body.reasoning = think ? { effort: "low" } : { enabled: false }
      if (ask.shape)
        body.response_format = {
          type: "json_schema",
          json_schema: { name: "answer", strict: true, schema: ask.shape },
        }
    }
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + config.key, "X-Title": "Weft" },
      body: JSON.stringify(body),
      signal: quit.signal,
    })
    if (!res.ok) {
      const said = await res.text().catch(() => "")
      if (res.status === 401) throw new ModelError("OpenRouter didn't accept the key. Check it in Settings.")
      if (res.status === 402) throw new ModelError("OpenRouter says there isn't enough credit for this.")
      if (res.status === 400 && !think && said.toLowerCase().includes("reasoning is mandatory")) {
        thinkers.add(ask.model)
        throw Object.assign(new ModelError("This model has to think first."), { anew: true })
      }
      if (res.status === 400 || res.status === 404) throw Object.assign(new ModelError(said.slice(0, 300)), { shape: true })
      throw Object.assign(new ModelError(res.status === 429 ? "The model is busy. Try again in a moment, or pick another in Settings." : "OpenRouter answered " + res.status + "."), { again: true, busy: true })
    }
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let left = "",
      text = "",
      cost = 0,
      model = ask.model,
      ended = ""
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      left += decoder.decode(value, { stream: true })
      const lines = left.split("\n")
      left = lines.pop() ?? ""
      for (const line of lines) {
        const at = line.trim()
        if (!at.startsWith("data:")) continue
        const raw = at.slice(5).trim()
        if (!raw || raw === "[DONE]") continue
        // Only the model saying something counts. OpenRouter sends a heartbeat while nothing's happening.
        clearTimeout(timer)
        timer = setTimeout(expire, 45000)
        let chunk: any
        try {
          chunk = JSON.parse(raw)
        } catch {
          continue
        }
        if (chunk.error) throw Object.assign(new ModelError(String(chunk.error.message ?? "The model stopped.")), { again: true })
        if (chunk.model) model = chunk.model
        if (chunk.usage?.cost) cost = chunk.usage.cost
        const piece = chunk.choices?.[0]?.delta?.content
        if (chunk.choices?.[0]?.finish_reason) ended = chunk.choices[0].finish_reason
        if (typeof piece === "string" && piece) {
          text += piece
          ask.delta?.(text)
        }
      }
    }
    if (!text.trim())
      throw Object.assign(new ModelError(ended === "content_filter" ? "The model declined to write this." : "The model sent back nothing."), { again: true, shape: true })
    if (ask.shape && ended === "length") throw Object.assign(new ModelError("The model's answer was cut off."), { again: true })
    return { text: text.trim(), data: ask.shape ? parse(text) : undefined, cost, model }
  } catch (e) {
    if (ask.signal.aborted) throw new ModelError("Stopped.")
    if (late) throw Object.assign(new ModelError("The model took too long to answer."), { again: true })
    if (e instanceof ModelError) throw e
    throw Object.assign(new ModelError(e instanceof SyntaxError ? "The model's answer couldn't be read." : "Couldn't reach OpenRouter."), { again: true })
  } finally {
    clearTimeout(timer)
    ask.signal.removeEventListener("abort", stop)
  }
}

/** One retry, and only for things a retry can fix. */
export const call: Caller = async (config, ask) => {
  if (!config.key) throw new ModelError("Weft needs an OpenRouter key. Add one in Settings.")
  let plain = false
  // Nothing back usually means it was still thinking when the room ran out. So it gets more of it, and
  // then it's asked to just answer.
  let empty = 0
  for (let tries = 0; ; tries++) {
    try {
      // It gets longer after the first time, in case the model's slow and not stuck.
      return await once(config, tries ? { ...ask, wait: undefined, think: ask.think && empty < 2 } : ask, plain, empty * 4000)
    } catch (e: any) {
      if (e.anew && !ask.signal.aborted) {
        tries--
        continue
      }
      if (ask.signal.aborted || !(e.again || e.shape) || tries === 3) throw e
      // An empty answer is worth asking for again the same way before giving up on its form.
      if (e.again && e.shape) empty++
      plain = !!e.shape && (!e.again || tries > 1)
      ask.delta?.("")
      if (e.busy) await new Promise((r) => setTimeout(r, 2500))
    }
  }
}
