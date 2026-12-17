import { expect, test } from 'vitest'
import { formatCount, formatFraction, formatInterval, formatMtok, formatPct, formatPp, formatRecall, formatTokens } from './format.ts'

test('percentage points', () => {
  expect(formatPp(4.6)).toBe('+4.6 pp')
  expect(formatPp(-0.0834)).toBe('−0.1 pp')
  expect(formatPp(-0.01)).toBe('0.0 pp')
})

test('percentages, recall and tokens', () => {
  expect(formatPct(27.9335)).toBe('27.9%')
  expect(formatFraction(0.34)).toBe('34%')
  expect(formatRecall(0.880524)).toBe('0.881')
  expect(formatMtok(2.96283)).toBe('2.96 Mtok')
  expect(formatTokens(16840)).toBe('16.8K')
  expect(formatTokens(32)).toBe('32')
  expect(formatCount(305972)).toBe('305,972')
})

test('confidence interval', () => {
  expect(formatInterval([2.5, 6.7])).toBe('[2.5, 6.7]')
  expect(formatInterval([-0.241, 3.19])).toBe('[−0.2, 3.2]')
})
