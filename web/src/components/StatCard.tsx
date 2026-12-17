import type { ReactNode } from 'react'
import { Card } from './Card.tsx'
import type { Tone } from './tone.ts'

type StatCardProps = { tone?: Tone; label: string; value: ReactNode; children: ReactNode }

export function StatCard({ tone, label, value, children }: StatCardProps) {
  return (
    <Card tone={tone}>
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
      <p className="stat-text">{children}</p>
    </Card>
  )
}
