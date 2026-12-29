import { useState } from "react"
import type { Config, Person, Wish, World } from "../engine/types"
import { copy, erase, newId, person, when } from "../engine/world"
import { question } from "../store"
import type { Pictures } from "../pictures"
import { Field, Picture, Sheet, Sure, reason } from "./parts"

type Change = (edit: (w: World) => void) => Promise<void>
export interface Drawing {
  all: Pictures
  busy: string[]
  /** Somebody's id, or nothing for the place the player's in. */
  draw: (who?: string) => void
  error: string
}

export function Cast({ w, config, change, fill, close, error, pictures }: { w: World; config: Config; change: Change; fill: () => void; close: () => void; error: string; pictures: Drawing }) {
  const [id, open] = useState("")
  const [name, setName] = useState("")
  const [who, setWho] = useState("")
  const p = w.people.find((x) => x.id === id)
  if (p) return <One key={p.id} w={w} p={p} config={config} change={change} close={close} up={() => open("")} pictures={pictures} />
  const groups: [string, Person[]][] = [
    ["With you", w.people.filter((x) => x.status === "alive" && w.here.includes(x.id))],
    ["Elsewhere", w.people.filter((x) => x.status === "alive" && !w.here.includes(x.id))],
    ["Gone away", w.people.filter((x) => x.status === "away")],
    ["Dead", w.people.filter((x) => x.status === "dead")],
  ]
  return (
    <Sheet title="People" close={close}>
      {groups.map(
        ([label, list]) =>
          !!list.length && (
            <section key={label}>
              <h3>{label}</h3>
              <ul className="stories">
                {list.map((x) => (
                  <li key={x.id}>
                    <button className={pictures.all[x.id] ? "faced" : ""} onClick={() => open(x.id)}>
                      {pictures.all[x.id] && <img src={pictures.all[x.id]} alt="" />}
                      <strong>{x.name}</strong>
                      <span>{label === "Elsewhere" ? x.where : x.looks}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
      <section>
        <h3>Add somebody</h3>
        <Field label="Name" value={name} set={setName} />
        <Field label="Who they are" note="A sentence is enough. The rest gets worked out from it." value={who} set={setWho} rows={3} />
        <button
          disabled={!name.trim() || !who.trim()}
          onClick={async () => {
            await change((n) => {
              const made = person(n, { name: name.trim(), looks: who.trim() }, n.place)
              made.where = "around " + n.place
              n.people.push(made)
            })
            setName("")
            setWho("")
            fill()
          }}
        >
          Add them
        </button>
        {error && <p className="error">{error}</p>}
      </section>
    </Sheet>
  )
}

const kinds: [Wish["kind"], string, string][] = [
  ["next", "Now", "They do it on the next page, their own way."],
  ["slowly", "Slowly", "It grows on them and shows in small ways first."],
  ["always", "Always", "It's true of them from now on."],
]

function One({ w, p, config, change, close, up, pictures }: { w: World; p: Person; config: Config; change: Change; close: () => void; up: () => void; pictures: Drawing }) {
  const pick = (x: Person) => ({ name: x.name, age: String(x.age), pronouns: x.pronouns, looks: x.looks, self: x.self, voice: x.voice, now: x.now, marks: x.marks.join("\n") })
  const [d, set] = useState(pick(p))
  const [want, setWant] = useState("")
  const [kind, setKind] = useState<Wish["kind"]>("next")
  const [q, setQ] = useState("")
  const [said, setSaid] = useState<{ q: string; a: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState("")
  const dirty = JSON.stringify(d) !== JSON.stringify(pick(p))
  const f = (k: keyof typeof d) => ({ value: d[k], set: (s: string) => set({ ...d, [k]: s }) })
  const it = (n: World) => n.people.find((x) => x.id === p.id)!
  const here = w.here.includes(p.id)
  const wishes = w.wishes.filter((x) => x.who === p.id && x.done === undefined)
  return (
    <Sheet title={p.name} close={close} up={up}>
      <Picture src={pictures.all[p.id]} alt={p.name} busy={pictures.busy.includes(p.id)} draw={() => pictures.draw(p.id)} ask="Draw them" />
      {pictures.error && <p className="error">{pictures.error}</p>}
      <p className="note">
        {p.status === "dead" ? "Dead." : p.status === "away" ? "Gone away." : here ? "With you." : "Somewhere else: " + p.where + "."} {p.looks}
      </p>
      {!!p.marks.length && <p className="note">{p.marks.join(". ")}</p>}

      <section>
        <h3>What you'd like from them</h3>
        <p className="note">Nobody in the story will know you asked, and neither will they.</p>
        <Field label="In a sentence" value={want} set={setWant} rows={2} />
        <div className="choices">
          {kinds.map(([id, name, note]) => (
            <label key={id}>
              <input type="radio" name="kind" checked={kind === id} onChange={() => setKind(id)} />
              <span>
                <strong>{name}</strong> {note}
              </span>
            </label>
          ))}
        </div>
        <button
          disabled={!want.trim()}
          onClick={() => {
            const text = want.trim()
            setWant("")
            void change((n) => n.wishes.push({ id: newId(n, "w"), text, kind, who: p.id }))
          }}
        >
          Ask for it
        </button>
        <ul className="lines">
          {wishes.map((x) => (
            <li key={x.id}>
              <span>
                {x.text} <em>{kinds.find((k) => k[0] === x.kind)![1]}</em>
              </span>
              <button className="quiet" onClick={() => change((n) => void (n.wishes = n.wishes.filter((y) => y.id !== x.id)))}>
                Drop
              </button>
            </li>
          ))}
        </ul>
      </section>

      <details>
        <summary>What's going on inside them</summary>
        <p className="note">They haven't told you any of this.</p>
        <p className="chapter">{p.now}</p>
        {p.diary
          .slice(-30)
          .reverse()
          .map((e, i) => (
            <p key={i} className="chapter">
              {e.at > 0 && <small>{when(e.at)}</small>} {e.text}
            </p>
          ))}
        <div className="ask">
          {said.map((x, i) => (
            <div key={i}>
              <p className="typed">{x.q}</p>
              <p className="chapter">{x.a}</p>
            </div>
          ))}
          <Field label="Ask them something" note="They answer honestly and won't remember it." value={q} set={setQ} rows={2} />
          {error && <p className="error">{error}</p>}
          <button
            disabled={busy || !q.trim() || !config.key}
            onClick={async () => {
              setBusy(true)
              fail("")
              try {
                const a = await question(copy(w), p.id, q, config, { signal: new AbortController().signal })
                setSaid([...said, { q, a }])
                setQ("")
              } catch (e) {
                fail(reason(e))
              }
              setBusy(false)
            }}
          >
            {busy ? "Asking" : "Ask"}
          </button>
        </div>
      </details>

      <details>
        <summary>Change who they are</summary>
        <Field label="Name" {...f("name")} />
        <div className="pair">
          <Field label="Age" {...f("age")} />
          <Field label="Pronouns" {...f("pronouns")} />
        </div>
        <Field label="What anyone can see" {...f("looks")} rows={3} />
        <Field label="Who they are" {...f("self")} rows={8} />
        <Field label="How they talk" note="Describe it. Lines written as examples get repeated back at you." {...f("voice")} rows={3} />
        <Field label="How things are with them now" note="In their own words. They rewrite this themselves as things happen." {...f("now")} rows={6} />
        <Field label="Lasting marks and injuries, one to a line" {...f("marks")} rows={2} />
        {dirty && (
          <div className="keep">
            <button
              className="main"
              onClick={() =>
                change((n) => {
                  const x = it(n)
                  const age = Number(d.age)
                  Object.assign(x, { ...d, name: d.name.trim() || x.name, age: Number.isFinite(age) && d.age.trim() ? age : x.age, marks: d.marks.split("\n").map((s) => s.trim()).filter(Boolean) })
                })
              }
            >
              Save changes
            </button>
          </div>
        )}
      </details>

      <section>
        <h3>Where they stand</h3>
        <div className="row">
          {p.status === "alive" && !here && <button onClick={() => change((n) => (n.here.push(p.id), void (it(n).where = n.place)))}>They're here with me</button>}
          {p.status === "alive" && here && <button onClick={() => change((n) => void (n.here = n.here.filter((x) => x !== p.id)))}>They're not here</button>}
          {p.status === "alive" && (
            <button
              onClick={() =>
                change((n) => {
                  n.here = n.here.filter((x) => x !== p.id)
                  it(n).status = "away"
                })
              }
            >
              They've gone away
            </button>
          )}
          {p.status !== "alive" && <button onClick={() => change((n) => void (it(n).status = "alive"))}>{p.status === "dead" ? "They're alive" : "They're back"}</button>}
        </div>
        <Sure
          ask="Take them out of the story"
          yes={"Remove " + p.name + " and everybody's memories of them"}
          act={() => {
            void change((n) => void Object.assign(n, erase(n, p.id)))
            up()
          }}
        />
      </section>
    </Sheet>
  )
}
