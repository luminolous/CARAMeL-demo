import { useState, type MouseEvent, type ReactNode } from 'react'
import { hasStopped } from '../lib/replay.ts'
import { costScale, RATIO_SCALE, stepToX, SUCCESS_SCALE, xToStep, type Scale } from '../lib/replayScales.ts'
import { WATCH_FACTOR } from '../lib/rules.ts'
import type { RunData, RunStep } from '../lib/types.ts'
import { FIRST_STEP } from '../lib/useReplayPlayer.ts'
import './ReplayCharts.css'

type Series = {
  /** Class suffix that sets the colour. */
  name: 'success' | 'cost' | 'ratio' | 'actual'
  value: (step: RunStep) => number
  /** Last step with a meaningful value. */
  lastStep: number
  /** Context lines are drawn at full length and have no marker. */
  context?: boolean
}

type StopMarker = { k: number; rule: 'd' | 'b' }

type StepChartProps = {
  title: ReactNode
  hint: string
  label: string
  readout: (step: RunStep) => string
  data: RunData
  k: number
  scale: Scale
  series: Series[]
  threshold?: { value: number; label: string }
  band?: { from: number; to: number }
  marker: StopMarker | null
  hover: number | null
  onHover: (k: number | null) => void
  onSeek: (k: number) => void
}

