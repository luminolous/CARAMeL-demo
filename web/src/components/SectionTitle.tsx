import type { ReactNode } from 'react'

type SectionTitleProps = { level?: 1 | 2; title: string; children?: ReactNode }

/** Heading with an optional lead paragraph. Use level 1 once per page. */
export function SectionTitle({ level = 2, title, children }: SectionTitleProps) {
  const Heading = level === 1 ? 'h1' : 'h2'
  return (
    <div className="section-title">
      <Heading>{title}</Heading>
      {children && <p>{children}</p>}
    </div>
  )
}
