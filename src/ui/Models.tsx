import { useEffect, useId, useMemo, useState } from "react"

export interface Model {
  id: string
  name: string
  maker: string
  /** Dollars for a million tokens. */
  reads: number
  writes: number
  /** How much it can hold in its head at once, in tokens. */
  holds: number
  added: number
  /** It can be held to a fixed form of answer, which is how Weft reads what people decide. */
  fits: boolean
}

const cents = (n: number) => (n === 0 ? "free" : "$" + (n >= 10 ? n.toFixed(0) : n >= 0.1 ? n.toFixed(2) : n.toFixed(3)))
const size = (n: number) => (n >= 1e6 ? Math.round(n / 1e5) / 10 + "M" : Math.round(n / 1000) + "K")
/** Weft sends a lot more than it gets back, about eight to one. */
const cost = (m: Model) => m.reads * 8 + m.writes

let kept: Promise<Model[]> | undefined
/** OpenRouter's own list. It's public, so the key isn't sent. */
function all(): Promise<Model[]> {
  kept ??= (async () => {
    const res = await fetch("https://openrouter.ai/api/v1/models")
    if (!res.ok) throw Error("OpenRouter said " + res.status)
    const { data } = await res.json()
    return (data as any[])
      .map((m): Model => {
        const name = String(m.name ?? m.id)
        const colon = name.indexOf(": ")
        const can: string[] = m.supported_parameters ?? []
        return {
          id: String(m.id),
          name: colon > 0 ? name.slice(colon + 2) : name,
          maker: colon > 0 ? name.slice(0, colon) : String(m.id).split("/")[0],
          reads: Number(m.pricing?.prompt) * 1e6,
          writes: Number(m.pricing?.completion) * 1e6,
          holds: Number(m.context_length) || 0,
          added: Number(m.created) || 0,
          fits: can.includes("structured_outputs") || can.includes("response_format"),
          // Batch ones answer hours later, and a price below nothing means it varies.
          ...((m.architecture?.output_modalities ?? ["text"]).includes("text") && !String(m.id).endsWith(":batch") ? {} : { id: "" }),
        }
      })
      .filter((m) => m.id && m.reads >= 0 && m.writes >= 0)
  })()
  kept.catch(() => (kept = undefined))
  return kept
}

const orders = {
  cheapest: { label: "Cheapest", by: (a: Model, b: Model) => cost(a) - cost(b) },
  newest: { label: "Newest", by: (a: Model, b: Model) => b.added - a.added },
  dearest: { label: "Most expensive", by: (a: Model, b: Model) => cost(b) - cost(a) },
  holds: { label: "Longest memory", by: (a: Model, b: Model) => b.holds - a.holds },
  name: { label: "Name", by: (a: Model, b: Model) => a.name.localeCompare(b.name) },
}
type Order = keyof typeof orders
const PAGE = 40

export function ModelPicker({ label, note, value, set }: { label: string; note: string; value: string; set: (id: string) => void }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [models, setModels] = useState<Model[]>([])
  const [failed, setFailed] = useState("")
  const [text, setText] = useState("")
  const [order, setOrder] = useState<Order>("cheapest")
  const [maker, setMaker] = useState("")
  const [free, setFree] = useState(false)
  const [fits, setFits] = useState(true)
  const [shown, setShown] = useState(PAGE)

  const load = () => {
    setFailed("")
    all().then(setModels, (e) => setFailed(e instanceof Error ? e.message : "No connection."))
  }
  useEffect(load, [])
  useEffect(() => setShown(PAGE), [text, order, maker, free, fits])

  const makers = useMemo(() => [...new Set(models.map((m) => m.maker))].sort((a, b) => a.localeCompare(b)), [models])
  const found = useMemo(() => {
    const words = text.toLowerCase().split(" ").filter(Boolean)
    return models
      .filter((m) => (!fits || m.fits) && (!free || cost(m) === 0) && (!maker || m.maker === maker))
      .filter((m) => {
        const all = (m.maker + " " + m.name + " " + m.id).toLowerCase()
        return words.every((w) => all.includes(w))
      })
      .sort(orders[order].by)
  }, [models, text, order, maker, free, fits])

  const now = models.find((m) => m.id === value)
  const typed = text.trim()
  const pick = (id: string) => {
    set(id)
    setOpen(false)
    setText("")
  }
  const price = (m: Model) => (cost(m) === 0 ? "Free" : cents(m.reads) + " in, " + cents(m.writes) + " out")

  return (
    <div className="field picker">
      <label id={id}>{label}</label>
      <p className="note">{note}</p>
      <button className="picked" aria-labelledby={id + " " + id + "v"} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span id={id + "v"}>
          <strong>{now?.name ?? value}</strong>
          <small>{now ? now.maker + " · " + price(now) : value}</small>
        </span>
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="choices">
          <input type="search" aria-label="Search models" placeholder="Search by name or maker" value={text} autoComplete="off" autoCapitalize="off" onChange={(e) => setText(e.target.value)} />
          <div className="sift">
            <select aria-label="Sort by" value={order} onChange={(e) => setOrder(e.target.value as Order)}>
              {Object.entries(orders).map(([k, o]) => (
                <option key={k} value={k}>
                  {o.label}
                </option>
              ))}
            </select>
            <select aria-label="Made by" value={maker} onChange={(e) => setMaker(e.target.value)}>
              <option value="">Any maker</option>
              {makers.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </div>
          <div className="sift">
            <label>
              <input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} /> Free only
            </label>
            <label>
              <input type="checkbox" checked={fits} onChange={(e) => setFits(e.target.checked)} /> Has what Weft needs
            </label>
          </div>
          {failed ? (
            <p className="note" role="alert">
              Couldn't get the list from OpenRouter. {failed} You can still type a model ID above.{" "}
              <button className="quiet" onClick={load}>
                Try again
              </button>
            </p>
          ) : (
            <p className="note" role="status">
              {models.length ? found.length + (found.length === 1 ? " model" : " models") + ". Prices are for a million tokens." : "Getting the list…"}
            </p>
          )}
          <ul aria-label={label + ", models"}>
            {found.slice(0, shown).map((m) => (
              <li key={m.id}>
                <button aria-pressed={m.id === value} onClick={() => pick(m.id)}>
                  <strong>{m.name}</strong>
                  <small>
                    {m.maker} · {price(m)}
                  </small>
                  <small>
                    {size(m.holds)} memory · {new Date(m.added * 1000).toLocaleDateString([], { month: "short", year: "numeric" })}
                  </small>
                </button>
              </li>
            ))}
          </ul>
          {found.length > shown && <button onClick={() => setShown(shown + PAGE)}>Show more</button>}
          {typed.includes("/") && !typed.includes(" ") && !models.some((m) => m.id === typed) && <button onClick={() => pick(typed)}>Use “{typed}” anyway</button>}
        </div>
      )}
    </div>
  )
}
