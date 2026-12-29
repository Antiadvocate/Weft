import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import type { Job } from "./engine/turn"
import type { Config, World } from "./engine/types"
import { back, copy, hour, day } from "./engine/world"
import * as art from "./pictures"
import * as store from "./store"
import { Cast } from "./ui/Cast"
import { Settings } from "./ui/Settings"
import { Story } from "./ui/Story"
import { Field, Prose, Sheet, moment, reason } from "./ui/parts"
import "./style.css"

type Panel = "people" | "story" | "settings" | ""

function App() {
  const [config, setConfig] = useState<Config>(store.settings)
  const [world, setWorld] = useState<World>()
  const [making, setMaking] = useState(false)
  const [settings, setSettings] = useState(false)
  const configure = (c: Config) => (store.keep(c), setConfig(c))

  return (
    <>
      {world ? (
        <Play key={world.id} first={world} config={config} leave={() => setWorld(undefined)} openSettings={() => setSettings(true)} />
      ) : making ? (
        <Make config={config} done={(w) => (setMaking(false), setWorld(w))} leave={() => setMaking(false)} openSettings={() => setSettings(true)} />
      ) : (
        <Shelf open={setWorld} make={() => setMaking(true)} openSettings={() => setSettings(true)} />
      )}
      {settings && <Settings config={config} save={configure} close={() => setSettings(false)} />}
    </>
  )
}

// ---------------------------------------------------------------- the shelf

