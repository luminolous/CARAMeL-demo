import { formatFraction, formatMtok } from './format.ts'
import type { MonitoredRun, MonitoredStep } from './types.ts'

/** Requests go out only when the app runs on localhost (see useLiveBackend), so never on the public site. */
export const BACKEND_URL = 'http://localhost:8000'

export type Mode = 'shadow' | 'enforce'
export type Meter = { used: number; limit: number }
export type Quota = Record<'requests_per_minute' | 'tokens_per_minute' | 'requests_per_day', Meter>

type MonitorInfo = {
  fold: string
  k_min: number
  tau_d_per_mtok: number
  tau_b: number
  budget_token_mtok: number
  feature_labels: Record<string, string>
  /** Missing in the first recordings. */
  step_limit?: number
}

export type Health = MonitorInfo & {
  model: string
  api_key_set: boolean
  active_run: string | null
  quota: Quota
}

export type LiveTask = {
  task_id: string
  title: string
  recorded: { agents: number; resolved: number; median_steps: number; stopped_by_d: number }
}

export type RunMeta = MonitorInfo & { run_id: string; task_id: string; model: string; mode: Mode; started_at: string }

export type RecordingEntry = RunMeta & { steps: number; exit_status: string | null; resolved: boolean | null }

type StepData = Pick<
  MonitoredStep,
  | 'k' | 'thought' | 'action' | 'obs' | 'rc' | 'obs_status' | 'error_type' | 'test_result' | 'is_write'
  | 'format_error' | 'timeout' | 'tokens_in' | 'tokens_out' | 'used_mtok'
> & { finished: boolean }
type MonitorData = Pick<
  MonitoredStep,
  'k' | 'p_prime' | 'c_hat_mtok' | 'ratio_per_mtok' | 'features' | 'contrib_share'
>

/** Events of backend/agent_runner.py and backend/app.py. */
export type LiveEvent = { seq: number; t: number } & (
  | { type: 'status'; data: { text: string } }
  | { type: 'step'; data: StepData }
  | { type: 'monitor'; data: MonitorData }
  | { type: 'quota'; data: Quota }
  | { type: 'scaffold_warning'; data: { kind: string; k?: number; text?: string } }
  | { type: 'limit'; data: { kind: string; k?: number } }
  | { type: 'stopped'; data: { k: number; rule: 'd' | 'b'; enforced: boolean } }
  | { type: 'finished'; data: { exit_status: string; submission: string; api_calls: number } }
  | { type: 'evaluation'; data: { resolved: boolean } }
  | { type: 'error'; data: { text: string } }
)

export const EVENT_TYPES: LiveEvent['type'][] = [
  'status', 'step', 'monitor', 'quota', 'scaffold_warning', 'limit', 'stopped', 'finished', 'evaluation', 'error',
]

export type LiveView = {
  /** The run in the shape of the replay. */
  data: MonitoredRun
  status: string | null
  exitStatus: string | null
  resolved: boolean | null
  error: string | null
}

/** The tags help the model, not the reader. With several commands in one step, the return codes stay. */
export function cleanOutput(obs: string): string {
  const single = (obs.match(/<returncode>/g) ?? []).length <= 1
  const text = single ? obs.replace(/<returncode>[^<]*<\/returncode>\n?/, '') : obs
  return text.replace(/<\/?output>\n?/g, '').trim()
}

/** What the events so far say about the run. */
export function liveView(meta: MonitorInfo, events: LiveEvent[]): LiveView {
  const steps: MonitoredStep[] = []
  const stops: { d: number | null; b: number | null } = { d: null, b: null }
  const view: Omit<LiveView, 'data'> = { status: null, exitStatus: null, resolved: null, error: null }
  let pending: StepData | null = null
  let finished = false

  for (const event of events) {
    if (event.type === 'status') view.status = event.data.text
    else if (event.type === 'step') pending = event.data
    else if (event.type === 'monitor' && pending?.k === event.data.k) {
      // A step counts when the monitor has scored it.
      finished = pending.finished
      steps.push({ ...pending, ...event.data, obs: cleanOutput(pending.obs), remaining_true_mtok: null })
    } else if (event.type === 'stopped') stops[event.data.rule] ??= event.data.k
    else if (event.type === 'finished') view.exitStatus = event.data.exit_status
    else if (event.type === 'evaluation') view.resolved = event.data.resolved
    else if (event.type === 'error') view.error = event.data.text
  }

  // The agent ended the run itself, so the real remaining tokens of every step are known.
  const total = steps.at(-1)?.used_mtok ?? 0
  const shown = finished ? steps.map((s) => ({ ...s, remaining_true_mtok: total - s.used_mtok })) : steps
  return {
    ...view,
    data: {
      run: {
        // The rules decide at every step before T. Until the agent ends the run, T is at least one step ahead.
        T: finished ? steps.length : steps.length + 1,
        k_min: meta.k_min,
        tau_d_per_mtok: meta.tau_d_per_mtok,
        tau_b: meta.tau_b,
        stop_step_d: stops.d,
        stop_step_b: stops.b,
        budget_token_mtok: meta.budget_token_mtok,
      },
      feature_labels: meta.feature_labels,
      steps: shown,
    },
  }
}

