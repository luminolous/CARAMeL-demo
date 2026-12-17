// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import type { RunData, RunIndex } from './types.ts'
import { buildExample } from './walkthrough.ts'

function readData<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')) as T
}

const entry = readData<RunIndex>('runs/index.json').runs.find((r) => r.case === 'only_value_rule_stops')!
const data = readData<RunData>(entry.file)
const example = buildExample(data)

test('the example is the stop step of the exported run', () => {
  const step = data.steps[data.run.stop_step_d! - 1]
  expect(example.k).toBe(data.run.stop_step_d)
  expect(example.command).toBe(step.action)
  expect(example.returnCode).toBe(String(step.rc))
  expect(example.cHat).toBe(`${step.c_hat_mtok.toFixed(2)} Mtok`)
  expect(example.ruleFormula).toBe('0.64 / 2.96 = 0.216 < τ 0.259 → STOP')
})

test('the formulas hold for the rounded numbers on screen', () => {
  const [used, multiple, cHat] = example.costFormula.match(/[\d.]+/g)!.map(Number)
  expect((used * multiple).toFixed(2)).toBe(cHat.toFixed(2))
  const [p, c, ratio] = example.ruleFormula.match(/[\d.]+/g)!.map(Number)
  expect((p / c).toFixed(3)).toBe(ratio.toFixed(3))
})

test('a run that the value rule does not stop has no example', () => {
  expect(() => buildExample({ ...data, run: { ...data.run, stop_step_d: null } })).toThrow()
})
