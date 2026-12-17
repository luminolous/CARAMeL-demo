import type { ReactNode } from 'react'
import type { Tone } from './tone.ts'

/** Small uppercase label in an accent colour, without a background. */
export function Tag({ tone = 'caramel', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`tag tone-${tone}`}>{children}</span>
}
