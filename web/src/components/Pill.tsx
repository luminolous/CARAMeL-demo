import type { ReactNode } from 'react'
import type { Tone } from './tone.ts'

export function Pill({ tone = 'caramel', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`pill tone-${tone}`}>{children}</span>
}
