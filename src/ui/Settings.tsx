import { useState } from "react"
import type { Config } from "../engine/types"
import { deepseek } from "../store"
import { ModelPicker } from "./Models"
import { Field, Sheet } from "./parts"

export function Settings({ config, save, close }: { config: Config; save: (c: Config) => void; close: () => void }) {
  const [c, set] = useState(config)
  const done = () => {
    const id = (s: string) => s.trim() || deepseek
    save({ ...c, key: c.key.trim(), people: id(c.people), page: id(c.page), record: id(c.record) })
    close()
  }
  return (
    <Sheet title="Settings" close={done}>
      <Field
        label="OpenRouter key"
        type="password"
        value={c.key}
        set={(key) => set({ ...c, key })}
        placeholder="sk-or-…"
        note="It stays on this device and goes to OpenRouter and nowhere else. What you play is sent there too, to whichever models you pick below."
      />
      <h3>Models</h3>
      <p className="note">Weft was built and tuned on DeepSeek V4.1 Flash, where a page costs a fraction of a cent. You can use any text model on OpenRouter.</p>
      <ModelPicker label="The people" value={c.people} set={(people) => set({ ...c, people })} note="Decides what each person says and does. If you spend more anywhere, spend it here." />
      <ModelPicker label="The page" value={c.page} set={(page) => set({ ...c, page })} note="Writes what you read, around the words people already chose." />
      <ModelPicker label="The record" value={c.record} set={(record) => set({ ...c, record })} note="Keeps track of what happened and writes the diaries. A cheap, quick one is right." />
      <h3>Pictures</h3>
      <label className="switch">
        <input type="checkbox" checked={!!c.pictures} onChange={(e) => set({ ...c, pictures: e.target.checked })} />
        <span>
          Draw people and places as you meet them
          <small>Each one's drawn once and kept, for about a cent. With this off, you can still have one drawn from People or Story.</small>
        </span>
      </label>
      <div className="row">
        <button className="main" onClick={done}>
          Save
        </button>
        {(c.page !== c.people || c.record !== c.people) && <button onClick={() => set({ ...c, page: c.people, record: c.people })}>Use the first one for all three</button>}
        {(c.people !== deepseek || c.page !== deepseek || c.record !== deepseek) && <button onClick={() => set({ ...c, people: deepseek, page: deepseek, record: deepseek })}>Use DeepSeek for everything</button>}
      </div>
    </Sheet>
  )
}
