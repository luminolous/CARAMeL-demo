import { Fragment, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '../components/Button.tsx'
import { Card } from '../components/Card.tsx'
import { SectionTitle } from '../components/SectionTitle.tsx'
import { useRun, useRunIndex, useSummary, type Loadable } from '../lib/data.ts'
import type { Summary } from '../lib/types.ts'
import { buildExample, type WalkthroughExample } from '../lib/walkthrough.ts'
import './HowItWorks.css'
import { STAGES, type Part, type Stage } from './howItWorksStages.ts'

const PARTS: { part: Part; label: string }[] = [
  { part: 'run', label: 'At run time · every step' },
  { part: 'offline', label: 'Offline · once per fold' },
]

const firstStageOf = (part: Part) => STAGES.findIndex((s) => s.part === part)

/** New position after an arrow key, or null for other keys. */
function arrowTarget(event: KeyboardEvent, position: number, count: number): number | null {
  if (event.key === 'ArrowRight') return Math.min(position + 1, count - 1)
  if (event.key === 'ArrowLeft') return Math.max(position - 1, 0)
  return null
}

export function HowItWorks() {
  const summary = useSummary()
  const example = useExample()
  // One index over both parts, so Previous and Next can cross from one tab to the other.
  const [index, setIndex] = useState(0)
  const stage = STAGES[index]

  return (
    <div className="page container">
      <SectionTitle level={1} title="How CARAMeL works">
        Follow one decision from start to end. Each stage shows what goes in, what comes out, and the numbers for one
        example step of a recorded run.
      </SectionTitle>

      <PartTabs part={stage.part} onSelect={(part) => setIndex(firstStageOf(part))} />

      <div role="tabpanel" id="how-panel" aria-labelledby={`how-tab-${stage.part}`}>
        <StageRail index={index} onSelect={setIndex} />
        <StageCard
          stage={stage}
          index={index}
          onSelect={setIndex}
          summary={summary.status === 'ready' ? summary.data : null}
          example={example}
        />
      </div>

      <Principles />
    </div>
  )
}

/** The stop step of the run that only the value rule stops. */
function useExample(): Loadable<WalkthroughExample> {
  const runIndex = useRunIndex()
  const entry =
    runIndex.status === 'ready' ? runIndex.data.runs.find((r) => r.case === 'only_value_rule_stops') : undefined
  const run = useRun(entry?.file ?? null)

  if (runIndex.status === 'error') return runIndex
  if (runIndex.status === 'ready' && !entry) return { status: 'error', message: 'The example run is missing' }
  return run.status === 'ready' ? { status: 'ready', data: buildExample(run.data) } : run
}

function PartTabs({ part, onSelect }: { part: Part; onSelect: (part: Part) => void }) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  return (
    <div className="how-tabs" role="tablist" aria-label="Part of the workflow">
      {PARTS.map((p, i) => (
        <button
          key={p.part}
          ref={(el) => {
            tabs.current[i] = el
          }}
          type="button"
          role="tab"
          id={`how-tab-${p.part}`}
          aria-controls="how-panel"
          aria-selected={p.part === part}
          tabIndex={p.part === part ? 0 : -1}
          onClick={() => onSelect(p.part)}
          onKeyDown={(event) => {
            const target = arrowTarget(event, i, PARTS.length)
            if (target === null) return
            event.preventDefault()
            onSelect(PARTS[target].part)
            tabs.current[target]?.focus()
          }}
        >
          {p.label}
        </button>
      ))}
    </div>
  )
}

