import { formatTokens } from '../lib/format.ts'
import { monitorState, stepEvents, type MonitorState } from '../lib/replay.ts'
import type { MonitoredRun } from '../lib/types.ts'
import './AgentLog.css'

const SHOWN_STEPS = 4

const DECISION_TEXT: Record<MonitorState, string> = {
  not_started: 'monitor starts at step 3',
  continue: 'continue',
  watch: 'near threshold',
  stop: 'stop (d)',
  stopped: 'after stop (d)',
  ended: 'run ended',
}

type AgentLogProps = {
  data: MonitoredRun
  k: number
  /** A local run: all steps, each with its output in a part that opens and closes. */
  live?: boolean
}

/** The steps up to step k, newest first. The public replay shows only the last few. */
export function AgentLog({ data, k, live = false }: AgentLogProps) {
  return (
    <section className="agent-log" aria-labelledby="agent-log-title">
      <div className="agent-log-head">
        <h2 id="agent-log-title">{live ? 'LIVE AGENT LOG · ALL STEPS (LOCAL RUN)' : `AGENT LOG · LAST ${SHOWN_STEPS} STEPS`}</h2>
        <ul className="agent-log-legend" aria-label="Event colours">
          <li className="agent-log-warning">● scaffold warning</li>
          <li className="agent-log-limit">● limit</li>
          <li className="agent-log-monitor">● monitor</li>
        </ul>
      </div>
      <ol className={live ? 'agent-log-scroll' : undefined}>
        {data.steps
          .slice(live ? 0 : Math.max(0, k - SHOWN_STEPS), k)
          .reverse()
          .map((step) => (
            <AgentLogEntry key={step.k} data={data} k={step.k} live={live} open={step.k === k} />
          ))}
      </ol>
      <p className="agent-log-caption">
        {live
          ? 'Outputs above 6,000 characters are shortened in the middle.'
          : 'Public replay shows short snippets only, not the full trajectory.'}
      </p>
    </section>
  )
}

type AgentLogEntryProps = { data: MonitoredRun; k: number; live: boolean; open: boolean }

function AgentLogEntry({ data, k, live, open }: AgentLogEntryProps) {
  const step = data.steps[k - 1]
  const state = monitorState(step, data.run)
  const events = stepEvents(step, data)
  const result = `rc=${step.rc ?? 'none'}`
  const lines = step.obs.split('\n').length

  return (
    <li className={`agent-log-entry ${events.length > 0 ? `agent-log-entry-${events[0].kind}` : ''}`}>
      <div className="agent-log-meta">
        <h3>Step #{k}</h3>
        <p>
          tokens {formatTokens(step.tokens_in)} in / {formatTokens(step.tokens_out)} out
          {state !== 'not_started' && ` · p' ${step.p_prime.toFixed(2)} · ĉ ${step.c_hat_mtok.toFixed(2)}`} ·{' '}
          <span className={`agent-log-state-${state}`}>{DECISION_TEXT[state]}</span>
        </p>
      </div>
      {step.thought && (
        <p className="agent-log-thought">
          <b>THOUGHT</b> {step.thought.replace(/^THOUGHT:\s*/, '')}
        </p>
      )}
      <p className="agent-log-command">$ {step.action}</p>
      {live && step.obs ? (
        <details className="agent-log-details" open={open}>
          <summary>
            {result} · output, {lines} {lines === 1 ? 'line' : 'lines'}
          </summary>
          <pre className="agent-log-output" tabIndex={0} role="region" aria-label={`Output of step ${k}`}>{step.obs}</pre>
        </details>
      ) : (
        <p className="agent-log-output">
          ↳ {result} · {step.obs || '(no output)'}
        </p>
      )}
      {events.map((event) => (
        <p key={event.text} className={`agent-log-event agent-log-${event.kind}`}>
          ⚑ {event.text}
        </p>
      ))}
    </li>
  )
}
