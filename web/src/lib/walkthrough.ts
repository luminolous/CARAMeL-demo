import { formatMtok, formatTokens } from './format.ts'
import { valueRatio } from './rules.ts'
import type { RunData } from './types.ts'

/** Display values of one exported step, used as the worked example on the How it works page. */
export type WalkthroughExample = {
  agent: string
  k: number
  T: number
  command: string
  returnCode: string
  tokensIn: string
  tokensOut: string
  features: { group: 'beh_' | 'cost_'; label: string; value: string }[]
  used: string
  multiple: string
  cHat: string
  costFormula: string
  actualRemaining: string
  pPrime: string
  tau: string
  tauB: string
  ruleFormula: string
  outcome: string
  foldId: string
  testAgent: string
  taskGroup: string
  targetRecall: string
}

const BEHAVIOUR_FEATURES = ['beh_n_edit', 'beh_n_test', 'beh_n_error', 'beh_streak_no_write']

/** Values at the step where the value rule stops the run. */
export function buildExample({ run, steps, feature_labels }: RunData): WalkthroughExample {
  const step = steps.find((s) => s.k === run.stop_step_d)
  if (!step) throw new Error(`The value rule does not stop ${run.run_id}`)

  const ratio = valueRatio(step.p_prime, step.c_hat_mtok)
  const stops = ratio < run.tau_d_per_mtok
  // Enough digits for the products on screen to hold for the rounded numbers.
  const used = step.used_mtok.toFixed(4)
  const multiple = (step.c_hat_mtok / step.used_mtok).toFixed(2)
  const cHat = step.c_hat_mtok.toFixed(2)
  const pPrime = step.p_prime.toFixed(2)
  const tau = run.tau_d_per_mtok.toFixed(3)
  const [, testAgent, taskGroup] = run.fold_id.split(':')

  return {
    agent: run.agent_id,
    k: step.k,
    T: run.T,
    command: step.action,
    returnCode: step.rc === null ? 'none' : String(step.rc),
    tokensIn: formatTokens(step.tokens_in),
    tokensOut: formatTokens(step.tokens_out),
    features: [
      ...BEHAVIOUR_FEATURES.map((name) => ({
        group: 'beh_' as const,
        label: feature_labels[name],
        value: String(step.features[name] ?? 'none'),
      })),
      { group: 'cost_', label: 'tokens used so far', value: formatMtok(step.used_mtok) },
      { group: 'cost_', label: 'input tokens of this step', value: formatTokens(step.tokens_in) },
    ],
    used: `${used} Mtok`,
    multiple: `× ${multiple}`,
    cHat: `${cHat} Mtok`,
    costFormula: `${used} × ${multiple} = ${cHat} Mtok`,
    actualRemaining: formatMtok(step.remaining_true_mtok),
    pPrime,
    tau: `${tau} per Mtok`,
    tauB: run.tau_b.toFixed(2),
    ruleFormula: `${pPrime} / ${cHat} = ${ratio.toFixed(3)} ${stops ? '<' : '≥'} τ ${tau} → ${stops ? 'STOP' : 'CONTINUE'}`,
    outcome: run.label === 1 ? 'resolved' : 'not resolved',
    foldId: run.fold_id,
    testAgent,
    taskGroup,
    targetRecall: run.rho.toFixed(2),
  }
}
