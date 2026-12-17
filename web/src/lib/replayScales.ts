import { FIRST_STEP } from './useReplayPlayer.ts'
import type { MonitoredRun } from './types.ts'

/** Positions are percentages of the plot area, with y = 0 at the top. */
export type Scale = { toY: (value: number) => number; ticks: { value: number; label: string }[] }

/** Room between the lines and the edges of the plot. */
const PAD_X = 1.5
const PAD_Y = 6

/** Step 3 is at the left edge and the last step at the right edge, the same in every chart. */
export function stepToX(k: number, T: number): number {
  return PAD_X + ((k - FIRST_STEP) / Math.max(T - FIRST_STEP, 1)) * (100 - 2 * PAD_X)
}

/** Nearest step for a position in the plot area. */
export function xToStep(x: number, T: number): number {
  const k = FIRST_STEP + ((x - PAD_X) / (100 - 2 * PAD_X)) * (T - FIRST_STEP)
  return Math.round(Math.min(Math.max(k, FIRST_STEP), T))
}

/** `position` maps a value to 0 (bottom) … 1 (top). Values outside the range stay on the edge. */
function makeScale(position: (value: number) => number, ticks: Scale['ticks']): Scale {
  return { toY: (value) => 100 - PAD_Y - Math.min(Math.max(position(value), 0), 1) * (100 - 2 * PAD_Y), ticks }
}

function linear(min: number, max: number, ticks: number[], digits: number): Scale {
  return makeScale((v) => (v - min) / (max - min), ticks.map((value) => ({ value, label: value.toFixed(digits) })))
}

/** Chance of success. Fixed for all runs, so runs can be compared. */
export const SUCCESS_SCALE = linear(0.2, 0.9, [0.25, 0.5, 0.75], 2)

/** p'/ĉ per Mtok on a log axis. Fixed for all runs. */
export const RATIO_MIN = 0.1
export const RATIO_MAX = 10
export const RATIO_SCALE = makeScale(
  (v) => Math.log(v / RATIO_MIN) / Math.log(RATIO_MAX / RATIO_MIN),
  [0.1, 1, 10].map((value) => ({ value, label: String(value) })),
)

/** Predicted and actual remaining tokens share one axis from 0. */
export function costScale({ steps }: MonitoredRun): Scale {
  const shown = steps.filter((s) => s.k >= FIRST_STEP)
  const max = Math.max(...shown.flatMap((s) => [s.c_hat_mtok, s.remaining_true_mtok ?? 0]))
  const top = Math.ceil(max)
  return linear(0, top, top <= 3 ? Array.from({ length: top + 1 }, (_, i) => i) : [0, top / 2, top], top % 2 && top > 3 ? 1 : 0)
}
