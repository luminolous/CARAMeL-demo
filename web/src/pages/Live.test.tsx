import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanOutput, liveResult, liveView, plainError, type LiveEvent } from '../lib/live.ts'
import { RECORDING_STEP_MS } from '../lib/useLiveSession.ts'
import { Live } from './Live.tsx'

/** Made-up values. Only the shape follows the backend. */
const INFO = {
  fold: 'fold', k_min: 3, tau_d_per_mtok: 0.25, tau_b: 0.5, budget_token_mtok: 2, step_limit: 250,
  feature_labels: { beh_n_edit: 'file edits so far' },
}
const quota = {
  requests_per_minute: { used: 3, limit: 15 },
  tokens_per_minute: { used: 1200, limit: 250000 },
  requests_per_day: { used: 40, limit: 500 },
}
const HEALTH = { ...INFO, ok: true, model: 'gemini/test-model', api_key_set: true, active_run: null, quota }
const TASK = { task_id: 'org__repo-1', title: 'A title', recorded: { agents: 12, resolved: 6, median_steps: 24.5, stopped_by_d: 0 } }
const meta = (mode: string) => ({ ...INFO, run_id: 'run-1', task_id: TASK.task_id, model: HEALTH.model, mode, started_at: '2026-12-17T06:00:00+00:00' })

type Draft = { type: string; data: object }
const number = (drafts: Draft[]) => drafts.map((d, seq) => ({ ...d, seq, t: seq })) as unknown as LiveEvent[]

/** Each step uses 0.1 Mtok. ĉ above 2 makes the value rule fire. */
function step(k: number, cHat = 1, finished = false): Draft[] {
  return [
    {
      type: 'step',
      data: {
        k, thought: '', action: `command ${k}`, obs: `<returncode>0</returncode>\n<output>\nline ${k}\n</output>`, rc: 0,
        obs_status: 'ok', error_type: null, test_result: null, is_write: false, format_error: false, timeout: false,
        tokens_in: 1000, tokens_out: 10, used_mtok: k / 10, finished,
      },
    },
    {
      type: 'monitor',
      data: {
        k, p_prime: 0.5, c_hat_mtok: cHat, ratio_per_mtok: 0.5 / cHat, features: { beh_n_edit: 0 },
        contrib_share: { behaviour: 0.5, cost: 0.3, c_hat: 0.2 },
      },
    },
  ]
}
const stopped = (k: number, enforced: boolean): Draft => ({ type: 'stopped', data: { k, rule: 'd', enforced } })
const finished = (exit_status: string): Draft => ({ type: 'finished', data: { exit_status, submission: '', api_calls: 5 } })
const SHADOW = [
  ...step(1), ...step(2), ...step(3), ...step(4, 4), stopped(4, false), ...step(5, 0.000001, true),
  finished('Submitted'), { type: 'evaluation', data: { resolved: true } },
]
const ENFORCE = [...step(1), ...step(2), ...step(3, 4), stopped(3, true), finished('StoppedByMonitor')]

class FakeEventSource extends EventTarget {
  static CLOSED = 2
  static last: FakeEventSource | null = null
  readyState = 1
  onopen: (() => void) | null = null
  onerror: ((event: Event) => void) | null = null
  url: string
  constructor(url: string) {
    super()
    this.url = url
    FakeEventSource.last = this
  }
  close() {
    this.readyState = FakeEventSource.CLOSED
  }
  send(events: LiveEvent[]) {
    act(() => {
      for (const event of events) this.dispatchEvent(new MessageEvent(event.type, { data: JSON.stringify(event) }))
    })
  }
  end() {
    act(() => void this.dispatchEvent(new MessageEvent('end', { data: '{}' })))
  }
  fail(closed: boolean) {
    if (closed) this.readyState = FakeEventSource.CLOSED
    act(() => this.onerror?.(new Event('error')))
  }
}

let routes: Record<string, unknown>
let requests: { path: string; body: unknown }[]

