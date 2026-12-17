import type { ComponentProps } from 'react'
import type { Tone } from './tone.ts'

type CardProps = ComponentProps<'div'> & { tone?: Tone }

/** White panel with a comic border and a solid offset shadow in the accent colour. */
export function Card({ tone = 'caramel', className = '', ...props }: CardProps) {
  return <div className={`card tone-${tone} ${className}`.trim()} {...props} />
}