export type Result = { look: 'hidden' | 'resolved' | 'unresolved'; title: string; text: string }

/** The final result card. `ended` is false while more events can come. */
export function liveResult(view: LiveView, mode: Mode, ended: boolean): Result {
  const { exitStatus, resolved, data } = view
  const stop = data.run.stop_step_d

  if (resolved !== null) {
    const start = resolved ? 'The patch passes the SWE-bench tests.' : 'The patch does not pass the SWE-bench tests.'
    let effect = 'The value rule let the run finish.'
    if (stop !== null && resolved) effect = `The stop at step ${stop} would have cut this good run.`
    else if (stop !== null) {
      const saved = data.steps[stop - 1].remaining_true_mtok ?? 0
      const total = data.steps[data.steps.length - 1].used_mtok
      effect = `The stop at step ${stop} would have saved ${formatMtok(saved)} (${formatFraction(saved / total)} of its tokens).`
    }
    return { look: resolved ? 'resolved' : 'unresolved', title: resolved ? 'Resolved' : 'Unresolved', text: `${start} ${effect}` }
  }
  if (exitStatus === 'StoppedByMonitor') {
    return {
      look: 'hidden',
      title: 'Stopped, no test result',
      text: `The run was stopped at step ${stop}. Use shadow mode to check a stop against the real outcome.`,
    }
  }
  if (exitStatus === 'Cancelled') {
    return { look: 'hidden', title: 'Cancelled', text: 'The run was cancelled, so it has no test result.' }
  }
  if (exitStatus === 'LimitsExceeded') {
    return { look: 'hidden', title: 'Limit reached', text: 'The agent reached its step or cost limit before it submitted a patch, so there is no test result.' }
  }
  if (ended) return { look: 'hidden', title: 'No result', text: 'The run ended before the tests gave a result.' }
  if (exitStatus !== null) {
    return { look: 'hidden', title: 'Evaluating', text: 'The SWE-bench harness runs the tests of the task on the patch, in Docker.' }
  }
  const after =
    mode === 'enforce'
      ? ' If the value rule stops the run first, there is no test result.'
      : stop !== null
        ? ` Then we see whether the stop at step ${stop} would have cut a good run.`
        : ''
  return {
    look: 'hidden',
    title: 'Waiting for the run to finish',
    text: `After the agent submits a patch, the SWE-bench harness runs the tests of the task in Docker.${after}`,
  }
}

/** Known causes in plain language. The original message stays available in the page. */
const ERROR_CAUSES: [RegExp, string][] = [
  [/requests of today are used/i, 'The free tier has no requests left today. The quota resets at midnight Pacific time.'],
  [/AuthenticationError|API key not valid|API_KEY_INVALID|GEMINI_API_KEY is not set/i, 'The Gemini API key is missing or not valid. Check GEMINI_API_KEY in .env, then restart the backend.'],
  [/RateLimitError|RESOURCE_EXHAUSTED|\b429\b/i, 'Gemini refused more requests (HTTP 429), also after several retries. Wait a few minutes, then try again.'],
  [/No such file or directory: 'docker'|docker daemon|docker\.sock/i, 'Docker does not answer. Check that Docker runs inside WSL, then try again.'],
  [/docker pull failed/i, 'The Docker image of this task could not be downloaded. Check the internet connection, then try again.'],
  [/harness/i, 'The agent finished, but the SWE-bench tests gave no result.'],
  [/ServiceUnavailable|InternalServerError|overloaded|\b503\b/i, 'Gemini is not available at the moment. Try again in a few minutes.'],
  [/still active/i, 'Another run is still active. Reload the page to see it.'],
]

export function plainError(text: string): string {
  return ERROR_CAUSES.find(([pattern]) => pattern.test(text))?.[1] ?? 'Something went wrong in the backend.'
}

/** Call the backend. An error has the message of the backend, or says that it does not answer. */
export async function backend<T>(path: string, body?: unknown): Promise<T> {
  const init =
    body === undefined
      ? undefined
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  let response: Response
  try {
    response = await fetch(`${BACKEND_URL}${path}`, init)
  } catch {
    throw new BackendDownError()
  }
  if (!response.ok) {
    const { detail } = (await response.json().catch(() => ({}))) as { detail?: unknown }
    throw new Error(typeof detail === 'string' ? detail : `HTTP ${response.status}`)
  }
  return response.json() as Promise<T>
}

export class BackendDownError extends Error {
  constructor() {
    super('The backend does not answer.')
  }
}
