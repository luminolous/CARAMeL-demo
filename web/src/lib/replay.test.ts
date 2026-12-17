// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { budgetStep, hasStopped, monitorState, outcomeText, readableFeatures, stepEvents, valueRuleText } from './replay.ts'
import type { RunData, RunIndex } from './types.ts'

function readData<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')) as T
}

const index = readData<RunIndex>('runs/index.json')
const byCase = (name: string) => readData<RunData>(index.runs.find((r) => r.case === name)!.file)
const onlyD = byCase('only_value_rule_stops')
const onlyB = byCase('only_threshold_stops')
const goodRun = byCase('good_run_cut')

describe.each(index.runs)('$id', ({ file }) => {
  const data = readData<RunData>(file)
  const { run, steps } = data

  test('the monitor state follows the exported decisions at every step', () => {
    for (const step of steps) {
      const state = monitorState(step, run)
      const expected = { 'n/a': ['not_started'], continue: ['continue', 'watch', 'ended'], stop: ['stop'], stopped: ['stopped'] }
      expect(expected[step.decision_d]).toContain(state)
      expect(hasStopped('d', step.k, run)).toBe(['stop', 'stopped'].includes(step.decision_d))
      expect(hasStopped('b', step.k, run)).toBe(['stop', 'stopped'].includes(step.decision_b))
    }
  })

  test('monitor events are only at the exported stop steps', () => {
    const at = steps.filter((s) => stepEvents(s, data).some((e) => e.kind === 'monitor')).map((s) => s.k)
    expect(at).toEqual([run.stop_step_d, run.stop_step_b].filter((k) => k !== null).sort((a, b) => a - b))
  })
})

test('the token budget step equals the recorded stop of the token-budget rule', () => {
  // stop_step of config budget_token in outcomes.parquet (P2, rho 0.90).
  expect([budgetStep(onlyD), budgetStep(onlyB), budgetStep(goodRun)]).toEqual([null, 75, null])
})

test('the rule text uses the numbers of the step', () => {
  expect(valueRuleText(onlyD.steps[18], onlyD.run)).toBe('0.639 / 2.963 ≈ 0.216 < τ 0.259')
  expect(valueRuleText(onlyD.steps[17], onlyD.run)).toContain('≥ τ')
})

test('token features are shown as tokens', () => {
  const features = readableFeatures(onlyD.steps[18], onlyD.feature_labels)
  expect(features.find((f) => f.name === 'cost_log_c_tok')).toEqual({
    name: 'cost_log_c_tok', group: 'cost_', label: 'tokens used so far', value: '0.18 Mtok',
  })
  expect(features.find((f) => f.name === 'beh_n_edit')?.value).toBe('0')
})

test('the outcome text names the saving and the cut good run', () => {
  expect(outcomeText(onlyD)).toBe(
    'The agent did not resolve the task. The value rule, stopping at step 19, would have saved 0.25 Mtok (58% of its tokens). The threshold rule (b) let it finish.',
  )
  expect(outcomeText(goodRun)).toContain('would have cut this good run at step 26')
})
