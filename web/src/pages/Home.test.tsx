import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import type { Summary } from '../lib/types.ts'

// Values that differ from the real ones, to prove that the page does not hard-code its numbers.
const summary: Summary = {
  meta: { generated_at: '', source: [], scheme: 'P2' },
  dataset: { agents: 7, runs: 1234, steps: 1, resolved_pct: 1, runs_evaluated_p2: 1 },
  headline: {
    d_minus_b_matched_090: { value_pp: 9.9, ci: [8.8, 11.1] },
    d_minus_b_matched_095: { value_pp: 1, ci: [1, 1] },
    d_minus_b_area: { value_pp: 1, ci: [1, 1] },
    d_minus_cost_only_matched_090: { value_pp: 2.2, ci: [1, 1] },
    oracle_minus_d_matched_090: { value_pp: 1, ci: [1, 1] },
  },
  stopped: { median_stop_frac_d: 0.12, median_stop_frac_b: 0.87, no_edit_frac_d: 1, no_edit_frac_b: 1 },
  limits: ['First limit.', 'Second limit.'],
}

async function renderHome(response: unknown) {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(response)))
  // A fresh module has an empty data cache.
  vi.resetModules()
  const { Home } = await import('./Home.tsx')
  render(<Home />, { wrapper: MemoryRouter })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('every result comes from summary.json', async () => {
  await renderHome({ ok: true, json: () => Promise.resolve(summary) })
  expect(await screen.findByText('+9.9 pp')).toBeTruthy()
  expect(screen.getByText(/at the same recall 0\.90\. CI \[8\.8, 11\.1\]/)).toBeTruthy()
  expect(screen.getByText(/comes within 2\.2 pp/)).toBeTruthy()
  expect(screen.getByText('12%')).toBeTruthy()
  expect(screen.getByText(/stops at 87%/)).toBeTruthy()
  expect(screen.getByText(/7 agents · 1,234 runs/)).toBeTruthy()
  expect(screen.getByText('Second limit.')).toBeTruthy()
})

test('a failed request shows a message', async () => {
  await renderHome({ ok: false, status: 404 })
  expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded')
})
