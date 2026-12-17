import { useEffect, useRef, useState } from 'react'
import { burstFrom, prefersReducedMotion } from '../lib/effects.ts'

const LINES: [string, string][] = [
  ['Not worth the tokens.', 'Stop here!'],
  ['Cheap and promising.', 'Keep going!'],
  ['I only read the log.', 'No peeking ahead!'],
]

/** How far the pupils move, in units of the SVG. */
const LOOK = 2.4

/** Hero illustration: the caramel cube with a monocle, a speech bubble and a STOP tag. A click changes its line. */
export function Mascot() {
  const [clicks, setClicks] = useState(0)
  const body = useRef<SVGSVGElement>(null)
  const [first, second] = LINES[clicks % LINES.length]

  // The eyes follow the pointer.
  useEffect(() => {
    if (prefersReducedMotion()) return
    const look = (event: PointerEvent) => {
      if (!body.current) return
      const box = body.current.getBoundingClientRect()
      const [dx, dy] = [event.clientX - (box.left + box.width / 2), event.clientY - (box.top + box.height / 2)]
      const length = Math.max(Math.hypot(dx, dy), 60)
      body.current.style.setProperty('--look-x', `${((LOOK * dx) / length).toFixed(2)}px`)
      body.current.style.setProperty('--look-y', `${((LOOK * dy) / length).toFixed(2)}px`)
    }
    window.addEventListener('pointermove', look, { passive: true })
    return () => window.removeEventListener('pointermove', look)
  }, [])

  return (
    <div className="mascot">
      <div className="mascot-tile" />
      <div className="mascot-outline" />
      <i className="mascot-coin mascot-coin-1" aria-hidden="true" />
      <i className="mascot-coin mascot-coin-2" aria-hidden="true" />
      <i className="mascot-coin mascot-coin-3" aria-hidden="true" />
      <button
        type="button"
        className="mascot-button"
        aria-label="Caramel, the monitor mascot. Click for another line."
        data-no-tap=""
        onClick={(event) => {
          setClicks(clicks + 1)
          burstFrom(event.currentTarget, 'splash')
        }}
      >
        <svg ref={body} className="mascot-body" width="240" height="250" viewBox="0 0 120 125" aria-hidden="true">
          <ellipse cx="60" cy="118" rx="40" ry="5" fill="#92400E" opacity="0.18" />
          {/* The key starts the hop again at each click. */}
          <g key={clicks} className={clicks > 0 ? 'mascot-hop' : undefined}>
            <rect x="14" y="20" width="92" height="88" rx="24" fill="#D97706" />
            <rect x="14" y="20" width="92" height="88" rx="24" fill="#FBBF24" opacity="0.35" />
            <path
              d="M16 40 Q16 20 36 20 L84 20 Q104 20 104 40 L104 44 Q96 52 90 44 Q84 58 76 46 Q66 56 58 44 Q48 54 40 44 Q30 56 24 44 Q20 48 16 44 Z"
              fill="#FFFBEB"
            />
            <path className="mascot-drip" d="M87 46 Q84 56 88 58 Q92 56 89 46 Z" fill="#FFFBEB" />
            <g className="mascot-eye">
              <circle cx="44" cy="66" r="7" fill="#451A03" />
              <circle cx="46.5" cy="63.5" r="2.2" fill="#FFFFFF" />
            </g>
            <circle cx="78" cy="66" r="11" fill="#FFFFFF" opacity="0.5" stroke="#78350F" strokeWidth="3" />
            <g className="mascot-eye">
              <circle cx="78" cy="66" r="6" fill="#451A03" />
              <circle cx="80.5" cy="63.5" r="2" fill="#FFFFFF" />
            </g>
            <path d="M88 74 L96 86" stroke="#78350F" strokeWidth="3" strokeLinecap="round" />
            <ellipse cx="32" cy="80" rx="6" ry="3.5" fill="#FCA5A5" />
            <ellipse cx="90" cy="82" rx="5" ry="3" fill="#FCA5A5" />
            <path d="M54 82 Q60 88 66 82" stroke="#451A03" strokeWidth="3" fill="none" strokeLinecap="round" />
          </g>
        </svg>
      </button>
      <p key={`line-${clicks}`} className="mascot-speech" aria-live="polite">
        {first}
        <br />
        {second}
      </p>
      <p className="mascot-stop">STOP</p>
    </div>
  )
}
