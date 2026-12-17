/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Curves } from '../lib/types.ts'
import { Explorer } from './Explorer.tsx'

const read = (path: string) => readFileSync(`public${path}`, 'utf8')
const { recall_grid, curves } = JSON.parse(read('/data/curves.json')) as Curves

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(read(url))) })),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function open() {
  render(<Explorer />)
  await screen.findByRole('slider')
  await screen.findByRole('table')
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const goTo = (recall: number) =>
  fireEvent.change(screen.getByRole('slider'), {
    target: { value: String(recall_grid.findIndex((r) => Math.abs(r - recall) < 1e-6)) },
  })
const readout = () =>
  Object.fromEntries(
    [...document.querySelectorAll('.explorer-readout dl > div')].map((row) => [
      row.querySelector('dt')!.textContent,
      row.querySelector('dd')!.textContent,
    ]),
  )
const gap = () => document.querySelector('.explorer-gap b')!.textContent
const tableRows = () =>
  [...document.querySelectorAll('tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent ?? ''))

test('the readout shows the exported curve values and the gap', async () => {
  await open()
  // The results table says 19.0 for (b) and 22.1 for cost-only. The curve gives 19.07 and 22.23.
  expect(readout()).toEqual({
    'Value rule (d)': '23.6%',
    'Threshold (b)': '19.1%',
    'Cost-only': '22.2%',
    'Token budget': '18.6%',
    'Oracle (true cost)': '44.2%',
  })
  expect(gap()).toBe('+4.6 pp')
  goTo(0.95)
  expect(screen.getByText('Recall target ρ* = 0.950')).toBeTruthy()
  expect(gap()).toBe('+3.1 pp')
})

test('the lines use every point of the exported curves', async () => {
  await open()
  const points = document.querySelector('.savings-line-d')!.getAttribute('points')!.split(' ')
  expect(points).toHaveLength(curves.d.length)
  points.forEach((point, i) => {
    const [x, y] = point.split(',').map(Number)
    expect(0.8 + (0.2 * x) / 100).toBeCloseTo(recall_grid[i])
    expect(65 * (1 - y / 100)).toBeCloseTo(curves.d[i])
  })
  expect(Math.max(...Object.values(curves).flat())).toBeLessThan(65)
})

test('a chip hides its rule in the chart and the readout', async () => {
  await open()
  click('Oracle (true cost)')
  expect(document.querySelector('.savings-line-ocost')).toBeNull()
  expect(readout()).not.toHaveProperty('Oracle (true cost)')
  click('Oracle (true cost)')
  expect(document.querySelector('.savings-line-ocost')).not.toBeNull()
})

// Values from the recalibration table in .agents/context/project.md.
test.each([
  ['0.90', 'Other agents (main)', '18.3 0.909 0.746 deepseek', '27.9 0.881 0.640 deepseek', '+9.6 pp [7.4, 11.7]'],
  ['0.90', '+ 10 runs of the test agent', '19.0 0.871 0.783 gpt-5-mini', '28.2 0.842 0.712 glm-5', '+9.1 pp [6.9, 11.1]'],
  ['0.90', '+ 25 runs of the test agent', '16.7 0.899 0.868 claude-4-5-sonnet', '24.4 0.886 0.808 glm-5', '+7.6 pp [5.6, 9.7]'],
  ['0.95', 'Other agents (main)', '10.4 0.956 0.889 deepseek', '17.7 0.940 0.791 deepseek', '+7.2 pp [5.3, 9.1]'],
  ['0.95', '+ 25 runs of the test agent', '9.8 0.951 0.916 claude-4-5-sonnet', '11.3 0.951 0.901 kimi-k2-5', '+1.5 pp [−0.2, 3.2]'],
])('deployable table at target %s, %s', async (target, calibration, b, d, gapText) => {
  await open()
  click(target)
  click(calibration)
  const [rowB, rowD, rowGap] = tableRows()
  for (const [row, expected] of [
    [rowB, b],
    [rowD, d],
  ] as const) {
    const [savings, recall, lowest, agent] = expected.split(' ')
    expect(row[1]).toContain(`${savings}% [`)
    expect(row[2]).toBe(recall)
    expect(row[3]).toContain(`${lowest} · ${agent}`)
  }
  expect(rowGap[1]).toBe(gapText)
})

test('a note says when a calibration gives the same result at both targets', async () => {
  await open()
  expect(screen.queryByText(/same result at both targets/)).toBeNull()
  click('+ 10 runs of the test agent')
  expect(screen.getByText(/same result at both targets/)).toBeTruthy()
})

test('the agent strip lists all agents inside its axis', async () => {
  await open()
  const rows = [...document.querySelectorAll('.agent-strip-rows li')]
  expect(rows).toHaveLength(12)
  expect(rows[0].textContent).toBe('deepseek-3-2-high(b) 0.75 · (d) 0.64')
  for (const dot of document.querySelectorAll<HTMLElement>('.agent-strip-rows div span')) {
    expect(parseFloat(dot.style.left)).toBeGreaterThanOrEqual(0)
    expect(parseFloat(dot.style.left)).toBeLessThanOrEqual(100)
  }
})
