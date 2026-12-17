import { useState } from 'react'
import { agentRecalls, deployableView, sameAtAllTargets } from '../lib/explorer.ts'
import { formatInterval, formatPct, formatPp, formatRecall } from '../lib/format.ts'
import type { Calibration, Deployable, DeployableRow, Target } from '../lib/types.ts'
import { SectionTitle } from './SectionTitle.tsx'
import { Segmented } from './Segmented.tsx'
import './DeployableResults.css'

const CALIBRATION_NAME: Record<Calibration, string> = {
  other_agents: 'Other agents (main)',
  test_agent_10: '+ 10 runs of the test agent',
  test_agent_25: '+ 25 runs of the test agent',
}

/** Left end of the recall axis in the agent strip. The lowest exported recall of (b) and (d) is 0.64. */
const STRIP_MIN = 0.6

/** Results with thresholds from calibration runs, as in real use. */
export function DeployableResults({ data }: { data: Deployable }) {
  const [target, setTarget] = useState<Target>(data.targets[0])
  const [calibration, setCalibration] = useState<Calibration>('other_agents')

  // A combination without results is not offered.
  const calibrations = data.calibrations.filter((c) => deployableView(data, target, c) !== null)
  const selected = calibrations.includes(calibration) ? calibration : calibrations[0]
  const view = deployableView(data, target, selected)

  return (
    <section className="deployable">
      <SectionTitle title={`Deployable, target recall ${target.toFixed(2)}`}>
        In real use the thresholds come from calibration runs, not from the runs being monitored.
      </SectionTitle>
      <div className="deployable-controls">
        <Segmented
          label="Target recall"
          options={data.targets.map((value) => ({ value, label: value.toFixed(2) }))}
          value={target}
          onChange={setTarget}
        />
        <Segmented
          label="Calibration runs"
          options={calibrations.map((value) => ({ value, label: CALIBRATION_NAME[value] }))}
          value={selected}
          onChange={setCalibration}
        />
      </div>
      {view && (
        // Focusable, so the keyboard can scroll the table on small screens.
        <div className="deployable-scroll" role="region" aria-label="Deployable results" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Rule</th>
                <th scope="col">Tokens saved [95% CI]</th>
                <th scope="col">Recall</th>
                <th scope="col">Lowest agent recall</th>
              </tr>
            </thead>
            <tbody>
              <RuleRow name="Threshold (b)" row={view.b} />
              <RuleRow name="Value rule (d)" row={view.d} />
              <tr className="deployable-gap">
                <th scope="row">(d) − (b)</th>
                <td>
                  <b>{formatPp(view.gap.value_pp)}</b> {formatInterval(view.gap.ci)}
                </td>
                <td colSpan={2}>Not at the same recall: part of the gap can come from stopping more good runs.</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="deployable-note">
        Recall can miss the target, most on costly agents.
        {sameAtAllTargets(data, selected) && ' This calibration gives the same result at both targets.'}
      </p>
      <AgentStrip data={data} target={target} />
    </section>
  )
}

function RuleRow({ name, row }: { name: string; row: DeployableRow }) {
  return (
    <tr className={`deployable-${row.rule}`}>
      <th scope="row">{name}</th>
      <td>
        <b>{formatPct(row.savings_pct)}</b> {formatInterval(row.savings_ci)}
      </td>
      <td>{formatRecall(row.recall)}</td>
      <td>
        {formatRecall(row.lowest_agent.recall)} · {row.lowest_agent.agent_id}
      </td>
    </tr>
  )
}

/** Recall of both rules for each agent, against the target. */
function AgentStrip({ data, target }: { data: Deployable; target: Target }) {
  const toX = (recall: number) => `${(100 * (recall - STRIP_MIN)) / (1 - STRIP_MIN)}%`
  return (
    <div className="agent-strip">
      <h3>Recall per agent, target {target.toFixed(2)}</h3>
      <ul className="agent-strip-legend">
        <li>
          <span className="rule-b" aria-hidden="true" /> Threshold (b)
        </li>
        <li>
          <span className="rule-d" aria-hidden="true" /> Value rule (d)
        </li>
        <li>
          <i aria-hidden="true" /> target
        </li>
        <li>Calibrated on other agents (main)</li>
      </ul>
      <ul className="agent-strip-rows">
        {agentRecalls(data, target).map(({ agent_id, b, d }) => (
          <li key={agent_id}>
            <span>{agent_id}</span>
            <div aria-hidden="true">
              <i style={{ left: toX(target) }} />
              <span className="rule-b" style={{ left: toX(b.recall) }} />
              <span className="rule-d" style={{ left: toX(d.recall) }} />
            </div>
            <span className="agent-strip-values">
              (b) {b.recall.toFixed(2)} · (d) {d.recall.toFixed(2)}
            </span>
          </li>
        ))}
      </ul>
      <p className="agent-strip-axis" aria-hidden="true">
        <span>{STRIP_MIN.toFixed(2)}</span>
        <span>recall</span>
        <span>1.00</span>
      </p>
    </div>
  )
}
