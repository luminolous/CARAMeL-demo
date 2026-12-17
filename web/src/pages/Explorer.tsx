import { useState } from 'react'
import { Card } from '../components/Card.tsx'
import { DeployableResults } from '../components/DeployableResults.tsx'
import { SavingsRecallChart } from '../components/SavingsRecallChart.tsx'
import { SectionTitle } from '../components/SectionTitle.tsx'
import { useCurves, useDeployable } from '../lib/data.ts'
import { EXPLORER_RULES, gapAt, recallIndex, type ExplorerRule } from '../lib/explorer.ts'
import { formatPct, formatPp, formatRecall } from '../lib/format.ts'
import type { Curves } from '../lib/types.ts'
import './Explorer.css'

/** The recall target of the headline result. */
const START_RECALL = 0.9

export function Explorer() {
  const curves = useCurves()
  const deployable = useDeployable()
  const failed = curves.status === 'error' || deployable.status === 'error'
  const loading = curves.status === 'loading' || deployable.status === 'loading'

  return (
    <div className="page container">
      <SectionTitle level={1} title="Trade-off Explorer">
        Every stop rule trades tokens saved against successful runs lost. Pick a recall target and compare the rules at
        the same recall. Unseen agents and tasks (P2).
      </SectionTitle>
      {failed && (
        <p className="explorer-message" role="alert">
          Some results could not be loaded. Reload the page to try again.
        </p>
      )}
      {curves.status === 'ready' && <MatchedRecall curves={curves.data} />}
      {deployable.status === 'ready' && <DeployableResults data={deployable.data} />}
      {/* Below the results, so a part that is already on screen does not move when the rest arrives. */}
      {loading && !failed && <p className="explorer-message">Loading the results …</p>}
    </div>
  )
}

/** Savings of each rule when its threshold is set to reach exactly the chosen recall. */
function MatchedRecall({ curves }: { curves: Curves }) {
  const [index, setIndex] = useState(() => Math.max(recallIndex(curves, START_RECALL), 0))
  const [hidden, setHidden] = useState<ExplorerRule[]>([])
  const rules = EXPLORER_RULES.filter((rule) => !hidden.includes(rule.key))
  const recall = formatRecall(curves.recall_grid[index])

  const toggle = (key: ExplorerRule) =>
    setHidden(hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key])

  return (
    <div className="explorer-main">
      <Card className="explorer-chart">
        <div className="explorer-chips" role="group" aria-label="Rules in the chart">
          {EXPLORER_RULES.map(({ key, name }) => (
            <button
              key={key}
              type="button"
              className={`rule-${key}`}
              aria-pressed={!hidden.includes(key)}
              onClick={() => toggle(key)}
            >
              <span aria-hidden="true" />
              {name}
            </button>
          ))}
        </div>
        <SavingsRecallChart curves={curves} shown={rules.map((rule) => rule.key)} index={index} onSelect={setIndex} />
        <div className="explorer-slider">
          <label htmlFor="explorer-recall">Recall target ρ* = {recall}</label>
          <input
            id="explorer-recall"
            type="range"
            min={0}
            max={curves.recall_grid.length - 1}
            value={index}
            aria-valuetext={recall}
            onChange={(event) => setIndex(Number(event.target.value))}
          />
        </div>
        <p className="explorer-caption">
          Matched recall: each rule&apos;s threshold is set so its recall equals ρ*. Unseen agents and tasks. Values are
          read from the measured curve and can differ by about 0.1 from the results table of the study. The oracle uses
          the true remaining cost, which no real monitor can know.
        </p>
      </Card>

      <div className="explorer-side">
        <section className="explorer-readout" aria-labelledby="explorer-readout-title">
          <h2 id="explorer-readout-title">TOKENS SAVED AT RECALL {recall}</h2>
          <dl>
            {rules.map(({ key, name }) => (
              <div key={key}>
                <dt className={`rule-${key}`}>
                  <span aria-hidden="true" />
                  {name}
                </dt>
                <dd>{formatPct(curves.curves[key][index])}</dd>
              </div>
            ))}
          </dl>
          <p className="explorer-gap">
            VALUE RULE (d) − THRESHOLD (b) <b>{formatPp(gapAt(curves, index))}</b> at the same recall
          </p>
        </section>
        <p className="explorer-why">
          <b>Why &quot;same recall&quot;?</b> A rule can look better just by stopping more good runs. Holding recall fixed
          compares the decisions, not the risk each rule takes.
        </p>
      </div>
    </div>
  )
}
