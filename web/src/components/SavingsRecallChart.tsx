import type { PointerEvent } from 'react'
import { EXPLORER_RULES, type ExplorerRule } from '../lib/explorer.ts'
import { formatPct, formatRecall } from '../lib/format.ts'
import type { Curves } from '../lib/types.ts'
import './SavingsRecallChart.css'

/** Top of the savings axis. The highest exported value is 61.9. */
const Y_MAX = 65
const Y_TICKS = [0, 20, 40, 60]
const X_TICKS = [0.8, 0.85, 0.9, 0.95, 1]

const toY = (savings: number) => 100 - (100 * savings) / Y_MAX

type SavingsRecallChartProps = {
  curves: Curves
  shown: ExplorerRule[]
  /** Selected point of the recall grid. */
  index: number
  onSelect: (index: number) => void
}

/** Tokens saved against recall. The SVG stretches to the box, so all text and dots are HTML on top of it. */
export function SavingsRecallChart({ curves, shown, index, onSelect }: SavingsRecallChartProps) {
  const grid = curves.recall_grid
  const [first, last] = [grid[0], grid[grid.length - 1]]
  const toX = (recall: number) => (100 * (recall - first)) / (last - first)
  const rules = EXPLORER_RULES.filter((rule) => shown.includes(rule.key))
  // The value rule comes last, so it is drawn on top.
  const drawn = [...rules].reverse()
  const values = rules.map((rule) => `${rule.name} ${formatPct(curves.curves[rule.key][index])}`).join(', ')

  const select = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const part = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1)
    onSelect(Math.round(part * (grid.length - 1)))
  }

  return (
    <div className="savings-chart">
      <p className="savings-chart-y-title">Tokens saved (%)</p>
      <div className="savings-chart-y" aria-hidden="true">
        {Y_TICKS.map((tick) => (
          <span key={tick} style={{ top: `${toY(tick)}%` }}>
            {tick}
          </span>
        ))}
      </div>
      <div
        className="savings-chart-plot"
        role="img"
        aria-label={`Tokens saved against recall for each stop rule. At recall ${formatRecall(grid[index])}: ${values || 'no rule shown'}.`}
        onPointerDown={select}
        onPointerMove={(event) => event.buttons === 1 && select(event)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {Y_TICKS.map((tick) => (
            <line key={tick} className="savings-chart-grid" x1="0" x2="100" y1={toY(tick)} y2={toY(tick)} />
          ))}
          {X_TICKS.map((tick) => (
            <line key={tick} className="savings-chart-grid" x1={toX(tick)} x2={toX(tick)} y1="0" y2="100" />
          ))}
          <line className="savings-chart-cursor" x1={toX(grid[index])} x2={toX(grid[index])} y1="0" y2="100" />
          {drawn.map(({ key }) => (
            <polyline
              key={key}
              className={`savings-line savings-line-${key} rule-${key}`}
              points={curves.curves[key].map((savings, i) => `${toX(grid[i])},${toY(savings)}`).join(' ')}
            />
          ))}
        </svg>
        {drawn.map(({ key }) => (
          <span
            key={key}
            className={`savings-dot rule-${key}`}
            style={{ left: `${toX(grid[index])}%`, top: `${toY(curves.curves[key][index])}%` }}
          />
        ))}
      </div>
      <div className="savings-chart-x" aria-hidden="true">
        {X_TICKS.map((tick) => (
          <span key={tick} style={{ left: `${toX(tick)}%` }}>
            {tick.toFixed(2)}
          </span>
        ))}
      </div>
      <p className="savings-chart-x-title">Success recall (share of successful runs kept)</p>
    </div>
  )
}
