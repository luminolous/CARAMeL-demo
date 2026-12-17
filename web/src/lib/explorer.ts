import type { AgentResult, Calibration, CurveKey, Curves, Deployable, DeployableGap, DeployableRow, Target } from './types.ts'

export type ExplorerRule = Extract<CurveKey, 'd' | 'b' | 'cost_only' | 'budget_token' | 'ocost'>

/** Rules of the chart, in legend order. */
export const EXPLORER_RULES: { key: ExplorerRule; name: string }[] = [
  { key: 'd', name: 'Value rule (d)' },
  { key: 'b', name: 'Threshold (b)' },
  { key: 'cost_only', name: 'Cost-only' },
  { key: 'budget_token', name: 'Token budget' },
  { key: 'ocost', name: 'Oracle (true cost)' },
]

/** Index of a recall in the exported grid. The slider moves over this index, so every value shown is an exported one. */
export function recallIndex(curves: Curves, recall: number): number {
  return curves.recall_grid.findIndex((r) => Math.abs(r - recall) < 1e-6)
}

/** Savings of (d) minus savings of (b) at one point of the grid, in percentage points. */
export function gapAt({ curves }: Curves, index: number): number {
  return curves.d[index] - curves.b[index]
}

export type DeployableView = { b: DeployableRow; d: DeployableRow; gap: DeployableGap }

/** Table content for one target and calibration, or null when the export has no such result. */
export function deployableView(data: Deployable, target: Target, calibration: Calibration): DeployableView | null {
  const row = (rule: 'b' | 'd') =>
    data.rows.find((r) => r.target === target && r.calibration === calibration && r.rule === rule)
  const b = row('b')
  const d = row('d')
  const gap = data.gaps.find(
    (g) => g.target === target && g.calibration === calibration && g.pair[0] === 'd' && g.pair[1] === 'b',
  )
  return b && d && gap ? { b, d, gap } : null
}

/** Whether a calibration gives the same result at every target. With few runs the targets can share one threshold. */
export function sameAtAllTargets(data: Deployable, calibration: Calibration): boolean {
  const views = data.targets.map((target) => deployableView(data, target, calibration))
  return views.every(
    (v) => v !== null && v.b.savings_pct === views[0]?.b.savings_pct && v.d.savings_pct === views[0]?.d.savings_pct,
  )
}

export type AgentRecall = { agent_id: string; b: AgentResult; d: AgentResult }

/** Recall of (b) and (d) for each agent, lowest (d) recall first. Only exported for the main calibration. */
export function agentRecalls(data: Deployable, target: Target): AgentRecall[] {
  const of = (rule: 'b' | 'd') => data.per_agent.filter((r) => r.target === target && r.rule === rule)
  const b = of('b')
  return of('d')
    .flatMap((d) => {
      const match = b.find((r) => r.agent_id === d.agent_id)
      return match ? [{ agent_id: d.agent_id, b: match, d }] : []
    })
    .sort((x, y) => x.d.recall - y.d.recall)
}
