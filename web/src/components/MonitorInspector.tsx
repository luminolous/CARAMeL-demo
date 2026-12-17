import { hasStopped, readableFeatures, valueRuleText } from '../lib/replay.ts'
import type { StopRule } from '../lib/rules.ts'
import type { MonitoredRun } from '../lib/types.ts'
import './MonitorInspector.css'

/** What the monitor sees, predicts and decides at step k. */
export function MonitorInspector({ data, k }: { data: MonitoredRun; k: number }) {
  const { run, steps, feature_labels } = data
  const step = steps[k - 1]
  const { behaviour, cost, c_hat } = step.contrib_share
  const shares = [
    { name: 'behaviour', value: behaviour },
    { name: 'cost', value: cost },
    { name: 'ĉ', value: c_hat },
  ]

  return (
    <section className="inspector" aria-labelledby="inspector-title">
      <h2 id="inspector-title">MONITOR INSPECTOR · STEP {k}</h2>

      <h3 className="inspector-features">1 · Prefix features (steps 1 … {k})</h3>
      <dl className="inspector-list">
        {readableFeatures(step, feature_labels).map((feature) => (
          <div key={feature.name}>
            <dt>
              <code className={feature.group === 'beh_' ? 'inspector-beh' : 'inspector-cost'}>{feature.group}</code>{' '}
              {feature.label}
            </dt>
            <dd>{feature.value}</dd>
          </div>
        ))}
      </dl>

      <h3 className="inspector-heads">2 · Heads</h3>
      <dl className="inspector-values">
        <div className="inspector-value-cost">
          <dt>ĉ (Mtok)</dt>
          <dd>{step.c_hat_mtok.toFixed(2)}</dd>
        </div>
        <div className="inspector-value-success">
          <dt>p&apos; (uses ĉ)</dt>
          <dd>{step.p_prime.toFixed(2)}</dd>
        </div>
      </dl>
      <p className="inspector-caption">What drove p&apos; (share of feature contribution)</p>
      <div className="inspector-bar" aria-hidden="true">
        {shares.map((share, i) => (
          <span key={share.name} className={`inspector-share-${i}`} style={{ flexGrow: share.value }} />
        ))}
      </div>
      <ul className="inspector-legend">
        {shares.map((share, i) => (
          <li key={share.name}>
            <span className={`inspector-share-${i}`} aria-hidden="true" />
            {share.name} {share.value.toFixed(2)}
          </li>
        ))}
      </ul>

      <h3 className="inspector-rule">3 · Value rule</h3>
      <p className="inspector-formula">
        {k < run.T ? valueRuleText(step, run) : 'The run ends at this step, so the rules do not decide.'}
      </p>
      <div className="inspector-chips">
        <RuleChip rule="d" data={data} k={k} />
        <RuleChip rule="b" data={data} k={k} />
      </div>
    </section>
  )
}

function RuleChip({ rule, data: { run }, k }: { rule: StopRule; data: MonitoredRun; k: number }) {
  const stopped = hasStopped(rule, k, run)
  const name = rule === 'd' ? 'Value rule (d)' : `Threshold (b) p' < ${run.tau_b.toFixed(3)}`
  const stop = rule === 'd' ? run.stop_step_d : run.stop_step_b
  return (
    <p className={`inspector-chip inspector-chip-${rule}`} data-stopped={stopped}>
      {name}: {stopped ? `STOP at step ${stop}` : 'continue'}
    </p>
  )
}
