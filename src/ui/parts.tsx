import { useEffect, useId, useRef, type ReactNode } from "react"

export const reason = (e: unknown) => (e instanceof Error && e.message ? e.message : "Something went wrong.")
export const moment = (at: number) => {
  const d = new Date(at)
  const days = Math.floor((Date.now() - at) / 86400000)
  return days < 1 ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" })
}

const word = (c: string | undefined) => !!c && c !== " " && c !== "\n" && c !== "“" && c !== "—" && c !== "("
/** Curly apostrophes, and *this* in italics. That's all the formatting a page gets. */
export function Prose({ text }: { text: string }) {
  let s = ""
  for (let i = 0; i < text.length; i++) s += text[i] === "'" ? (word(text[i - 1]) ? "’" : "‘") : text[i]
  return (
    <div className="prose">
      {s.split("\n\n").map((para, i) => (
        <p key={i}>{para.split("*").map((x, j, all) => (j % 2 && j < all.length - 1 ? <em key={j}>{x}</em> : j % 2 ? "*" + x : x))}</p>
      ))}
    </div>
  )
}

export function Field(p: { label: string; value: string; set: (s: string) => void; rows?: number; placeholder?: string; note?: string; disabled?: boolean; type?: string }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{p.label}</label>
      {p.note && <p className="note">{p.note}</p>}
      {p.rows ? (
        <textarea id={id} rows={p.rows} value={p.value} placeholder={p.placeholder} disabled={p.disabled} onChange={(e) => p.set(e.target.value)} />
      ) : (
        <input id={id} type={p.type ?? "text"} value={p.value} placeholder={p.placeholder} disabled={p.disabled} autoComplete="off" autoCapitalize="off" onChange={(e) => p.set(e.target.value)} />
      )}
    </div>
  )
}

export function Sheet({ title, close, children, up }: { title: string; close: () => void; children: ReactNode; up?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} onClose={close} onClick={(e) => e.target === ref.current && close()} aria-label={title}>
      <div className="sheet">
        <header>
          <h2>{title}</h2>
          {up && (
            <button className="quiet" onClick={up}>
              Everybody
            </button>
          )}
          <button className="quiet" onClick={close}>
            Close
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

/** Somebody's face, or somewhere, with a way to have it drawn. */
export function Picture({ src, alt, busy, draw, ask, wide }: { src?: string; alt: string; busy: boolean; draw: () => void; ask: string; wide?: boolean }) {
  return (
    <div className={wide ? "picture wide" : "picture"}>
      {src && <img src={src} alt={alt} />}
      <button className={src ? "quiet" : ""} disabled={busy} onClick={draw}>
        {busy ? "Drawing" : src ? "Draw it again" : ask}
      </button>
    </div>
  )
}

/** Something that can't be undone asks once, in place. */
export function Sure({ ask, yes, act }: { ask: string; yes: string; act: () => void }) {
  return (
    <details className="sure">
      <summary>{ask}</summary>
      <button onClick={act}>{yes}</button>
    </details>
  )
}