/** One chart of the replay. The SVG stretches to the box, so all text and dots are HTML on top of it. */
function StepChart(props: StepChartProps) {
  const { title, hint, label, readout, data, k, scale, series, threshold, band, marker, hover, onHover, onSeek } = props
  const { T } = data.run
  const steps = data.steps.filter((s) => s.k >= FIRST_STEP)
  const shownStep = data.steps[(hover ?? k) - 1]

  const points = (line: Series, upTo: number) =>
    steps
      .filter((s) => s.k <= Math.min(upTo, line.lastStep))
      .map((s) => `${stepToX(s.k, T)},${scale.toY(line.value(s))}`)
      .join(' ')

  const stepAt = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return xToStep(((event.clientX - box.left) / box.width) * 100, T)
  }

  return (
    <div className="step-chart">
      <div className="step-chart-head">
        <h3>
          {title} <span>· {hint}</span>
        </h3>
        <p className={hover === null ? undefined : 'step-chart-hovered'}>
          step {shownStep.k}: <b>{readout(shownStep)}</b>
        </p>
      </div>
      <div className="step-chart-body">
        <div className="step-chart-axis" aria-hidden="true">
          {scale.ticks.map((tick) => (
            <span key={tick.value} style={{ top: `${scale.toY(tick.value)}%` }}>
              {tick.label}
            </span>
          ))}
        </div>
        <div
          className={`step-chart-plot step-chart-${series[0].name}`}
          role="img"
          aria-label={`${label}. Step ${k}: ${readout(data.steps[k - 1])}.`}
          onPointerMove={(event) => onHover(stepAt(event))}
          onPointerLeave={() => onHover(null)}
          onClick={(event) => onSeek(stepAt(event))}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {band && (
              <rect
                className="step-chart-band"
                x="0"
                width="100"
                y={scale.toY(band.to)}
                height={scale.toY(band.from) - scale.toY(band.to)}
              />
            )}
            {scale.ticks.map((tick) => (
              <line key={tick.value} className="step-chart-grid" x1="0" x2="100" y1={scale.toY(tick.value)} y2={scale.toY(tick.value)} />
            ))}
            {threshold && (
              <line className="step-chart-threshold" x1="0" x2="100" y1={scale.toY(threshold.value)} y2={scale.toY(threshold.value)} />
            )}
            {series.map((line) =>
              line.context ? (
                <polyline key={line.name} className="step-line step-line-actual" points={points(line, T)} />
              ) : (
                <g key={line.name}>
                  <polyline className={`step-line step-line-rest step-line-${line.name}`} points={points(line, T)} />
                  <polyline className={`step-line step-line-${line.name}`} points={points(line, k)} />
                </g>
              ),
            )}
            {hover !== null && <line className="step-chart-hover" x1={stepToX(hover, T)} x2={stepToX(hover, T)} y1="0" y2="100" />}
            <line className="step-chart-cursor" x1={stepToX(k, T)} x2={stepToX(k, T)} y1="0" y2="100" />
            {marker && (
              <line
                className={`step-chart-stop step-chart-stop-${marker.rule}`}
                x1={stepToX(marker.k, T)}
                x2={stepToX(marker.k, T)}
                y1="0"
                y2="100"
              />
            )}
          </svg>
          {series
            .filter((line) => !line.context && k <= line.lastStep)
            .map((line) => (
              <span
                key={line.name}
                className="step-chart-dot"
                style={{ left: `${stepToX(k, T)}%`, top: `${scale.toY(line.value(data.steps[k - 1]))}%` }}
              />
            ))}
          {threshold && (
            <span className="step-chart-threshold-label" style={{ top: `${scale.toY(threshold.value)}%` }}>
              {threshold.label}
            </span>
          )}
          {marker && (
            <span
              className={`step-chart-stop-label step-chart-stop-label-${marker.rule}`}
              data-side={stepToX(marker.k, T) > 60 ? 'left' : 'right'}
              style={{ left: `${stepToX(marker.k, T)}%` }}
            >
              ({marker.rule}) stops at {marker.k}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

type ReplayChartsProps = { data: RunData; k: number; onSeek: (k: number) => void }

export function ReplayCharts({ data, k, onSeek }: ReplayChartsProps) {
  const [hover, setHover] = useState<number | null>(null)
  const { run } = data
  const shared = { data, k, hover, onHover: setHover, onSeek }
  const stopMarker = (rule: 'd' | 'b'): StopMarker | null => {
    const stop = rule === 'd' ? run.stop_step_d : run.stop_step_b
    return stop !== null && hasStopped(rule, k, run) ? { k: stop, rule } : null
  }

  return (
    <div className="replay-charts">
      <StepChart
        {...shared}
        title={<b className="chart-title-success">Success head p&apos;</b>}
        hint="threshold rule (b) stops below the dashed line"
        label="Chance of success p' over the steps"
        readout={(s) => s.p_prime.toFixed(2)}
        scale={SUCCESS_SCALE}
        series={[{ name: 'success', value: (s) => s.p_prime, lastStep: run.T }]}
        threshold={{ value: run.tau_b, label: `(b) ${run.tau_b.toFixed(2)}` }}
        marker={stopMarker('b')}
      />
      <StepChart
        {...shared}
        title={<b className="chart-title-cost">Remaining-cost head ĉ (Mtok)</b>}
        hint="dashed grey = actual remaining tokens"
        label="Predicted and actual remaining tokens over the steps, in Mtok"
        readout={(s) => `ĉ ${s.c_hat_mtok.toFixed(2)}, actual ${s.remaining_true_mtok.toFixed(2)}`}
        scale={costScale(data)}
        series={[
          { name: 'cost', value: (s) => s.c_hat_mtok, lastStep: run.T },
          { name: 'actual', value: (s) => s.remaining_true_mtok, lastStep: run.T, context: true },
        ]}
        marker={null}
      />
      <StepChart
        {...shared}
        title={<b className="chart-title-ratio">Value p&apos; / ĉ (per Mtok, log scale)</b>}
        hint="value rule (d) stops below τ, watch zone below 1.5 τ"
        label="Value p' divided by ĉ over the steps, on a log scale"
        // At the last step the run is over, so there is nothing left to predict.
        readout={(s) => (s.k < run.T ? s.ratio_per_mtok.toFixed(3) : 'run ended')}
        scale={RATIO_SCALE}
        series={[{ name: 'ratio', value: (s) => s.ratio_per_mtok, lastStep: run.T - 1 }]}
        threshold={{ value: run.tau_d_per_mtok, label: `τ ${run.tau_d_per_mtok.toFixed(3)}` }}
        band={{ from: run.tau_d_per_mtok, to: WATCH_FACTOR * run.tau_d_per_mtok }}
        marker={stopMarker('d')}
      />
      <div className="step-chart-x" aria-hidden="true">
        <span>step {FIRST_STEP}</span>
        <span>step {run.T}</span>
      </div>
      <p className="replay-charts-note">
        Pale line = the rest of the recorded run. Vertical marks: blue = (b) stops, orange = (d) stops. Click a chart to
        jump to a step.
      </p>
    </div>
  )
}