function StageRail({ index, onSelect }: { index: number; onSelect: (index: number) => void }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const { part } = STAGES[index]
  const start = firstStageOf(part)
  const stages = STAGES.filter((s) => s.part === part)

  return (
    <div className="how-rail" role="group" aria-label="Stages">
      {stages.map((stage, i) => (
        <Fragment key={stage.short}>
          {i > 0 && (
            <svg className="how-arrow" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M5 12 H18 M13 6 L19 12 L13 18"
                stroke="currentColor"
                strokeWidth="2.5"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
          <button
            ref={(el) => {
              buttons.current[i] = el
            }}
            type="button"
            className={`how-stage-button tone-${stage.tone}`}
            aria-current={start + i === index ? 'step' : undefined}
            onClick={() => onSelect(start + i)}
            onKeyDown={(event) => {
              const target = arrowTarget(event, i, stages.length)
              if (target === null) return
              event.preventDefault()
              onSelect(start + target)
              buttons.current[target]?.focus()
            }}
          >
            <span className="how-stage-number">{i + 1}</span>
            {stage.short}
          </button>
        </Fragment>
      ))}
    </div>
  )
}

/** Text that may need numbers from summary.json. Shows "…" until they are loaded. */
function resolve(text: string | ((summary: Summary) => string), summary: Summary | null): string {
  if (typeof text === 'string') return text
  return summary ? text(summary) : '…'
}

type StageCardProps = {
  stage: Stage
  index: number
  onSelect: (index: number) => void
  summary: Summary | null
  example: Loadable<WalkthroughExample>
}

function StageCard({ stage, index, onSelect, summary, example }: StageCardProps) {
  const count = STAGES.filter((s) => s.part === stage.part).length
  const next = STAGES[index + 1]
  const nextLabel = !next ? 'Back to the start ›' : next.part !== stage.part ? 'See the offline part ›' : 'Next ›'

  return (
    <Card tone={stage.tone} className="how-card">
      <div className="how-text">
        <div aria-live="polite">
          {/* The key starts the animation for each stage. */}
          <div key={index} className="how-swap">
            <p className="stat-label">
              Stage {index - firstStageOf(stage.part) + 1} of {count}
            </p>
            <h2>{stage.title}</h2>
            <p className="how-what">{stage.what}</p>
          </div>
        </div>
        <dl key={`io-${index}`} className="how-io how-swap">
          <div>
            <dt>IN</dt>
            <dd>{resolve(stage.input, summary)}</dd>
          </div>
          <div className="how-out">
            <dt>OUT</dt>
            <dd>{stage.output}</dd>
          </div>
        </dl>
        <p className="how-note">{resolve(stage.note, summary)}</p>
        <div className="how-buttons">
          <Button disabled={index === 0} onClick={() => onSelect(index - 1)}>
            ‹ Previous
          </Button>
          <Button variant="primary" onClick={() => onSelect(next ? index + 1 : 0)}>
            {nextLabel}
          </Button>
        </div>
      </div>
      <ExamplePanel key={index} stage={stage} example={example} />
    </Card>
  )
}

function ExamplePanel({ stage, example }: { stage: Stage; example: Loadable<WalkthroughExample> }) {
  if (example.status === 'loading') return <div className="how-example">Loading …</div>
  if (example.status === 'error') {
    return (
      <div className="how-example" role="alert">
        The example could not be loaded. Reload the page to try again.
      </div>
    )
  }
  const { title, rows, formula } = stage.example(example.data)
  return (
    <div className="how-example how-swap">
      <h3>EXAMPLE · {title}</h3>
      <dl>
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd className={`how-value-${row.colour ?? 'plain'}`}>{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="how-formula">{formula}</p>
    </div>
  )
}

function Principles() {
  return (
    <section className="how-principles" aria-label="Principles">
      <div className="how-principle how-principle-continue">
        <h3>Black-box</h3>
        <p>Reads only the log: commands, outputs and token counts. No model weights or hidden reasoning.</p>
      </div>
      <div className="how-principle how-principle-cost">
        <h3>No peeking ahead</h3>
        <p>Features at step k use steps 1 … k only, the same as a monitor that runs alongside the agent.</p>
      </div>
      <div className="how-principle how-principle-stop">
        <h3>Same inputs, new decision</h3>
        <p>The threshold rule (b) sees the same p&apos; and ĉ. Only the stop decision changes.</p>
      </div>
    </section>
  )
}
