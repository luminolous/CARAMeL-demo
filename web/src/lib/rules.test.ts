// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { stopStep, valueRatio, watchState } from './rules.ts'
import type { RunData, RunIndex } from './types.ts'

function readData<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')) as T
}

const index = readData<RunIndex>('runs/index.json')

describe.each(index.runs)('exported run $id', ({ file }) => {
  const { run, steps } = readData<RunData>(file)

  test('rules reproduce the exported stop steps', () => {
    expect(stopStep('d', steps, run)).toBe(run.stop_step_d)
    expect(stopStep('b', steps, run)).toBe(run.stop_step_b)
  })

  test('ratio matches the exported ratio', () => {
    for (const step of steps) {
      const ratio = valueRatio(step.p_prime, step.c_hat_mtok)
      expect(Math.abs(ratio / step.ratio_per_mtok - 1)).toBeLessThan(1e-4)
    }
  })
})

test('rules do not decide before k_min or at the last step', () => {
  const run = { T: 4, k_min: 3, tau_d_per_mtok: 1, tau_b: 0.5 }
  const low = { p_prime: 0.1, c_hat_mtok: 1 }
  const high = { p_prime: 0.9, c_hat_mtok: 0.1 }
  expect(stopStep('d', [{ k: 1, ...low }, { k: 2, ...low }, { k: 3, ...high }, { k: 4, ...low }], run)).toBeNull()
  expect(stopStep('b', [{ k: 1, ...low }, { k: 2, ...low }, { k: 3, ...low }, { k: 4, ...low }], run)).toBe(3)
})

test('watch state', () => {
  expect(watchState(0.9, 1)).toBe('stop')
  expect(watchState(1, 1)).toBe('watch')
  expect(watchState(1.49, 1)).toBe('watch')
  expect(watchState(1.5, 1)).toBe('continue')
})
