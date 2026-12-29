import { useState } from "react"
import type { World } from "../engine/types"
import { newId } from "../engine/world"
import { ofPlace } from "../pictures"
import type { Drawing } from "./Cast"
import { Field, Picture, Sheet, Sure } from "./parts"

type Change = (edit: (w: World) => void) => Promise<void>
const paces = [
  ["quiet", "Quiet", "Nobody turns up unless you go looking."],
  ["ordinary", "Ordinary", "People get in touch when they have a reason to, and things happen now and then."],
  ["eventful", "Eventful", "The same, about twice as often."],
] as const

export function Story({ w, change, close, save, remove, openSettings, pictures }: { w: World; change: Change; close: () => void; save: () => void; remove: () => void; openSettings: () => void; pictures: Drawing }) {
  const [d, set] = useState({ name: w.name, premise: w.premise, common: w.common, tongue: w.tongue, style: w.style, you: { ...w.you } })
  const [truth, setTruth] = useState("")
  const [want, setWant] = useState("")
  const [question, setQuestion] = useState("")
  const stopped = w.turns.flatMap((t) => t.caught ?? []).slice(-12).reverse()
  const dirty = JSON.stringify(d) !== JSON.stringify({ name: w.name, premise: w.premise, common: w.common, tongue: w.tongue, style: w.style, you: w.you })
  const you = (k: keyof World["you"]) => (s: string) => set({ ...d, you: { ...d.you, [k]: s } })
  const world = w.wishes.filter((x) => !x.who && x.done === undefined)
  return (
    <Sheet title="Story" close={close}>
      <section>
        <h3>Ask for something</h3>
        <p className="note">It happens on the next page, however it would naturally happen. To ask for something from one person, open them in People.</p>
        <Field label="What should happen next" value={want} set={setWant} rows={2} />
        <button
          disabled={!want.trim()}
          onClick={() => {
            const text = want.trim()
            setWant("")
            void change((n) => n.wishes.push({ id: newId(n, "w"), text, kind: "next" }))
          }}
        >
          Ask for it
        </button>
        <ul className="lines">
          {world.map((x) => (
            <li key={x.id}>
              <span>{x.text}</span>
              <button className="quiet" onClick={() => change((n) => void (n.wishes = n.wishes.filter((y) => y.id !== x.id)))}>
                Drop
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3>Always so</h3>
        <p className="note">These hold whatever else happens. If everybody knows one, the people in the story know it too.</p>
        <ul className="lines">
          {w.truths.map((x, i) => (
            <li key={i}>
              <span>{x.text}</span>
              <label>
                <input type="checkbox" checked={x.open} onChange={() => change((n) => void (n.truths[i].open = !x.open))} /> Everybody knows
              </label>
              <button className="quiet" onClick={() => change((n) => void n.truths.splice(i, 1))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        <Field label="Something that's so" value={truth} set={setTruth} rows={2} />
        <button
          disabled={!truth.trim()}
          onClick={() => {
            const text = truth.trim()
            setTruth("")
            void change((n) => n.truths.push({ text, open: true }))
          }}
        >
          Add it
        </button>
      </section>

      <section>
        <h3>The watcher</h3>
        <p className="note">Everything's checked against your world before you see it, and written again if it doesn't fit. These are the questions it asks, besides whether anybody knows something they couldn't and whether anything's there that couldn't exist yet. They change when your rules do.</p>
        <ul className="lines">
          {(w.watch?.asks ?? []).map((x, i) => (
            <li key={"a" + i}>
              <span>{x}</span>
              <button className="quiet" onClick={() => change((n) => void n.watch?.asks.splice(i, 1))}>
                Remove
              </button>
            </li>
          ))}
          {(w.watch?.grown ?? []).map((x, i) => (
            <li key={"g" + i}>
              <span>{x}</span>
              <button className="quiet" onClick={() => change((n) => void n.watch?.grown?.splice(i, 1))}>
                Remove
              </button>
            </li>
          ))}
          {(w.watch?.mine ?? []).map((x, i) => (
            <li key={"m" + i}>
              <span>{x}</span>
              <button className="quiet" onClick={() => change((n) => void n.watch?.mine.splice(i, 1))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        <Field label="A question of your own" note="Ask it so that yes means something's wrong." value={question} set={setQuestion} rows={2} />
        <button
          disabled={!question.trim()}
          onClick={() => {
            const text = question.trim()
            setQuestion("")
            void change((n) => {
              n.watch ??= { of: "", asks: [], mine: [], kids: "" }
              n.watch.mine.push(text)
            })
          }}
        >
          Ask this too
        </button>
        {!!stopped.length && (
          <details>
            <summary>What it's stopped lately</summary>
            <ul className="lines">
              {stopped.map((x, i) => (
                <li key={i}>
                  <span>
                    {x.quote && <>“{x.quote}” </>}
                    {x.why}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section>
        <h3>{w.place}</h3>
        <Picture wide src={pictures.all[ofPlace(w.place)]} alt={w.place} busy={pictures.busy.includes(ofPlace(w.place))} draw={() => pictures.draw()} ask="Draw this place" />
        {pictures.error && <p className="error">{pictures.error}</p>}
        <p className="note">Settings can have people and places drawn as you meet them.</p>
      </section>

      <section>
        <h3>How much goes on</h3>
        <div className="choices">
          {paces.map(([id, name, note]) => (
            <label key={id}>
              <input type="radio" name="pace" checked={w.pace === id} onChange={() => change((n) => void (n.pace = id))} />
              <span>
                <strong>{name}</strong> {note}
              </span>
            </label>
          ))}
        </div>
      </section>

      <section>
        <h3>You</h3>
        <Field label="Name" value={d.you.name} set={you("name")} />
        <Field label="What people see" value={d.you.looks} set={you("looks")} rows={2} />
        <Field label="What people know about you" value={d.you.known} set={you("known")} rows={3} />
        <Field label="What only you know" value={d.you.secret} set={you("secret")} rows={3} />
      </section>
      <section>
        <h3>The world</h3>
        <Field label="Title" value={d.name} set={(name) => set({ ...d, name })} />
        <Field label="What's going on" note="Nobody in the story sees this, so secrets are safe here." value={d.premise} set={(premise) => set({ ...d, premise })} rows={7} />
        <Field label="What anybody there would know" value={d.common} set={(common) => set({ ...d, common })} rows={4} />
        <Field label="How people talk there" value={d.tongue} set={(tongue) => set({ ...d, tongue })} rows={2} />
        <Field label="How it reads" value={d.style} set={(style) => set({ ...d, style })} rows={2} />
      </section>
      {dirty && (
        <div className="keep">
          <button className="main" onClick={() => change((n) => void Object.assign(n, { ...d, name: d.name.trim() || n.name }))}>
            Save changes
          </button>
        </div>
      )}

      {!!w.chapters.length && (
        <section>
          <h3>So far</h3>
          {w.chapters.map((c, i) => (
            <p key={i} className="chapter">
              {c.text}
            </p>
          ))}
        </section>
      )}
      <section>
        <h3>This copy</h3>
        <p className="note">
          {w.turns.length} pages. ${w.spent.toFixed(w.spent < 1 ? 3 : 2)} spent on models so far.
        </p>
        <div className="row">
          <button onClick={save}>Save to a file</button>
          <button onClick={openSettings}>Settings</button>
        </div>
        <Sure ask="Delete this story" yes="Delete it for good" act={remove} />
      </section>
    </Sheet>
  )
}
