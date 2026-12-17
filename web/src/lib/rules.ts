import type { RunInfo, RunStep } from './types.ts'

export type StopRule = 'd' | 'b'
export type WatchState = 'continue' | 'watch' | 'stop'

/** The "near threshold" band is tau to 1.5 tau. It is a UI heuristic, not part of the method. */
export const WATCH_FACTOR = 1.5

/** Success chance per million tokens still to come. */
export function valueRatio(pPrime: number, cHatMtok: number): number {
  return pPrime / cHatMtok
}

/** Whether a rule's condition holds at one step, without looking at earlier steps. */
export function ruleFires(
  rule: StopRule,
  step: Pick<RunStep, 'p_prime' | 'c_hat_mtok'>,
  run: Pick<RunInfo, 'tau_d_per_mtok' | 'tau_b'>,
): boolean {
  return rule === 'd' ? valueRatio(step.p_prime, step.c_hat_mtok) < run.tau_d_per_mtok : step.p_prime < run.tau_b
}

/** First step where a rule stops the run, or null. Rules decide from k_min to the step before the last one. */
export function stopStep(
  rule: StopRule,
  steps: Pick<RunStep, 'k' | 'p_prime' | 'c_hat_mtok'>[],
  run: Pick<RunInfo, 'T' | 'k_min' | 'tau_d_per_mtok' | 'tau_b'>,
): number | null {
  return steps.find((step) => step.k >= run.k_min && step.k < run.T && ruleFires(rule, step, run))?.k ?? null
}

/** State of the value rule at one step. */
export function watchState(ratioPerMtok: number, tauPerMtok: number): WatchState {
  if (ratioPerMtok < tauPerMtok) return 'stop'
  return ratioPerMtok < WATCH_FACTOR * tauPerMtok ? 'watch' : 'continue'
}
