import type { ReactNode } from 'react'
import { formatMtok } from '../lib/format.ts'
import { hasStopped, monitorState, valueRuleText, type MonitorState } from '../lib/replay.ts'
import type { StopRule } from '../lib/rules.ts'
import type { MonitoredRun } from '../lib/types.ts'
import { Burst } from './Effects.tsx'
import './RunStatus.css'

const PILL: Record<MonitorState, { text: string; look: 'continue' | 'watch' | 'stop' | 'ended' }> = {
  not_started: { text: 'Starts at step 3', look: 'ended' },
  continue: { text: 'Continue', look: 'continue' },
  watch: { text: 'Near threshold', look: 'watch' },
  stop: { text: 'Stop', look: 'stop' },
  stopped: { text: 'Stop', look: 'stop' },
  ended: { text: 'Run ended', look: 'ended' },
}

type StatusBarProps = {
  data: MonitoredRun
  /** 0 before the first step of a live run. */
  k: number
  stepLimit: number
  children?: ReactNode
}

export function StatusBar({ data: { run, steps }, k, stepLimit, children }: StatusBarProps) {
  const step = k > 0 ? steps[k - 1] : null
  const used = step?.used_mtok ?? 0
  const pill = PILL[step ? monitorState(step, run) : 'not_started']
  const overBudget = used > run.budget_token_mtok
  return (
    <div className="replay-status">
      <div className="replay-meter">
        <p>
          <span>STEP</span>
          <span>
            {k} of {stepLimit}
          </span>
        </p>
        <div aria-hidden="true">
          <span style={{ width: `${Math.min(100, (100 * k) / stepLimit)}%` }} />
        </div>
      </div>
      <div className="replay-meter replay-meter-tokens" data-over={overBudget}>
        <p>
          <span>TOKENS USED</span>
          <span>
            {used.toFixed(2)} / budget {formatMtok(run.budget_token_mtok)}
            {overBudget && ' · over'}
          </span>
        </p>
        <div aria-hidden="true">
          <span style={{ width: `${Math.min(100, (100 * used) / run.budget_token_mtok)}%` }} />
        </div>
      </div>
      <p className="replay-monitor">
        MONITOR <span key={pill.text} className={`replay-pill replay-pill-${pill.look}`}>{pill.text}</span>
      </p>
      {children}
    </div>
  )
}

type StopBannerProps = { rule: StopRule; data: MonitoredRun; k: number; note: string; title?: string }

/** Appears at the stop step of a rule and stays until the end of the run. */
export function StopBanner({ rule, data: { run, steps }, k, note, title }: StopBannerProps) {
  const stop = rule === 'd' ? run.stop_step_d : run.stop_step_b
  if (stop === null || !hasStopped(rule, k, run)) return null
  const step = steps[stop - 1]
  return (
    <div className={`replay-banner replay-banner-${rule}`}>
      <span className="replay-banner-icon">
        <Burst kind="stop" />
        <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
          <path d="M13 3 L27 3 L37 13 L37 27 L27 37 L13 37 L3 27 L3 13 Z" fill="#ffffff" />
          <rect x="11" y="18" width="18" height="4" rx="2" fill="currentColor" />
        </svg>
      </span>
      <div>
        <h2>{title ?? `${rule === 'd' ? 'Value rule' : 'Threshold rule (b)'} stops the run at step ${stop}`}</h2>
        {rule === 'd' ? (
          <p>
            Low expected value: likely expensive, and success is not likely enough to justify the remaining tokens.{' '}
            <span className="replay-banner-rule">p&apos; / ĉ = {valueRuleText(step, run)}</span>
          </p>
        ) : (
          <p>
            Low predicted success, whatever the cost.{' '}
            <span className="replay-banner-rule">
              p&apos; = {step.p_prime.toFixed(3)} &lt; {run.tau_b.toFixed(3)}
            </span>
          </p>
        )}
      </div>
      <p className="replay-banner-note">{note}</p>
    </div>
  )
}
