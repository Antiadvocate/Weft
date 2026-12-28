import React, { memo } from "react"
import { type World } from "./world"

export function Sigil() {
  return (
    <svg width="34" height="36" viewBox="0 0 40 42" fill="none" stroke="currentColor" strokeWidth="1.55">
      <path d="M3 10 13 32 31 4M37 10 27 32 9 4M3 20 13 40 36 3M37 20 27 40 4 3" />
      <path d="m20 1 3 5-3 5-3-5Z" fill="currentColor" />
    </svg>
  )
}
function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
const many = (n: number) => Array.from({ length: n }, (_, i) => i)
export const Landscape = memo(function Landscape({
  night,
  moons,
  kind,
}: {
  night: boolean
  moons: number
  kind: string
}) {
  const r = random(614)
  const ridge = (base: number, amp: number, phase: number) => {
    let y = base
    return (
      "M0 300 " +
      many(401)
        .map((i) => {
          const x = i * 3
          y =
            base -
            amp *
              (Math.sin(i * 0.027 + phase) +
                0.36 * Math.sin(i * 0.074) +
                0.19 * Math.sin(i * 0.18 + phase) +
                r() * 0.14)
          return "L" + x + " " + Math.round(y)
        })
        .join("") +
      "V300Z"
    )
  }
  if (kind !== "harbour")
    return (
      <svg className="landscape" viewBox="0 0 1200 286" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <radialGradient id="planet" cx=".64" cy=".06">
            <stop stopColor="#ffe2b3" />
            <stop offset=".22" stopColor="#d89d7c" />
            <stop offset=".54" stopColor="#675c74" />
            <stop offset="1" stopColor="#151c2d" />
          </radialGradient>
          <linearGradient id="space">
            <stop stopColor="#101918" />
            <stop offset="1" stopColor="#263353" />
          </linearGradient>
        </defs>
        <path fill="url(#space)" d="M0 0h1200v286H0z" />
        {many(260).map((i) => (
          <circle key={i} cx={r() * 1200} cy={r() * 286} r={r() * 1.3} fill="#ffefce" opacity={r()} />
        ))}
        <circle cx="935" cy="436" r="353" fill="url(#planet)" stroke="#ffe7c7" strokeWidth="2" />
        <path d="M472 281Q690 47 1200 90M584 255Q782 41 1200 74" stroke="#edd5ca" fill="none" opacity=".4" />
        {many(moons).map((i) => (
          <circle key={i} cx={727 + i * 87} cy={63 - i * 11} r={19 - i * 4} fill="url(#planet)" />
        ))}
      </svg>
    )
  return (
    <svg className="landscape" viewBox="0 0 1200 286" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor={night ? "#17263c" : "#384f57"} />
          <stop offset=".36" stopColor={night ? "#475672" : "#b17a67"} />
          <stop offset=".66" stopColor={night ? "#b69892" : "#ffbb78"} />
          <stop offset="1" stopColor="#464952" />
        </linearGradient>
        <radialGradient id="glow">
          <stop stopColor="#ffe4a7" />
          <stop offset=".26" stopColor="#ffb05c" stopOpacity=".9" />
          <stop offset="1" stopColor="#ffc774" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="fade">
          <stop stopColor="#101918" />
          <stop offset=".32" stopColor="#101918" stopOpacity=".77" />
          <stop offset=".64" stopColor="#101918" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="shore" x2="0" y2="1">
          <stop stopColor="#573f3a" />
          <stop offset="1" stopColor="#162827" />
        </linearGradient>
        <path
          id="fir"
          d="M0 0l-3 10 2-1-5 9 3-1-6 9 5-2-7 12 6-2-8 12 12-3v7h2v-7l11 3-7-12 6 2-7-12 5 2-6-9 3 1-5-9 2 1Z"
        />
        <filter id="grain">
          <feTurbulence baseFrequency=".55" numOctaves="3" stitchTiles="stitch" />
        </filter>
      </defs>
      <path fill="url(#sky)" d="M0 0h1200v286H0z" />
      <ellipse cx="797" cy="114" rx="292" ry="180" fill="url(#glow)" opacity={night ? 0.26 : 0.95} />
      {(!night || moons > 0) && <circle cx="797" cy="107" r="42" fill={night ? "#f3edda" : "#fff0b8"} />}
      {moons > 1 && <circle cx="891" cy="66" r="22" fill="#f7edd0" />}
      {moons > 2 && <circle cx="646" cy="60" r="16" fill="#efe8d8" />}
      {many(46).map((i) => (
        <ellipse
          key={i}
          cx={r() * 1200}
          cy={12 + r() * 116}
          rx={4 + r() * 120}
          ry={0.45 + r() * 2.8}
          fill={i % 4 ? "#ebaf86" : "#a96d5a"}
          opacity={r() * 0.45}
        />
      ))}
      <path d={ridge(140, 39, 1)} fill="#885f59" opacity=".78" />
      <path d={ridge(165, 32, 3)} fill="#51454a" />
      <path d={ridge(183, 33, 4)} fill="#353b41" />
      {many(125).map((i) => (
        <use
          key={i}
          href="#fir"
          fill="#353b41"
          transform={
            "translate(" +
            i * 10 +
            " " +
            (177 - 32 * Math.sin(i * 0.09 + 4) + r() * 13) +
            ") scale(" +
            (0.2 + r() * 0.6) +
            ")"
          }
        />
      ))}
      <path d="M0 196H1200V286H0z" fill="#7a6660" />
      {many(235).map((i) => (
        <path
          key={i}
          d={"M" + (i % 3 ? 590 + r() * 440 : 755 + r() * 83) + " " + (196 + r() * 90) + "h" + (1 + r() * 51)}
          stroke={i % 3 ? "#3b4349" : "#ffbf7c"}
          opacity={0.15 + r() * 0.63}
          strokeWidth={r() * 2}
        />
      ))}
      <path d="M0 215Q620 177 734 235L535 286H0Z M1200 134L866 207 1106 245 981 286H1200Z" fill="#1e2a2d" />
      {many(36).map((i) => {
        const x = i < 24 ? 880 + r() * 291 : 471 + r() * 190,
          y = (i < 24 ? 186 - (x - 865) * 0.14 : 197) + r() * 30
        const s = 0.46 + r() * 0.75
        return (
          <g key={i} transform={"translate(" + x + " " + y + ") scale(" + s + ")"}>
            <path d="M-22 2V-22L-10-36 17-34 26-19V2Z" fill="url(#shore)" />
            <path
              d="M-25-19 -11-38H16L28-19H1L-11-34-22-19Z"
              fill="#172628"
              stroke="#ca8863"
              strokeWidth=".65"
            />
            <path d="M-21 2V-20L-11-34 1-19V2" fill="#172526" />
            {many(5).map((j) => (
              <rect
                key={j}
                x={j * 8 - 16}
                y={-14}
                width="3.4"
                height="6"
                fill={r() > 0.46 ? "#fdba60" : "#172325"}
              />
            ))}
          </g>
        )
      })}
      <g fill="#192626">
        <path d="M949 194V98h25v94ZM941 101l20-66 19 66Z" />
        <path d="M961 19v32m-7-25h14" stroke="#192626" strokeWidth="2" />
        <path d="M953 112q2-9 5 0v13h-5zm11 0q2-9 5 0v13h-5z" fill="#f0af58" />
        <path d="M930 197v-38l21-25h61l27 30v36z" />
        <path d="M925 161l25-29h65l27 31h-66l-25-27-21 25" fill="#101e21" />
        {many(5).map((i) => (
          <rect key={i} x={946 + i * 18} y="169" width="4" height="11" fill="#cf8c4d" />
        ))}
      </g>
      <path d="M675 235h70l-10 9h-50zM710 235v-56l-27 48 25-1v9m6-48v38h19z" fill="#233134" />
      <path d="M710 178v61" stroke="#233134" strokeWidth="2" />
      {many(9).map((i) => (
        <path
          key={i}
          transform={
            "translate(" + (668 + r() * 105) + " " + (51 + r() * 56) + ") scale(" + (0.4 + r() * 0.8) + ")"
          }
          d="M-7-2Q-2-2 0 2Q2-3 7-4"
          fill="none"
          stroke="#473638"
          strokeWidth="1.5"
        />
      ))}
      <path d="M0 117 410 197 637 263 787 286H0ZM1200 119 1125 201 912 286h288Z" fill="#101d1c" />
      {many(44).map((i) => {
        const x = i < 25 ? 255 + r() * 371 : 1045 + r() * 168
        const s = x < 660 ? 0.3 + (645 - x) * 0.007 + r() : 0.7 + (x - 1045) * 0.016 + r() * 1.9
        return (
          <use
            key={i}
            href="#fir"
            fill={i % 2 ? "#101d1c" : "#142321"}
            transform={"translate(" + x + " " + (283 - 49 * s) + ") scale(" + s + ")"}
          />
        )
      })}
      <rect width="1200" height="286" filter="url(#grain)" opacity=".14" style={{ mixBlendMode: "overlay" }} />
      <rect width="1200" height="286" fill="url(#fade)" />
    </svg>
  )
})
export function Atlas({ world: w, travel }: { world: World; travel: (i: number) => void }) {
  const r = random(8)
  const coords = [
    [144, 107],
    [88, 36],
    [241, 61],
    [59, 159],
    [224, 165],
  ]
  if (w.art !== "harbour" || w.places.length !== 5)
    return (
      <div className="routes">
        {w.places.map((l, i) => (
          <button key={i} onClick={() => travel(i)} disabled={!w.journey && w.place === i}>
            {w.place === i ? "◆" : "◇"} {l.name}
          </button>
        ))}
      </div>
    )
  return (
    <div className="atlas">
      <svg viewBox="0 0 300 211" aria-hidden="true">
        <defs>
          <pattern id="waves" width="12" height="7" patternUnits="userSpaceOnUse">
            <path d="M0 3q3-2 6 0t6 0" fill="none" stroke="#86afb3" opacity=".22" />
          </pattern>
        </defs>
        <path fill="#233537" d="M0 0H300V211H0Z" />
        <path fill="url(#waves)" d="M0 0H300V211H0Z" />
        <path
          fill="#303c30"
          stroke="#7e8060"
          d="M0 0H268Q315 30 246 56L207 69Q221 115 150 106Q96 138 161 160L189 141Q242 129 233 157Q290 200 218 211H0Z"
        />
        {many(90).map((i) => {
          const x = r() * 190,
            y = r() * 208
          return (
            <path
              key={i}
              transform={"translate(" + x + " " + y + ")"}
              d="M-3 4L0-3 3 4ZM0 4v3"
              fill="#20302d"
              stroke="#7f895f"
              strokeWidth=".6"
              opacity=".68"
            />
          )
        })}
        <path
          d="M0 65 44 77 88 36 120 57 144 107 112 146 59 159 34 209M88 36 193 36 241 61 148 106 155 141 224 165 155 183 59 159"
          stroke="#cbb080"
          strokeDasharray="3 4"
          strokeWidth="1.3"
          fill="none"
        />
        <g transform="translate(267 112)" fill="#c7bc95">
          <path d="M0-17 3-3 14 0 3 2 0 16-3 2-14 0-3-3Z" />
          <circle r="8" stroke="#c7bc95" fill="none" />
        </g>
      </svg>
      {w.places.slice(0, 5).map((l, i) => (
        <button
          key={i}
          disabled={i === w.place}
          style={{ left: coords[i][0] / 3 + "%", top: coords[i][1] / 2.11 + "%" }}
          onClick={() => travel(i)}
        >
          <span />
          {l.name}
        </button>
      ))}
    </div>
  )
}