function Shelf({ open, make, openSettings }: { open: (w: World) => void; make: () => void; openSettings: () => void }) {
  const [worlds, setWorlds] = useState<World[]>()
  const [old, setOld] = useState<store.Old[]>([])
  const [error, fail] = useState("")
  useEffect(() => {
    store.library().then(setWorlds, (e) => (setWorlds([]), fail(reason(e))))
    void store.older().then(setOld)
    void navigator.storage?.persist?.()
  }, [])
  const bring = async (raw: any) => {
    fail("")
    try {
      const w = store.read(raw)
      await store.save(w)
      const pictures = art.sound(raw?.pictures)
      if (Object.keys(pictures).length) await art.keep(w.id, pictures).catch(() => {})
      open(w)
    } catch (e) {
      fail(reason(e))
    }
  }
  const file = async (f?: File) => {
    if (!f) return
    let raw
    try {
      raw = JSON.parse(await f.text())
    } catch {
      return fail("That file couldn't be read.")
    }
    await bring(raw)
  }
  return (
    <main className="shelf">
      <header>
        <h1>Weft</h1>
        <button className="quiet" onClick={openSettings}>
          Settings
        </button>
      </header>
      <button className="main" onClick={make}>
        Start a story
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {worlds && !worlds.length && <p className="lead">Describe a place and who you are in it. The people there have their own lives, and they only know what they've seen and heard.</p>}
      <ul className="stories">
        {worlds?.map((w) => (
          <li key={w.id}>
            <button onClick={() => open(w)}>
              <strong>{w.name}</strong>
              <span>
                {w.place}, day {day(w.clock)}
              </span>
              <time>{moment(w.updated)}</time>
            </button>
          </li>
        ))}
      </ul>
      {!!old.length && (
        <section>
          <h2>From the first Weft</h2>
          <p className="note">Opening one makes a new copy. The people, what they remember and the story so far come across, and the original stays as it was.</p>
          <ul className="stories">
            {old.map((o) => (
              <li key={o.id}>
                <button onClick={async () => bring(await o.open())}>
                  <strong>{o.name}</strong>
                  {!!o.when && <time>{moment(o.when)}</time>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <label className="file">
        Open a story file
        <input type="file" accept=".json,application/json" onChange={(e) => (void file(e.target.files?.[0]), (e.target.value = ""))} />
      </label>
    </main>
  )
}

// ---------------------------------------------------------------- a new one

const building: Record<string, string> = { places: "Laying out the place", people: "Working out who lives there", opening: "Writing the first page", checking: "Checking it against your world" }
const draftKey = "weft-3-brief"

function Make({ config, done, leave, openSettings }: { config: Config; done: (w: World) => void; leave: () => void; openSettings: () => void }) {
  const [brief, setBrief] = useState(() => localStorage.getItem(draftKey) ?? "")
  const [busy, setBusy] = useState("")
  const [error, fail] = useState("")
  const stop = useRef<AbortController | null>(null)
  useEffect(() => localStorage.setItem(draftKey, brief), [brief])
  useEffect(() => () => stop.current?.abort(), [])
  const go = async () => {
    fail("")
    setBusy("Reading what you wrote")
    const c = (stop.current = new AbortController())
    try {
      const w = await store.perform({ kind: "forge", brief, id: store.newWorldId() }, undefined, config, {
        signal: c.signal,
        phase: (p) => setBusy(building[p] ?? "Building it"),
        delta: () => {},
        saved: () => {},
      })
      localStorage.removeItem(draftKey)
      done(w)
    } catch (e) {
      if (!c.signal.aborted) fail(reason(e))
      setBusy("")
    }
  }
  return (
    <main className="make">
      <header>
        <button className="quiet" onClick={leave}>
          Stories
        </button>
      </header>
      <h1>Where are we, and who are you?</h1>
      <p className="lead">Say as much or as little as you like. What you put here is so. Whatever you leave out gets filled in, and you can change any of it later.</p>
      <Field
        label="Your story"
        value={brief}
        set={setBrief}
        rows={11}
        disabled={!!busy}
        placeholder="A rainy port city, now. I'm Dan, 38, an engineer. Married eleven years to Nora, who runs a framing shop. Our son Theo is 7 and won't stop talking about sea creatures. Her sister's staying with us and hasn't said why. Slow, warm, ordinary."
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!config.key ? (
        <div className="need">
          <p>Weft writes with a model you reach through OpenRouter, so it needs a key.</p>
          <button className="main" onClick={openSettings}>
            Add a key
          </button>
        </div>
      ) : busy ? (
        <div className="building" role="status">
          <p>
            <span className="thread" aria-hidden="true" />
            {busy}
          </p>
          <button onClick={() => stop.current?.abort()}>Stop</button>
        </div>
      ) : (
        <button className="main" disabled={!brief.trim()} onClick={go}>
          Build it
        </button>
      )}
    </main>
  )
}

// ---------------------------------------------------------------- playing

const doing: Record<string, string> = { reading: "", time: "Time passes", people: "", writing: "", checking: "Checking it against your world", settling: "", remembering: "" }

function Play({ first, config, leave, openSettings }: { first: World; config: Config; leave: () => void; openSettings: () => void }) {
  const [w, setWorld] = useState(first)
  const [panel, setPanel] = useState<Panel>("")
  const [text, setText] = useState(() => sessionStorage.getItem("draft-" + first.id) ?? "")
  const [sent, setSent] = useState<string>()
  const [live, setLive] = useState("")
  const [phase, setPhase] = useState("")
  const [error, fail] = useState("")
  const [shown, setShown] = useState(20)
  const [menu, setMenu] = useState(false)
  const [note, setNote] = useState<string>()
  const [edit, setEdit] = useState<string>()
  const [pictures, setPictures] = useState<art.Pictures>()
  const [drawing, setDrawing] = useState<string[]>([])
  const [unpainted, setUnpainted] = useState("")
  /** Asked for once already, so one that won't come out isn't asked for on every page. */
  const tried = useRef(new Set<string>())
  const leaving = useRef(new AbortController())
  const now = useRef(first)
  const line = useRef<Promise<unknown>>(Promise.resolve())
  const stop = useRef<AbortController | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const fresh = useRef<HTMLElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const edits = useRef<((w: World) => void)[]>([])
  /** What's on screen is what's saved, plus any change made by hand that's waiting its turn. */
  const put = (next: World) => {
    now.current = next
    if (!edits.current.length) return setWorld(next)
    const seen = copy(next)
    for (const edit of edits.current) edit(seen)
    setWorld(seen)
  }
  const t = w.turns[w.turns.length - 1]
  /** A page is on its way. Working out what it changed happens afterwards and holds nobody up. */
  const writing = sent !== undefined

  useEffect(() => sessionStorage.setItem("draft-" + first.id, text), [text])
  useEffect(() => () => stop.current?.abort(), [])
  useLayoutEffect(() => void bottom.current?.scrollIntoView(), [])
  // The page starts at the top of what's new and stays there. Text running away under somebody's eyes isn't reading.
  useEffect(() => {
    if (writing) fresh.current?.scrollIntoView({ block: "start", behavior: "smooth" })
  }, [writing])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = "0"
    el.style.height = Math.min(el.scrollHeight, 180) + "px"
  }, [text])

  useEffect(() => {
    const c = (leaving.current = new AbortController())
    art.load(first.id).then(setPictures, () => setPictures({}))
    return () => c.abort()
  }, [])
  async function draw(who?: string, asked = true) {
    const key = who ?? art.ofPlace(now.current.place)
    if (asked && !config.key) return openSettings()
    if (drawing.includes(key)) return
    tried.current.add(key)
    setDrawing((x) => [...x, key])
    if (asked) setUnpainted("")
    const signal = leaving.current.signal
    try {
      const { src, cost } = await art.draw(now.current, who, config, signal)
      await art.keep(first.id, { [key]: src })
      if (signal.aborted) return
      setPictures((x) => ({ ...x, [key]: src }))
      void change((n) => void (n.spent += cost))
    } catch (e) {
      if (asked && !signal.aborted) setUnpainted(reason(e))
    } finally {
      setDrawing((x) => x.filter((y) => y !== key))
    }
  }
  // Once the page is there to read. Whoever only has a description so far waits till there's somebody to draw.
  useEffect(() => {
    if (!config.pictures || !config.key || !pictures || writing || !t.settled) return
    const missing = (key: string) => !pictures[key] && !tried.current.has(key)
    if (missing(art.ofPlace(w.place))) void draw(undefined, false)
    for (const p of w.people) if (p.status === "alive" && w.here.includes(p.id) && p.self && missing(p.id)) void draw(p.id, false)
  }, [w, config, pictures, writing])

  /** One thing at a time, in the order it was asked for. */
  function queue<T>(work: () => Promise<T>): Promise<T> {
    const next = line.current.then(work, work)
    line.current = next.catch(() => {})
    return next
  }

  async function run(job: Job, typed?: string) {
    fail("")
    setMenu(false)
    if (typed !== undefined) {
      setSent(typed)
      setLive("")
    }
    try {
      await queue(async () => {
        const c = (stop.current = new AbortController())
        const before = now.current.turns.length
        const got = await store.perform(job, now.current, config, {
          signal: c.signal,
          phase: setPhase,
          delta: setLive,
          saved: (next) => {
            put(next)
            if (next.turns.length > before) setSent(undefined)
          },
        })
        put(got)
      })
    } catch (e) {
      const kept = await store.load(first.id).catch(() => undefined)
      if (kept) put(kept)
      if (typed !== undefined) setText((x) => x || typed)
      const why = reason(e)
      if (why !== "Stopped.") fail(why)
    } finally {
      setSent(undefined)
      setPhase("")
    }
  }

  const send = (typed: string) => {
    if (writing) return
    if (!config.key) return openSettings()
    setText("")
    void run({ kind: "play", typed: typed.trim() }, typed.trim())
  }
  /** Change something by hand. It shows at once, and it's saved after whatever's still being worked out. */
  const change = (edit: (w: World) => void) => {
    edits.current.push(edit)
    put(now.current)
    const settle = (next: World) => {
      edits.current = edits.current.filter((x) => x !== edit)
      put(next)
    }
    return queue(() => store.change(now.current, edit)).then(
      (next) => (settle(next), fail("")),
      (e) => (settle(now.current), fail(reason(e))),
    )
  }
  const undo = () =>
    queue(async () => {
      const prev = back(now.current)
      await store.save(prev, now.current.revision)
      put(prev)
    })
  const takeBack = async () => {
    setMenu(false)
    const typed = t.typed
    try {
      await undo()
      setText((x) => x || typed)
    } catch (e) {
      fail(reason(e))
    }
  }
  const again = async (wanted: string) => {
    setNote(undefined)
    setMenu(false)
    const typed = t.typed
    try {
      await undo()
    } catch (e) {
      return fail(reason(e))
    }
    await run({ kind: "play", typed, note: wanted }, typed)
  }

  const here = w.here.map((id) => w.people.find((p) => p.id === id)).filter((p) => p?.status === "alive")
  const from = Math.max(0, w.turns.length - shown)
  const last = w.turns.length - 1
  const faces = { all: pictures ?? {}, busy: drawing, draw: (who?: string) => void draw(who), error: unpainted }
  /** Where they were by the end of a page. */
  const ended = (n: number) => (n < last ? w.turns[n + 1].place : w.place)
  const arrival = (n: number) => {
    const at = ended(n)
    const src = (n === 0 || ended(n - 1) !== at) && at ? pictures?.[art.ofPlace(at)] : undefined
    return src && <img className="view" src={src} alt={at} />
  }

  return (
    <div className="play">
      <header className="bar">
        <button className="quiet" onClick={leave}>
          Stories
        </button>
        <p>
          <strong>{w.place}</strong>
          <span>
            Day {day(w.clock)}, {hour(w.clock)}
          </span>
        </p>
        <nav>
          <button className="quiet" onClick={() => setPanel("people")}>
            People
          </button>
          <button className="quiet" onClick={() => setPanel("story")}>
            Story
          </button>
        </nav>
      </header>

      <main className="pages">
        {from > 0 && (
          <button className="quiet earlier" onClick={() => setShown(shown + 40)}>
            Earlier pages
          </button>
        )}
        {w.turns.slice(from).map((x, i) => {
          const n = from + i
          return (
            <article key={n}>
              {x.typed && <p className="typed">{x.typed}</p>}
              {!x.typed && n > 0 && <p className="typed waited">You wait.</p>}
              {n === last && edit !== undefined ? (
                <div className="editing">
                  <Field label="This page" value={edit} set={setEdit} rows={12} />
                  <div className="row">
                    <button
                      className="main"
                      disabled={!edit.trim()}
                      onClick={() => {
                        const prose = edit.trim()
                        setEdit(undefined)
                        void run({ kind: "rewrite", prose })
                      }}
                    >
                      Keep this version
                    </button>
                    <button onClick={() => setEdit(undefined)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <Prose text={x.prose} />
              )}
              {arrival(n)}
              {!!x.changes.length && <p className="changes">{x.changes.join(" · ")}</p>}
              {x.wrong && x.before && n === last && !writing && (
                <p className="wrong">
                  {x.wrong} <button onClick={() => again(x.wrong!)}>Write it again</button>
                </p>
              )}
            </article>
          )
        })}

        {!writing && last > 0 && edit === undefined && (
          <div className="after">
            {note !== undefined ? (
              <div className="again">
                <Field label="What should be different? You can leave this empty." value={note} set={setNote} rows={2} />
                <div className="row">
                  <button className="main" onClick={() => again(note)}>
                    Write it again
                  </button>
                  <button onClick={() => setNote(undefined)}>Cancel</button>
                </div>
              </div>
            ) : menu ? (
              <div className="row">
                <button onClick={() => setNote("")} disabled={!t.before}>
                  Write it again
                </button>
                <button onClick={() => (setEdit(t.prose), setMenu(false))} disabled={!t.before}>
                  Edit it
                </button>
                <button onClick={takeBack} disabled={!t.before}>
                  Take it back
                </button>
                <button className="quiet" onClick={() => setMenu(false)}>
                  Close
                </button>
              </div>
            ) : (
              <button className="quiet" onClick={() => setMenu(true)}>
                Change this page
              </button>
            )}
          </div>
        )}

        {writing && (
          <article ref={fresh} className="fresh" aria-busy="true">
            <p className={sent ? "typed" : "typed waited"}>{sent || "You wait."}</p>
            {live ? (
              <Prose text={live} />
            ) : (
              <p className="coming" role="status">
                <span className="thread" aria-hidden="true" />
                <span className={doing[phase] ? "" : "unseen"}>{doing[phase] || "Writing"}</span>
              </p>
            )}
          </article>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div ref={bottom} />
      </main>

      <footer className="composer">
        {!!here.length && (
          <p className="here">
            <span>With you:</span>{" "}
            {here.map((p, i) => (
              <span key={p!.id}>
                {i > 0 && ", "}
                {pictures?.[p!.id] && <img src={pictures[p!.id]} alt="" />}
                {p!.name}
              </span>
            ))}
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            send(text)
          }}
        >
          <label className="unseen" htmlFor="move">
            What you do
          </label>
          <textarea
            id="move"
            ref={box}
            rows={1}
            value={text}
            placeholder="Say or do something"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) {
                e.preventDefault()
                send(text)
              }
            }}
          />
          {writing ? (
            <button type="button" onClick={() => stop.current?.abort()}>
              Stop
            </button>
          ) : (
            <button className="main">{text.trim() ? "Send" : "Wait"}</button>
          )}
        </form>
        {w.turns.length < 3 && (
          <p className="hint">
            “Speech” in quotes. *Thoughts* between stars, which nobody hears. ((Double brackets)) to make something so.
          </p>
        )}
      </footer>

      {panel === "people" && <Cast w={w} config={config} change={change} fill={() => run({ kind: "after" })} close={() => setPanel("")} error={error} pictures={faces} />}
      {panel === "story" && (
        <Story
          w={w}
          change={change}
          close={() => setPanel("")}
          save={() => store.download(now.current, pictures).catch((e) => fail(reason(e)))}
          remove={async () => {
            stop.current?.abort()
            await line.current
            await store.remove(w.id)
            await art.forget(w.id).catch(() => {})
            leave()
          }}
          openSettings={openSettings}
          pictures={faces}
        />
      )}
    </div>
  )
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
