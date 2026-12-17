import { useEffect, useRef } from 'react'
import { burstFrom, tapEffect, type BurstKind } from '../lib/effects.ts'

/** Adds the click effect to the whole page. */
export function TapEffects() {
  useEffect(() => {
    document.addEventListener('click', tapEffect)
    return () => document.removeEventListener('click', tapEffect)
  }, [])
  return null
}

/** Caramel that drips from the top edge and pulls back. Give it a new key for each page change. */
export function CaramelPour() {
  return (
    <div className="caramel-pour" aria-hidden="true">
      <svg viewBox="0 0 1200 300" preserveAspectRatio="none">
        <path
          fill="var(--caramel-600)"
          d="M0 0 H1200 V150 Q1170 210 1130 160 Q1090 110 1050 190 Q1010 290 960 190 Q920 120 870 170 Q820 230 770 150 Q730 100 680 200 Q630 300 575 190 Q535 120 480 160 Q430 200 390 150 Q350 110 300 210 Q255 285 205 180 Q165 110 120 170 Q60 230 0 140 Z"
        />
        <path
          fill="var(--caramel-300)"
          d="M0 0 H1200 V95 Q1160 150 1110 105 Q1060 70 1010 135 Q960 205 905 125 Q860 75 800 115 Q745 155 700 95 Q650 60 600 140 Q550 210 495 120 Q450 70 400 105 Q350 140 300 95 Q250 65 200 130 Q140 195 90 115 Q45 70 0 95 Z"
        />
      </svg>
    </div>
  )
}

/** Plays a burst from the parent element when it appears. */
export function Burst({ kind }: { kind: BurstKind }) {
  const marker = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    // Wait for the layout of the new element.
    const frame = requestAnimationFrame(() => {
      if (marker.current?.parentElement) burstFrom(marker.current.parentElement, kind)
    })
    return () => cancelAnimationFrame(frame)
  }, [kind])
  return <span ref={marker} hidden />
}
