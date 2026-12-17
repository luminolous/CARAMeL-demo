import type { Interval } from './types.ts'

function fixed(value: number, digits: number): string {
  const text = value.toFixed(digits)
  // No "-0.0", and a real minus sign.
  return Number(text) === 0 ? text.replace('-', '') : text.replace('-', '−')
}

/** Difference in percentage points: 4.6 becomes "+4.6 pp". */
export function formatPp(value: number, digits = 1): string {
  const text = fixed(value, digits)
  return `${Number(value.toFixed(digits)) > 0 ? '+' : ''}${text} pp`
}

/** Percentage that is already in percent: 27.9335 becomes "27.9%". */
export function formatPct(value: number, digits = 1): string {
  return `${fixed(value, digits)}%`
}

/** Fraction shown as a percentage: 0.34 becomes "34%". */
export function formatFraction(value: number, digits = 0): string {
  return formatPct(100 * value, digits)
}

export function formatRecall(value: number): string {
  return value.toFixed(3)
}

export function formatMtok(value: number, digits = 2): string {
  return `${value.toFixed(digits)} Mtok`
}

/** Confidence interval: "[2.5, 6.7]". */
export function formatInterval([low, high]: Interval, digits = 1): string {
  return `[${fixed(low, digits)}, ${fixed(high, digits)}]`
}

/** Whole number with separators: 6000 becomes "6,000". */
export function formatCount(value: number): string {
  return value.toLocaleString('en-US')
}

/** Token count: 16840 becomes "16.8K", and counts below 1,000 stay whole. */
export function formatTokens(tokens: number): string {
  return tokens < 1000 ? String(tokens) : `${(tokens / 1000).toFixed(1)}K`
}
