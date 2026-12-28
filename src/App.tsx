import { partner } from "./conversation"
import { freshArrival } from "./arrival"
import React, { useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import {
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Compass,
  WandSparkles,
  Download,
  Feather,
  Footprints,
  Hourglass,
  Landmark,
  MapPin,
  MessageCircle,
  Plus,
  Settings2,
  Sparkles,
  Square,
  Sun,
  Undo2,
  Upload,
  Users,
  X,
} from "lucide-react"
import { Sigil, Landscape, Atlas } from "./Art"
import {
  awake,
  begin,
  copy,
  day,
  facts,
  harbour,
  here,
  label,
  orbital,
  time,
  view,
  type Command,
  type Mode,
  type Voice,
  type World,
} from "./world"
import { play, undo } from "./engine"
import { candidates, capacity } from "./lives"
import { defaults, generate, type Config } from "./writer"
import { download, imported, library, load, reactToTurn, save } from "./store"
import "./style.css"

const configKey = "weft2.settings",
  lastKey = "weft2.last"
type Panel =
  | "Worlds"
  | "New world"
  | "Fresh arrival"
  | "Settings"
  | "Travel"
  | "People"
  | "Create"
  | "Changes"
  | "Wait"
  | "Person"
const modes = [
  ["Act", Footprints],
  ["Speak", MessageCircle],
  ["Make happen", WandSparkles],
] as const
const message = (err: unknown) => (err instanceof Error ? err.message : "Couldn’t save. Check device storage.")
const cfg = (): Config => {
  try {
    return JSON.parse(localStorage.getItem(configKey) || "null") || defaults
  } catch {
    return defaults
  }
}

function Game({ initial }: { initial: World }) {
  const [w, setWorld] = useState(initial)
  const [panel, panelTo] = useState<Panel | null>(null),
    [error, fail] = useState("")
  const [worlds, setWorlds] = useState<World[]>([])
  const [mode, setMode] = useState<Mode>("Act"),
    [text, write] = useState(""),
    [target, aim] = useState("")
  const [person, inspect] = useState(""),
    [limit, show] = useState(30)
  const [config, configure] = useState(cfg),
    [draft, tune] = useState(config)
  const [busy, setBusy] = useState("")
  const [seed, pick] = useState("Greyhaven")
  const [brief, describe] = useState(""),
    [player, identify] = useState(""),
    [known, share] = useState(""),
    [startAt, arrive] = useState(0)
  const [creation, create] = useState("Person")
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLTextAreaElement>(null),
    end = useRef<HTMLDivElement>(null)
  const stop = useRef<AbortController | null>(null),
    lock = useRef(false)
  const locals = here(w),
    selected = w.people.find((p) => p.id === person)
  const command = { mode, text, target }
  const listener = mode === "Speak" ? partner(w) : undefined
  const activeFacts = facts(w)
  const offscreen = w.journal.at(-1)?.offscreen
  const online = config.online && config.key && config.model
  function open(p: Panel | null) {
    if (lock.current) return
    fail("")
    if (p === "Settings") tune(config)
    if (p === "Fresh arrival") {
      describe(w.premise)
      identify(w.player)
      share("")
      arrive(w.place)
    }
    if (p === "New world" && panel === "Fresh arrival") {
      describe("")
      identify("")
      share("")
    }
    if (p === "Worlds")
      library()
        .then(setWorlds)
        .catch((e) => fail(message(e)))
    panelTo(p)
  }
  function choose(id: string) {
    inspect(id)
    open("Person")
  }
  function visit(i: number) {
    if (w.journey || w.place !== i) void send({ mode: "Travel", place: i, text: w.places[i].name })
  }
  useEffect(() => {
    if (panel) {
      dialog.current?.showModal()
      dialog.current?.scrollTo(0, 0)
    } else dialog.current?.close()
  }, [panel])
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" })
  }, [w.id, w.revision, busy])
  async function task(status: string, fn: (controller: AbortController) => Promise<void>) {
    if (lock.current) return
    const ctrl = new AbortController()
    lock.current = true
    stop.current = ctrl
    setBusy(status)
    fail("")
    const timer = setTimeout(() => ctrl.abort(), 90000)
    try {
      await fn(ctrl)
    } catch (err) {
      fail(ctrl.signal.aborted ? "Stopped." : message(err))
    } finally {
      clearTimeout(timer)
      stop.current = null
      lock.current = false
      setBusy("")
    }
  }
  function enter(world: World) {
    localStorage.setItem(lastKey, world.id)
    setWorld(world)
    setMode("Act")
    write("")
    aim("")
    show(30)
    panelTo(null)
  }
  async function send(c: Command) {
    if (!c.text.trim()) return
    await task("Saving…", async (ctrl) => {
      const interpret = online && ["Speak", "Act", "Make happen"].includes(c.mode)
      const waitForPlans =
        online && c.mode === "Wait" && (c.minutes ?? 0) >= 15 && !w.stopped && capacity(config.offscreen) > 0
      const next = play(w, c, interpret || waitForPlans ? "pending" : undefined)
      await save(next, w.revision)
      setWorld(next)
      if (c.mode === "Make happen") setMode("Act")
      panelTo(null)
      if (["Make happen", "Act", "Speak"].includes(c.mode)) write("")
      if (c.mode !== "Speak" || !here(next).some((p) => p.id === target && awake(p))) aim("")
      if (!online || (!waitForPlans && !interpret && !candidates(next, config.offscreen).length)) return
      setBusy(
        c.mode === "Speak"
          ? "Saved · Awaiting reply…"
          : interpret
            ? "Saved · Interpreting move…"
            : "Saved · Updating residents…",
      )
      try {
        const finished = await reactToTurn(next, config, ctrl)
        setWorld(finished)
        if (c.mode === "Speak" && target !== "all" && !here(finished).some((p) => p.id === target && awake(p)))
          aim("")
      } catch (e) {
        setWorld((await load(next.id)) ?? next)
        fail("Your move was saved. " + message(e))
      }
    })
  }
  async function start() {
    const fresh = panel === "Fresh arrival"
    if (!fresh && seed === "Custom" && !online) {
      open("Settings")
      return
    }
    await task("Building world…", async (ctrl) => {
      if (fresh) {
        const game = freshArrival(w, startAt, player, known.trim(), brief.trim() || w.name)
        await save(game)
        enter(game)
        describe("")
        identify("")
        share("")
        return
      }
      const source =
        seed === "Custom"
          ? await generate(config, brief, ctrl.signal)
          : seed === "Greyhaven"
            ? harbour
            : orbital
      const game = begin(source, player.trim() || "A stranger", known.trim())
      await save(game)
      enter(game)
      describe("")
      identify("")
      share("")
    })
  }
  const nearby = locals.map((p) => (
    <button className="person" key={p.id} onClick={() => choose(p.id)}>
      <span className={"seal s" + (Number(p.id.slice(1)) % 5)}>{p.name.split(" ").at(-1)?.[0]}</span>
      <span>
        <b>{p.name}</b>
        <small>
          {p.role} · {label(p)}
        </small>
      </span>
      <ChevronRight size={15} />
    </button>
  ))
  const panelTitle = panel === "Person" ? selected?.name : panel
  return (
    <>
      <header>
        <div className="bar">
          <button className="brand" onClick={() => open("Worlds")}>
            <Sigil />
            Weft
          </button>
          <nav>
            <button onClick={() => open("Worlds")}>
              <BookOpen /> Worlds
            </button>
            <button className="settings" onClick={() => open("Settings")} aria-label="Settings">
              <Settings2 />
              <span>Settings</span>
            </button>
            <button className="primary" onClick={() => open("New world")}>
              <Plus /> New world
            </button>
          </nav>
        </div>
      </header>
      <main>
        <section className="play">
          <div className="hero">
            <Landscape
              kind={w.art ?? "other"}
              moons={w.moons}
              night={w.clock % 1440 >= 1200 || w.clock % 1440 < 360}
            />
            <div className="caption">
              <button className="worldname" onClick={() => open("Worlds")}>
                <Landmark />
                {w.name}
                <ChevronDown />
              </button>
              <h1>{view(w).name}</h1>
              <div className="date">
                <Sun /> Day {day(w.clock)} <i /> {time(w.clock)}{" "}
                {w.stopped ? " · Time stopped" : w.weather ? " · " + w.weather : ""}
              </div>
            </div>
          </div>
          <div className="mobile">
            <button onClick={() => open("Travel")}>
              <Compass />
              Travel
            </button>
            <button onClick={() => open("People")}>
              <Users />
              {locals.length} here
            </button>
            <button onClick={() => open("Changes")}>
              <Feather />
              Changes
            </button>
            <button onClick={() => open("Create")}>
              <Plus />
              Create
            </button>
          </div>
          <div className="story" aria-label="Story">
            {w.journal.length > limit && (
              <button className="link" onClick={() => show(limit + 30)}>
                Show earlier events
              </button>
            )}
            {w.journal.slice(-limit).map((e, i) => {
              const turn = w.journal.length - Math.min(limit, w.journal.length) + i
              const name = w.people.find((p) => p.id === e.voice)?.name
              return (
                <article key={turn}>
                  {e.command ? (
                    <div className="command">
                      <div className="eyebrow">
                        {e.command.mode === "Make happen" ? <WandSparkles /> : <Feather />}
                        {e.command.mode} · {time(e.clock)}
                        {e.fact && !e.fact.active ? " · past" : ""}
                      </div>
                      <p>{e.command.text}</p>
                    </div>
                  ) : (
                    <div className="eyebrow">
                      <Sparkles /> Opening scene
                    </div>
                  )}
                  {e.command?.mode === "Make happen" && (
                    <div className="bound">
                      <Check />
                      {e.pending ? "Pending" : e.fact?.active ? "Saved" : "Superseded"}
                      {e.targets.length
                        ? " · " +
                          w.people
                            .filter((p) => e.targets.includes(p.id))
                            .map((p) => p.name)
                            .join(", ")
                        : ""}
                    </div>
                  )}
                  {!e.conversation && e.lines.map((l, j) => <p key={j}>{l}</p>)}
                  {e.automatic && (
                    <>
                      {name && <div className="speaker">{name}</div>}
                      {e.automatic.map((s, j) => (
                        <p key={j}>{s}</p>
                      ))}
                    </>
                  )}
                  {e.conversation && e.lines.map((line, i) => <p key={i}>{line}</p>)}
                  {e.model && <small className="reported">{e.model}</small>}
                  {e.notice && <div className="alert">{e.notice}</div>}
                  {(e.pending || e.needsReply) && !busy && turn === w.journal.length - 1 && (
                    <button
                      type="button"
                      className="primary"
                      onClick={() =>
                        online
                          ? void task(
                              e.needsReply ? "Requesting reply…" : "Interpreting move…",
                              async (ctrl) => {
                                try {
                                  setWorld(await reactToTurn(w, config, ctrl))
                                } catch (err) {
                                  setWorld((await load(w.id)) ?? w)
                                  throw err
                                }
                              },
                            )
                          : open("Settings")
                      }
                    >
                      {online
                        ? e.needsReply
                          ? "Retry reply"
                          : e.command?.mode === "Wait"
                            ? "Finish wait"
                            : "Retry interpretation"
                        : "Connect writer"}
                    </button>
                  )}
                </article>
              )
            })}
            <div ref={end} />
          </div>
          <footer>
            {error && !panel && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            <form
              className="composer"
              onSubmit={(ev) => {
                ev.preventDefault()
                void send(command)
              }}
            >
              <div className="tools">
                {modes.map(([m, Icon]) => (
                  <button
                    className={mode === m ? "active" : ""}
                    type="button"
                    key={m}
                    onClick={() => {
                      setMode(m)
                      aim("")
                      input.current?.focus()
                    }}
                  >
                    <Icon />
                    {m}
                  </button>
                ))}
                <span className="spacer" />
                <button type="button" aria-label="Wait" onClick={() => open("Wait")}>
                  <Hourglass />
                  <span>Wait</span>
                </button>
                <button
                  type="button"
                  aria-label="Undo turn"
                  disabled={!w.journal.at(-1)?.before || !!busy}
                  onClick={() =>
                    void task("Undoing…", async () => {
                      const prev = undo(w)
                      await save(prev, w.revision)
                      setWorld(prev)
                      aim("")
                    })
                  }
                >
                  <Undo2 />
                </button>
              </div>
              <textarea
                aria-label="Your move"
                maxLength={3000}
                ref={input}
                rows={2}
                value={text}
                disabled={!!busy}
                onChange={(e) => write(e.target.value)}
                placeholder={
                  mode === "Make happen"
                    ? "Set the outcome. For example, the ferry arrives early."
                    : mode === "Speak"
                      ? "What do you say?"
                      : "What do you do?"
                }
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    matchMedia("(pointer:fine)").matches
                  ) {
                    e.preventDefault()
                    void send(command)
                  }
                }}
              />
              <div className="sendbar">
                <label className="target">
                  <MapPin />
                  <select aria-label="Target" value={target} onChange={(e) => aim(e.target.value)}>
                    <option value="">
                      {online ? (listener ? "To " + listener.name : "In context") : "No target"}
                    </option>
                    {mode !== "Speak" && <option value="world">Environment</option>}
                    <option value="all">Everyone here</option>
                    {(mode === "Speak" ? locals.filter(awake) : mode === "Act" ? locals : w.people).map((p) => (
                      <option value={p.id} key={p.id}>
                        {p.name}
                        {p.location !== w.place ? " · " + w.places[p.location].name : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="spacer" />
                {busy ? (
                  <button type="button" className="stop" onClick={() => stop.current?.abort()}>
                    <Square />
                    {busy}
                  </button>
                ) : (
                  <button type="submit" className="send" aria-label="Send move" disabled={!text.trim()}>
                    <ArrowUp />
                  </button>
                )}
              </div>
            </form>
            <div className="footnote">
              <button onClick={() => open("Settings")}>
                <span className="dot" />
                {online ? config.model : "Offline journal · Connect a writer"}
              </button>
              <span>Turn {w.journal.length - 1}</span>
            </div>
          </footer>
        </section>
        <aside>
          <div className="card">
            <div className="railTitle">
              <Compass />
              World map
              <button onClick={() => open("Travel")}>
                Travel <ArrowUpRight />
              </button>
            </div>
            <Atlas world={w} travel={visit} />
          </div>
          <div className="card">
            <div className="railTitle">
              <Users />
              Nearby <b>{locals.length}</b>
              <button onClick={() => open("People")}>
                All people
                <ChevronRight />
              </button>
            </div>
            {nearby.length ? nearby : <small>You’re alone here.</small>}
          </div>
          <div className="card extras">
            <button onClick={() => open("Changes")}>
              <Feather />
              Changes <b>{activeFacts.length}</b>
              <ChevronRight />
            </button>
            <button onClick={() => open("Create")}>
              <Plus />
              Create a person or place
            </button>
          </div>
        </aside>
      </main>
      <dialog
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault()
          open(null)
        }}
        onClick={(e) => {
          if (e.target === dialog.current) open(null)
        }}
      >
        <div className="sheet">
          <div className="sheetTop">
            <h2>{panelTitle}</h2>
            <button aria-label="Close" onClick={() => open(null)}>
              <X />
            </button>
          </div>
          {panel === "Settings" && (
            <>
              <p>
                Travel, Wait and Create work offline. For free-form moves, conversation and custom worlds,
                connect an OpenRouter model that supports JSON.
              </p>
              <label>
                OpenRouter key
                <input
                  type="password"
                  autoComplete="off"
                  value={draft.key}
                  onChange={(e) => tune({ ...draft, key: e.target.value.trim(), online: true })}
                />
              </label>
              {!draft.key && localStorage.getItem("weft-openrouter-key") && (
                <button
                  onClick={() =>
                    tune({ ...draft, key: localStorage.getItem("weft-openrouter-key")!, online: true })
                  }
                >
                  Use my saved Weft key
                </button>
              )}
              <label>
                Exact model ID
                <input
                  value={draft.model}
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="provider/model"
                  onChange={(e) => tune({ ...draft, model: e.target.value.trim(), online: true })}
                />
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  checked={draft.online}
                  onChange={(e) => tune({ ...draft, online: e.target.checked })}
                />
                Use writer
              </label>
              <p>
                Your key stays on this device and goes directly to OpenRouter. Speak sends your words directly
                to a known listener. An ambiguous audience may need one more request. Act and Make happen send
                world details for interpretation, with an optional second request for a reaction. All requests
                use this model. Provider charges apply. Offline, free-form text is journaled without
                interpretation.
              </p>
              <label>
                Offscreen decisions
                <select
                  aria-label="Offscreen decisions"
                  value={capacity(draft.offscreen)}
                  onChange={(ev) => tune({ ...draft, offscreen: Number(ev.target.value) })}
                >
                  <option value="0">Schedules only</option>
                  <option value="1">Up to 1 extra request per turn</option>
                  <option value="2">Up to 2 extra requests per turn</option>
                  <option value="4">Up to 4 extra requests per turn</option>
                </select>
              </label>
              <p>
                When the writer is on, residents can make plans during any move, including Wait and Travel.
                Nearby residents get more context and up to 360 output tokens. Distant residents get up to 140
                and decide less often. No requests run between turns.
              </p>
              <button
                className="primary"
                disabled={draft.online && (!draft.key || !draft.model)}
                onClick={() => {
                  localStorage.setItem(configKey, JSON.stringify(draft))
                  configure(draft)
                  open(null)
                }}
              >
                Save settings
              </button>
            </>
          )}
          {panel === "Worlds" && (
            <>
              <p>{w.premise}</p>
              <p>Playing as {w.player}</p>
              {offscreen && (
                <p>
                  Last turn · {offscreen.applied} of {offscreen.attempted} offscreen decisions completed. Missed
                  decisions follow existing schedules.
                </p>
              )}
              {!!w.belongings?.length && <p>Carrying · {w.belongings.join(", ")}</p>}
              <button className="primary" onClick={() => open("Fresh arrival")}>
                Fresh arrival
              </button>
              <p>Enter a copy of this setting with no prior encounters. This playthrough stays here.</p>
              <div className="row">
                <button onClick={() => void download(w).catch((e) => fail(message(e)))}>
                  <Download />
                  Export
                </button>
                <label className="upload">
                  <Upload />
                  Import
                  <input
                    type="file"
                    accept=".json"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file)
                        void task("Reading…", async () => {
                          const game = imported(JSON.parse(await file.text()))
                          await save(game)
                          enter(game)
                        })
                    }}
                  />
                </label>
                <button onClick={() => open("New world")}>
                  <Plus />
                  New
                </button>
              </div>
              {worlds.map((game) => (
                <button
                  key={game.id}
                  className="item"
                  onClick={() => void task("Opening…", async () => enter((await load(game.id))!))}
                >
                  <BookOpen />
                  {game.name}
                  <small>
                    Day {day(game.clock)} · {game.journal.length - 1} moves
                  </small>
                </button>
              ))}
              <p>Weft 2 keeps its worlds separate. Earlier saves stay on your device for use with beta 8.</p>
            </>
          )}
          {panel === "Fresh arrival" && (
            <>
              <p>
                Start a separate copy with the same places and cast. Review the setting and remove any unwanted
                backstory. Prior dialogue, assignments and introductions stay in the original.
              </p>
              <label>
                Starting place
                <select value={startAt} onChange={(e) => arrive(Number(e.target.value))}>
                  {w.places.map((pl, i) => (
                    <option value={i} key={i}>
                      {pl.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Setting
                <textarea rows={4} value={brief} onChange={(e) => describe(e.target.value)} />
              </label>
            </>
          )}
          {panel === "New world" && (
            <>
              <p>Start a separate story. Your current world stays in Worlds.</p>
              <label>
                Setting
                <select value={seed} onChange={(e) => pick(e.target.value)}>
                  <option>Greyhaven</option>
                  <option>Pale Meridian</option>
                  <option>Custom</option>
                </select>
              </label>
              {seed === "Custom" ? (
                <label>
                  World brief
                  <textarea
                    rows={4}
                    value={brief}
                    onChange={(e) => describe(e.target.value)}
                    placeholder="Where and when? Who lives here? What’s happening?"
                  />
                </label>
              ) : (
                <p>{seed === "Greyhaven" ? harbour.premise : orbital.premise}</p>
              )}
            </>
          )}
          {(panel === "New world" || panel === "Fresh arrival") && (
            <>
              <label>
                Your character · private notes
                <textarea
                  rows={2}
                  value={player}
                  onChange={(e) => identify(e.target.value)}
                  placeholder="Optional. Name, age, background…"
                  maxLength={1200}
                />
              </label>
              <label>
                What locals already know
                <input
                  value={known}
                  onChange={(e) => share(e.target.value)}
                  placeholder="Nothing. We’ve never met."
                  maxLength={600}
                />
              </label>
              <p>
                Leave both blank to just be there. Private notes stay on this device. Only the setting goes to
                the world generator.
              </p>
              <button
                className="primary"
                disabled={!!busy || (panel === "New world" && seed === "Custom" && !!online && !brief.trim())}
                onClick={start}
              >
                {busy ||
                  (panel === "New world" && seed === "Custom" && !online ? "Connect writer" : "Enter world")}
              </button>
              {busy && <button onClick={() => stop.current?.abort()}>Cancel</button>}
            </>
          )}

          {panel === "Travel" && (
            <>
              <p>
                {w.journey
                  ? "Choose where to return to the ground."
                  : "Walking to another location takes five minutes. People keep moving while you travel."}
              </p>
              {w.places.map((l, i) => (
                <button
                  key={i}
                  disabled={!w.journey && i === w.place}
                  className="item"
                  onClick={() => visit(i)}
                >
                  <MapPin />
                  {l.name}
                  <small>
                    {!w.journey && i === w.place ? "Here" : w.journey?.kind === "airborne" ? "Land →" : "Go →"}
                  </small>
                </button>
              ))}
            </>
          )}
          {panel === "People" &&
            w.people.map((p) => (
              <button className="item" key={p.id} onClick={() => choose(p.id)}>
                {p.name}
                <small>
                  {p.state === "gone" ? "Gone" : w.places[p.location].name} · {label(p)}
                </small>
              </button>
            ))}
          {panel === "Person" && selected && (
            <>
              <p>
                {selected.role} · {selected.pronouns} · {label(selected)}
              </p>
              <p>{selected.state === "gone" ? "Banished" : w.places[selected.location].name}</p>
              <div className="row">
                <button
                  className="primary"
                  onClick={() => {
                    setMode("Make happen")
                    aim(person)
                    open(null)
                    input.current?.focus()
                  }}
                >
                  <WandSparkles />
                  Make happen
                </button>
                {locals.includes(selected) && ["well", "injured"].includes(selected.state) && (
                  <button
                    onClick={() => {
                      setMode("Speak")
                      aim(person)
                      open(null)
                      input.current?.focus()
                    }}
                  >
                    <MessageCircle />
                    Speak
                  </button>
                )}
              </div>
              <details>
                <summary>Edit identity</summary>
                <form
                  onSubmit={(ev) => {
                    ev.preventDefault()
                    const fields = new FormData(ev.currentTarget)
                    const next = copy(w)
                    const p = next.people.find((a) => a.id === person)!
                    p.role = String(fields.get("role")).trim()
                    p.pronouns = String(fields.get("pronouns")) as Voice
                    next.revision++
                    next.updated = Date.now()
                    void task("Saving…", async () => {
                      await save(next, w.revision)
                      setWorld(next)
                      panelTo(null)
                    })
                  }}
                >
                  <label>
                    Role
                    <input name="role" maxLength={55} required defaultValue={selected.role} />
                  </label>
                  <label>
                    Pronouns
                    <select name="pronouns" defaultValue={selected.pronouns}>
                      <option>she/her</option>
                      <option>he/him</option>
                      <option>they/them</option>
                    </select>
                  </label>
                  <button className="primary">Save identity</button>
                </form>
              </details>
              <details>
                <summary>Private life</summary>
                {selected.decision && (
                  <>
                    <p>
                      Day {day(selected.decision.at)} · {time(selected.decision.at)} ·{" "}
                      {w.places[selected.decision.place].name}
                    </p>
                    <p>
                      {selected.name} {selected.decision.activity}.
                    </p>
                    <small>
                      {selected.decision.detail} · {selected.decision.model}
                    </small>
                  </>
                )}
                <p>{selected.goal}</p>
                {selected.belief && <p>Impression · {selected.belief}</p>}
                <p>Next destination · {w.places[selected.destination].name}</p>
                {selected.memories
                  .slice()
                  .reverse()
                  .map((s, i) => (
                    <p key={i}>{s}</p>
                  ))}
              </details>
            </>
          )}
          {panel === "Wait" &&
            [5, 15, 60, 360, 1440].map((n) => (
              <button
                key={n}
                className="item"
                onClick={() => void send({ mode: "Wait", text: n + " minutes", minutes: n })}
              >
                <Clock3 />
                {n < 60 ? n + " minutes" : n / 60 + " hours"}
                <small>{time(w.clock + n)}</small>
              </button>
            ))}
          {panel === "Changes" && (
            <>
              <p>
                Play your character with Act and Speak. Use Make happen once to set an outcome, such as “The
                ferry arrives early” or “My friend finds a job.” Then you return to Act. People see the event
                without automatically knowing its cause.
              </p>
              {activeFacts
                .slice()
                .reverse()
                .map((f) => (
                  <p key={f.turn}>
                    <small>
                      Turn {f.turn} · {w.places[f.place].name}
                    </small>
                    <br />
                    {f.text}
                  </p>
                ))}
              <button
                className="primary"
                onClick={() => {
                  setMode("Make happen")
                  open(null)
                  input.current?.focus()
                }}
              >
                Make something happen
              </button>
            </>
          )}
          {panel === "Create" && (
            <form
              onSubmit={(ev) => {
                ev.preventDefault()
                const form = new FormData(ev.currentTarget)
                const read = (k: string) => String(form.get(k) || "").trim()
                const name = read("name")
                if (!name) return
                void send({
                  mode: "Create",
                  text: name,
                  person:
                    creation === "Person"
                      ? {
                          name,
                          role: read("role"),
                          pronouns: read("pronouns") as Voice,
                          location: w.place,
                          destination: (w.place + 1) % w.places.length,
                          goal: read("goal") || "Get to know the area",
                          line: read("line") || "Do I know you?",
                          work: "looks around",
                        }
                      : undefined,
                })
              }}
            >
              <label>
                Create
                <select value={creation} onChange={(e) => create(e.target.value)}>
                  <option>Person</option>
                  <option>Place</option>
                </select>
              </label>
              <label>
                Name
                <input name="name" required maxLength={36} />
              </label>
              {creation === "Person" && (
                <>
                  <label>
                    Role
                    <input name="role" required maxLength={55} />
                  </label>
                  <label>
                    Pronouns
                    <select name="pronouns">
                      <option>she/her</option>
                      <option>he/him</option>
                      <option>they/them</option>
                    </select>
                  </label>
                  <label>
                    Private goal
                    <input name="goal" maxLength={200} />
                  </label>
                  <label>
                    First reply
                    <input name="line" maxLength={220} />
                  </label>
                </>
              )}
              <button className="primary">Create {creation.toLowerCase()}</button>
            </form>
          )}
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
        </div>
      </dialog>
    </>
  )
}
const root = createRoot(document.getElementById("root")!)
async function boot() {
  const last = localStorage.getItem(lastKey)
  let world = last ? await load(last) : undefined
  if (!world) world = (await library())[0]
  if (!world) {
    world = begin(harbour)
    await save(world)
  }
  localStorage.setItem(lastKey, world.id)
  root.render(<Game initial={world} />)
}
void boot().catch((e) => root.render(<p>Could not open local storage. {message(e)}</p>))
