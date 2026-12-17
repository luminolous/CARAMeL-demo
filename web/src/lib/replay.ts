import { formatFraction, formatMtok, formatTokens } from './format.ts'
import { valueRatio, watchState, type StopRule } from './rules.ts'
import type { MonitoredRun, MonitoredStep, RunData } from './types.ts'

/** State of the monitor at one step of the replay, for the value rule. */
export type MonitorState = 'not_started' | 'continue' | 'watch' | 'stop' | 'stopped' | 'ended'

/** The run ends at step T by itself, so the rules do not decide there. */
export function monitorState(step: MonitoredStep, run: MonitoredRun['run']): MonitorState {
  if (step.k < run.k_min) return 'not_started'
  if (run.stop_step_d !== null && step.k >= run.stop_step_d) return step.k === run.stop_step_d ? 'stop' : 'stopped'
  if (step.k >= run.T) return 'ended'
  return watchState(step.ratio_per_mtok, run.tau_d_per_mtok) === 'watch' ? 'watch' : 'continue'
}

/** Whether a rule has stopped the run at or before step k. */
export function hasStopped(rule: StopRule, k: number, run: MonitoredRun['run']): boolean {
  const stop = rule === 'd' ? run.stop_step_d : run.stop_step_b
  return stop !== null && k >= stop
}

/** The value rule with the numbers of one step: "0.639 / 2.963 ≈ 0.216 < τ 0.259". */
export function valueRuleText(step: MonitoredStep, run: MonitoredRun['run']): string {
  const ratio = valueRatio(step.p_prime, step.c_hat_mtok)
  const sign = ratio < run.tau_d_per_mtok ? '<' : '≥'
  return `${step.p_prime.toFixed(3)} / ${step.c_hat_mtok.toFixed(3)} ≈ ${ratio.toFixed(3)} ${sign} τ ${run.tau_d_per_mtok.toFixed(3)}`
}

/** First step where the run has used more tokens than the token budget, or null. */
export function budgetStep({ run, steps }: MonitoredRun): number | null {
  return steps.find((s) => s.k >= run.k_min && s.k < run.T && s.used_mtok > run.budget_token_mtok)?.k ?? null
}

export type LogEvent = { kind: 'warning' | 'limit' | 'monitor'; text: string }

/** The scaffold returns this line instead of the full output. */
const OUTPUT_TOO_LONG = 'The output of your last command was too long.'

/** Events of one step, the most important one first. */
export function stepEvents(step: MonitoredStep, data: MonitoredRun): LogEvent[] {
  const { run } = data
  const events: LogEvent[] = []
  if (step.k === run.stop_step_d) events.push({ kind: 'monitor', text: "Value rule (d) stops here: p'/ĉ is below τ" })
  if (step.k === run.stop_step_b) events.push({ kind: 'monitor', text: "Threshold (b) stops here: p' is below its threshold" })
  if (step.k === budgetStep(data)) {
    events.push({ kind: 'limit', text: `Token budget of ${formatMtok(run.budget_token_mtok)} passed: a token-budget rule stops here` })
  }
  if (step.format_error) events.push({ kind: 'warning', text: 'Format error before this step: message returned to the model' })
  if (step.timeout) events.push({ kind: 'warning', text: 'Command timed out' })
  if (step.obs.includes(OUTPUT_TOO_LONG)) events.push({ kind: 'warning', text: 'Output too long: the scaffold shortened it' })
  return events
}

export type ReadableFeature = { name: string; group: 'beh_' | 'cost_'; label: string; value: string }

/** Feature values at one step. The two token features are shown as tokens, the model reads their logarithm. */
export function readableFeatures(step: MonitoredStep, labels: Record<string, string>): ReadableFeature[] {
  const asTokens: Record<string, string> = {
    cost_log_c_tok: formatMtok(step.used_mtok),
    cost_log_tokens_in: formatTokens(step.tokens_in),
  }
  return Object.entries(step.features).map(([name, value]) => ({
    name,
    group: name.startsWith('beh_') ? 'beh_' : 'cost_',
    label: (labels[name] ?? name).replace(' (log)', ''),
    value: asTokens[name] ?? (value === null ? 'none' : String(value)),
  }))
}

/** What each rule's decision meant, now that the outcome is known. */
export function outcomeText({ run, steps }: RunData): string {
  const sentence = (name: string, stop: number | null) => {
    if (stop === null) return `${name} let it finish.`
    if (run.label === 1) return `${name} would have cut this good run at step ${stop}.`
    const saved = steps[stop - 1].remaining_true_mtok
    return `${name}, stopping at step ${stop}, would have saved ${formatMtok(saved)} (${formatFraction(saved / run.total_tokens_mtok)} of its tokens).`
  }
  const start = run.label === 1 ? 'The agent resolved the task.' : 'The agent did not resolve the task.'
  return `${start} ${sentence('The value rule', run.stop_step_d)} ${sentence('The threshold rule (b)', run.stop_step_b)}`
}
