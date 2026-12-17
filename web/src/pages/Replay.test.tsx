/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { RATIO_MAX, RATIO_MIN } from '../lib/replayScales.ts'
import type { RunData, RunIndex } from '../lib/types.ts'
import { STEP_MS } from '../lib/useReplayPlayer.ts'
import { Replay } from './Replay.tsx'

const read = (path: string) => readFileSync(`public${path}`, 'utf8')
const index = JSON.parse(read('/data/runs/index.json')) as RunIndex
const loadRun = (file: string) => JSON.parse(read(`/data/${file}`)) as RunData

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(read(url))) })),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function openRun(agent: string) {
  render(<Replay />)
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(agent) }))
  await screen.findByText(/MONITOR INSPECTOR/)
}

const slider = () => screen.getByRole('slider') as HTMLInputElement
const goTo = (k: number) => fireEvent.change(slider(), { target: { value: String(k) } })
const text = (selector: string) => document.querySelector(selector)?.textContent ?? null

test.each(index.runs)('$id: banner, marker, chip and log event appear exactly at the stop steps', async (entry) => {
  const { run } = loadRun(entry.file)
  await openRun(entry.agent_id)
  for (let k = 3; k <= run.T; k++) {
    goTo(k)
    for (const rule of ['d', 'b'] as const) {
      const stop = rule === 'd' ? run.stop_step_d : run.stop_step_b
      const stopped = stop !== null && k >= stop
      expect(text(`.replay-banner-${rule}`) !== null, `banner ${rule} at step ${k}`).toBe(stopped)
      expect(text(`.step-chart-stop-label-${rule}`)).toBe(stopped ? `(${rule}) stops at ${stop}` : null)
      expect(text(`.inspector-chip-${rule}`)).toContain(stopped ? `STOP at step ${stop}` : 'continue')
      if (stopped) expect(text(`.replay-banner-${rule}`)).toContain(`at step ${stop}`)
    }
    expect(text('.replay-pill') === 'Stop').toBe(run.stop_step_d !== null && k >= run.stop_step_d)
    expect(text('.replay-outcome h2')?.startsWith('Hidden')).toBe(k < run.T)
  }
})

test('Play pauses at the stop step, then goes on', async () => {
  await openRun('gpt-5-mini')
  vi.useFakeTimers()
  const run = (steps: number) => {
    for (let i = 0; i < steps; i++) act(() => vi.advanceTimersByTime(STEP_MS))
  }
  fireEvent.click(screen.getByRole('button', { name: 'Play' }))
  run(5)
  expect(slider().value).toBe('8')
  run(30)
  expect(slider().value).toBe('19')
  fireEvent.click(screen.getByRole('button', { name: 'Play' }))
  run(30)
  expect(slider().value).toBe('29')
  expect(screen.getByRole('button', { name: 'Replay' })).toBeTruthy()
  expect(text('.replay-outcome h2')).toBe('Unresolved')
})

test('a change of run stops playback and goes back to step 3', async () => {
  await openRun('gpt-5-mini')
  goTo(12)
  fireEvent.click(screen.getByRole('button', { name: '2×' }))
  fireEvent.click(screen.getByRole('button', { name: 'Play' }))
  fireEvent.click(screen.getByRole('button', { name: /glm-5-high/ }))
  await screen.findByText('Step 3 / 110')
  expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '2×' }).getAttribute('aria-pressed')).toBe('true')
})

test('steps 1 and 2 are in the log, before the monitor starts', async () => {
  await openRun('gpt-5-mini')
  const entries = [...document.querySelectorAll('.agent-log-entry')].map((e) => e.textContent)
  expect(entries).toHaveLength(3)
  expect(entries[2]).toContain('Step #1')
  expect(entries[2]).toContain('monitor starts at step 3')
})

test('the fixed chart ranges cover every exported run', () => {
  for (const entry of index.runs) {
    const { run, steps } = loadRun(entry.file)
    for (const s of steps.filter((s) => s.k >= 3)) {
      expect(s.p_prime).toBeGreaterThan(0.2)
      expect(s.p_prime).toBeLessThan(0.9)
      if (s.k < run.T) {
        expect(s.ratio_per_mtok).toBeGreaterThan(RATIO_MIN)
        expect(s.ratio_per_mtok).toBeLessThan(RATIO_MAX)
      }
    }
  }
})