beforeEach(() => {
  requests = []
  FakeEventSource.last = null
  routes = {
    '/api/health': HEALTH,
    '/api/tasks': [TASK],
    '/api/recordings': [{ ...meta('shadow'), steps: 5, exit_status: 'Submitted', resolved: true }],
    '/api/recordings/run-1': { ...meta('shadow'), events: number(SHADOW) },
    '/api/runs': { run_id: 'run-1' },
  }
  vi.stubGlobal('EventSource', FakeEventSource)
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url).pathname
      if (init?.body) requests.push({ path, body: JSON.parse(init.body as string) })
      const answer = routes[path]
      if (answer === undefined) return Promise.reject(new TypeError('Failed to fetch'))
      if (answer instanceof Response) return Promise.resolve(answer.clone())
      return Promise.resolve({ ok: true, json: () => Promise.resolve(answer) })
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const text = (selector: string) => document.querySelector(selector)?.textContent ?? null
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement

/** The stream opens just after the page shows the run. */
async function waitForStream() {
  await waitFor(() => expect(FakeEventSource.last).not.toBeNull())
  return FakeEventSource.last!
}

async function startRun(mode: 'Shadow' | 'Enforce') {
  render(<Live />)
  await screen.findByRole('option', { name: TASK.task_id })
  routes['/api/recordings/run-1'] = { ...meta(mode.toLowerCase()), events: [] }
  fireEvent.click(button(mode))
  fireEvent.click(button('Start run'))
  await screen.findByRole('button', { name: 'Cancel run' })
  expect(requests[0]).toEqual({ path: '/api/runs', body: { task_id: TASK.task_id, model: HEALTH.model, mode: mode.toLowerCase() } })
  return waitForStream()
}

test('a shadow run shows the stop, goes on and ends with the test result', async () => {
  const source = await startRun('Shadow')
  expect(button('Enforce').disabled).toBe(true)
  const events = number(SHADOW)

  source.send(events.slice(0, 6))
  expect(text('.replay-banner-d')).toBeNull()
  expect(text('.replay-outcome h2')).toBe('Waiting for the run to finish')
  source.send(events.slice(6, 9))
  expect(text('.replay-banner-d')).toContain('Value rule says stop at step 4')
  expect(text('.replay-banner-d')).toContain('Shadow: run continues')
  expect(text('.step-chart-stop-label-d')).toBe('(d) stops at 4')
  source.send(events.slice(9, 12))
  expect(text('.replay-outcome h2')).toBe('Evaluating')
  source.send(events.slice(12))
  source.end()
  expect(text('.replay-outcome')).toContain('Resolved')
  expect(text('.replay-outcome')).toContain('The stop at step 4 would have cut this good run.')
  expect(document.querySelectorAll('.agent-log-entry')).toHaveLength(5)
  expect(button('Start run').disabled).toBe(false)
  expect(button('Enforce').disabled).toBe(false)
})

test('an enforce run says that it was stopped and has no test result', async () => {
  const source = await startRun('Enforce')
  source.send(number(ENFORCE))
  source.end()
  expect(text('.replay-banner-d')).toContain('Run stopped at step 3')
  expect(text('.replay-banner-d')).toContain('StoppedByMonitor')
  expect(text('.replay-outcome')).toContain('Use shadow mode')
  expect(text('.replay-pill')).toBe('Stop')
})

test('a recording plays step by step to the end', async () => {
  render(<Live />)
  await screen.findByRole('option', { name: /repo-1 · shadow · 5 steps · resolved/ })
  vi.useFakeTimers()
  fireEvent.click(button('Play recording'))
  const entries = () => document.querySelectorAll('.agent-log-entry').length
  const seen = new Set<number>()
  // Small parts, because React starts each timer only after the update before it.
  for (let time = 0; time < 9 * RECORDING_STEP_MS; time += 50) {
    await act(() => vi.advanceTimersByTimeAsync(50))
    seen.add(entries())
    if (time < RECORDING_STEP_MS - 50) expect(entries()).toBe(0)
  }
  expect([...seen]).toEqual([0, 1, 2, 3, 4, 5])
  expect(text('.live-status')).toBe('End of the recording.')
  expect(text('.replay-outcome h2')).toBe('Resolved')
})

test('a reload of the page goes on with the active run', async () => {
  routes['/api/health'] = { ...HEALTH, active_run: 'run-1' }
  routes['/api/tasks'] = [{ ...TASK, task_id: 'org__repo-0' }, TASK]
  render(<Live />)
  await screen.findByRole('button', { name: 'Cancel run' })
  await waitFor(() => expect((screen.getByLabelText('Task') as HTMLSelectElement).value).toBe(TASK.task_id))
  expect((await waitForStream()).url).toBe('http://localhost:8000/api/runs/run-1/events')
})

test('a new connection does not add the same events again', async () => {
  const source = await startRun('Shadow')
  source.send(number(SHADOW).slice(0, 4))
  source.fail(false)
  expect(text('.live-status')).toContain('Trying again')
  source.send(number(SHADOW).slice(0, 6))
  expect(document.querySelectorAll('.agent-log-entry')).toHaveLength(3)
  source.fail(true)
  expect(text('.live-status')).toContain('The backend was restarted')
  expect(text('.replay-outcome h2')).toBe('No result')
})

test('an error of the run is explained and can be retried', async () => {
  const source = await startRun('Shadow')
  source.send(number([...step(1), { type: 'error', data: { text: 'RuntimeError: RateLimitError: 429' } }]))
  source.end()
  expect(text('.live-error')).toContain('Gemini refused more requests')
  expect(text('.live-error pre')).toContain('RateLimitError: 429')
  fireEvent.click(button('Start again'))
  await waitFor(() => expect(requests).toHaveLength(2))
})

test('a refused start shows the message of the backend', async () => {
  render(<Live />)
  await screen.findByRole('option', { name: TASK.task_id })
  routes['/api/runs'] = new Response(JSON.stringify({ detail: 'Run x is still active.' }), { status: 409 })
  fireEvent.click(button('Start run'))
  await waitFor(() => expect(text('.live-error')).toContain('Another run is still active'))
})

test('a backend that stops answering is reported', async () => {
  delete routes['/api/health']
  render(<Live />)
  expect(await screen.findByRole('heading', { name: 'The backend does not answer' })).toBeTruthy()
  routes['/api/health'] = HEALTH
  fireEvent.click(button('Try now'))
  expect(await screen.findByRole('button', { name: 'Start run' })).toBeTruthy()
})

test('the remaining tokens are known only when the agent ended the run itself', () => {
  const remaining = (events: Draft[]) => liveView(INFO, number(events)).data.steps.map((s) => s.remaining_true_mtok)
  expect(remaining(SHADOW.slice(0, 9))).toEqual([null, null, null, null])
  expect(remaining(SHADOW)?.map((v) => v?.toFixed(1))).toEqual(['0.4', '0.3', '0.2', '0.1', '0.0'])
  expect(remaining(ENFORCE)).toEqual([null, null, null])
})

test('an unresolved shadow run shows what the stop would have saved', () => {
  const events = number([...SHADOW.slice(0, -1), { type: 'evaluation', data: { resolved: false } }])
  expect(liveResult(liveView(INFO, events), 'shadow', true).text).toContain(
    'The stop at step 4 would have saved 0.10 Mtok (20% of its tokens).',
  )
})

test('output tags are removed, but several return codes stay', () => {
  expect(cleanOutput('<returncode>1</returncode>\n<output>\nfailed\n</output>')).toBe('failed')
  expect(cleanOutput('<returncode>0</returncode>\n<output>\na</output>\n<returncode>1</returncode>\n<output>\nb</output>')).toBe(
    '<returncode>0</returncode>\na<returncode>1</returncode>\nb',
  )
})

test.each([
  ['All 500 requests of today are used.', /no requests left today/],
  ['docker pull failed: Cannot connect to the Docker daemon at unix:///var/run/docker.sock', /Docker does not answer/],
  ['GEMINI_API_KEY is not set in .env.', /key is missing/],
  ['something new', /Something went wrong/],
])('"%s" is explained', (message, explanation) => {
  expect(plainError(message)).toMatch(explanation)
})
