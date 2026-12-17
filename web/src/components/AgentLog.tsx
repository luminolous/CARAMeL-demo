import { formatTokens } from '../lib/format.ts'
import { monitorState, stepEvents, type MonitorState } from '../lib/replay.ts'
import type { RunData } from '../lib/types.ts'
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

/** The last few steps up to step k, newest first. */
export function AgentLog({ data, k }: { data: RunData; k: number }) {
  return (
    <section className="agent-log" aria-labelledby="agent-log-title">
      <div className="agent-log-head">
        <h2 id="agent-log-title">AGENT LOG · LAST {SHOWN_STEPS} STEPS</h2>
        <ul className="agent-log-legend" aria-label="Event colours">
          <li className="agent-log-warning">● scaffold warning</li>
          <li className="agent-log-limit">● limit</li>
          <li className="agent-log-monitor">● monitor</li>
        </ul>
      </div>
      <ol>
        {data.steps
          .slice(Math.max(0, k - SHOWN_STEPS), k)
          .reverse()
          .map((step) => (
            <AgentLogEntry key={step.k} data={data} k={step.k} />
          ))}
      </ol>
      <p className="agent-log-caption">Public replay shows short snippets only, not the full trajectory.</p>
    </section>
  )
}

function AgentLogEntry({ data, k }: { data: RunData; k: number }) {
  const step = data.steps[k - 1]
  const state = monitorState(step, data.run)
  const events = stepEvents(step, data)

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
      <p className="agent-log-output">
        ↳ rc={step.rc ?? 'none'} · {step.obs || '(no output)'}
      </p>
      {events.map((event) => (
        <p key={event.text} className={`agent-log-event agent-log-${event.kind}`}>
          ⚑ {event.text}
        </p>
      ))}
    </li>
  )
}
