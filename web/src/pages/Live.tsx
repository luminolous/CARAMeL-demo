import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AgentLog } from '../components/AgentLog.tsx'
import { Button } from '../components/Button.tsx'
import { Card } from '../components/Card.tsx'
import { Burst } from '../components/Effects.tsx'
import { MonitorInspector } from '../components/MonitorInspector.tsx'
import { ReplayCharts } from '../components/ReplayCharts.tsx'
import { StatusBar, StopBanner } from '../components/RunStatus.tsx'
import { SectionTitle } from '../components/SectionTitle.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { formatCount } from '../lib/format.ts'
import {
  backend,
  BackendDownError,
  liveResult,
  liveView,
  plainError,
  type Health,
  type LiveTask,
  type LiveView,
  type Mode,
  type Quota,
  type RecordingEntry,
} from '../lib/live.ts'
import { useHealth, useLiveSession, type Session } from '../lib/useLiveSession.ts'
import { FIRST_STEP } from '../lib/useReplayPlayer.ts'
import './Live.css'

const MODES: { value: Mode; label: string }[] = [
  { value: 'shadow', label: 'Shadow' },
  { value: 'enforce', label: 'Enforce' },
]

const modelName = (model: string) => model.split('/').at(-1) ?? model

export function Live() {
  const { health, down, refresh } = useHealth()
  const { session, start, follow, play, skipToEnd } = useLiveSession()
  const [tasks, setTasks] = useState<LiveTask[]>([])
  const [recordings, setRecordings] = useState<RecordingEntry[]>([])
  const [taskId, setTaskId] = useState('')
  const [recordingId, setRecordingId] = useState('')
  const [mode, setMode] = useState<Mode>('shadow')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const ended = session !== null && session.closed && session.shown === session.events.length
  const active = session !== null && !ended
  const answering = health !== null && !down

  // Load the lists again after each run, so the new recording appears.
  useEffect(() => {
    if (!answering || active) return
    let current = true
    Promise.all([backend<LiveTask[]>('/api/tasks'), backend<RecordingEntry[]>('/api/recordings')]).then(
      ([newTasks, newRecordings]) => {
        if (!current) return
        setTasks(newTasks)
        setRecordings(newRecordings.filter((r) => r.steps > 0))
      },
      () => {}, // The health check reports a backend that does not answer.
    )
    return () => {
      current = false
    }
  }, [answering, active])

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setFailure(null)
    try {
      await action()
    } catch (error) {
      if (error instanceof BackendDownError) refresh()
      else setFailure(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  // After a reload of the page, go on with the run that is active in the backend.
  const checkedActive = useRef(false)
  const activeRun = health?.active_run ?? null
  useEffect(() => {
    if (health === null || checkedActive.current) return
    checkedActive.current = true
    if (activeRun !== null) follow(activeRun).catch(() => {})
  }, [health, activeRun, follow])

  if (health === null) {
    return (
      <div className="page container">
        <SectionTitle level={1} title="Live monitor" />
        {down ? <BackendDown onRetry={refresh} /> : <p className="live-message">Connecting to the backend …</p>}
      </div>
    )
  }

  // While a run is on screen and active, the form shows the task of that run.
  const shownTaskId = active || taskId === '' ? (session?.meta.task_id ?? taskId) : taskId
  const selectedTask = tasks.find((t) => t.task_id === shownTaskId) ?? tasks[0]
  const selectedRecording = recordings.find((r) => r.run_id === recordingId) ?? recordings[0]
  const view = session ? liveView(session.meta, session.events.slice(0, session.shown)) : null
  const shownMode = active ? session.meta.mode : mode

  return (
    <div className="page container">
      <div className="live-title">
        <SectionTitle level={1} title="Live monitor" />
        <ul className="live-badges" aria-label="State">
          <li className="live-badge" data-look={down ? 'down' : 'ok'}>
            {down ? 'Backend does not answer' : 'Backend on localhost:8000'}
          </li>
          <li className="live-badge">{modelName(session?.meta.model ?? health.model)}</li>
          {session && <li className="live-badge">{session.meta.mode} mode</li>}
          {session?.source === 'recording' && <li className="live-badge">Recording</li>}
        </ul>
      </div>
      <p className="live-intro">
        A real agent works on a SWE-bench task on this computer. In shadow mode the monitor only shows when it would stop.
        In enforce mode it stops the run.
      </p>

      {down && <BackendDown onRetry={refresh} />}

      <RunView
        // The key resets the selected step for a new run.
        key={session ? `${session.source}-${session.meta.run_id}` : 'none'}
        view={view ?? liveView(health, [])}
        session={session}
        ended={ended}
        stepLimit={session?.meta.step_limit ?? health.step_limit ?? 250}
        modeToggle={
          <Segmented label="Monitor mode" options={MODES} value={shownMode} onChange={setMode} disabled={active || busy} />
        }
        setup={
          <Card className="live-setup">
            <label htmlFor="live-task">Task</label>
            <select
              id="live-task"
              value={selectedTask?.task_id ?? ''}
              disabled={active}
              onChange={(event) => setTaskId(event.target.value)}
            >
              {tasks.map((task) => (
                <option key={task.task_id} value={task.task_id}>
                  {task.task_id}
                </option>
              ))}
            </select>
            {selectedTask && <TaskNote task={selectedTask} />}

            <label htmlFor="live-model">Agent model</label>
            <select id="live-model" disabled={active}>
              <option>{modelName(health.model)} (free tier)</option>
            </select>
            <p className="live-warning">
              Outside the 12 training agents. Predictions may miss more than the paper&apos;s numbers.
            </p>
            <p className="live-monitor-note">
              <b>Monitor</b> · mini-SWE-agent 2.1.0 · heads from a fold without any Gemini agent · τ ={' '}
              {health.tau_d_per_mtok.toFixed(3)} (target recall 0.90)
            </p>

            {active && session.source === 'live' ? (
              <Button
                disabled={busy || down}
                onClick={() => act(() => backend(`/api/runs/${session.meta.run_id}/cancel`, {}))}
              >
                Cancel run
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={active || busy || down || !selectedTask || !health.api_key_set}
                onClick={() => selectedTask && act(() => start(selectedTask.task_id, health.model, mode))}
              >
                Start run
              </Button>
            )}
            {!health.api_key_set && (
              <p className="live-warning">GEMINI_API_KEY is not set in .env. You can still play a recording.</p>
            )}

            <label htmlFor="live-recording">Saved runs</label>
            <select
              id="live-recording"
              value={selectedRecording?.run_id ?? ''}
              disabled={active || recordings.length === 0}
              onChange={(event) => setRecordingId(event.target.value)}
            >
              {recordings.length === 0 && <option value="">No recordings yet</option>}
              {recordings.map((recording) => (
                <option key={recording.run_id} value={recording.run_id}>
                  {recordingLabel(recording)}
                </option>
              ))}
            </select>
            {active && session.source === 'recording' ? (
              <Button onClick={skipToEnd}>Skip to the end</Button>
            ) : (
              <Button
                disabled={active || busy || down || !selectedRecording}
                onClick={() => selectedRecording && act(() => play(selectedRecording.run_id))}
              >
                Play recording
              </Button>
            )}
          </Card>
        }
        quota={<QuotaMeters quota={health.quota} />}
        alerts={
          <>
            {failure !== null && <ErrorCard text={failure} />}
            {view !== null && view.error !== null && (
              <ErrorCard
                text={view.error}
                onRetry={
                  session?.source === 'live' && ended && !busy && !down && health.api_key_set
                    ? () => act(() => start(session.meta.task_id, session.meta.model, session.meta.mode))
                    : undefined
                }
              />
            )}
          </>
        }
      />
    </div>
  )
}

type RunViewProps = {
  view: LiveView
  session: Session | null
  ended: boolean
  stepLimit: number
  modeToggle: ReactNode
  setup: ReactNode
  quota: ReactNode
  alerts: ReactNode
}

function RunView({ view, session, ended, stepLimit, modeToggle, setup, quota, alerts }: RunViewProps) {
  // Null follows the newest step.
  const [selected, setSelected] = useState<number | null>(null)
  const { data } = view
  const latest = data.steps.length
  const k = selected ?? latest
  const stop = data.run.stop_step_d
  const enforced = view.exitStatus === 'StoppedByMonitor'
  const result = session && liveResult(view, session.meta.mode, ended)

  return (
    <>
      <StatusBar data={data} k={k} stepLimit={stepLimit}>
        {modeToggle}
      </StatusBar>
      <div role="status">
        {session && <p className="live-status">{statusText(view, session, ended)}</p>}
        <StopBanner
          rule="d"
          data={data}
          k={k}
          title={session?.meta.mode === 'enforce' ? `Run stopped at step ${stop}` : `Value rule says stop at step ${stop}`}
          note={
            session?.meta.mode === 'enforce'
              ? enforced
                ? 'Enforce: StoppedByMonitor'
                : 'Enforce: stopping the run'
              : ended
                ? 'Shadow: the run continued'
                : 'Shadow: run continues'
          }
        />
      </div>
      <div role="alert">{alerts}</div>
      <div className="live-main">
        <div className="live-side">
          {setup}
          {quota}
          {latest > 0 && <MonitorInspector data={data} k={k} />}
        </div>
        <div className="live-run">
          {latest === 0 ? (
            <p className="live-empty">
              {session === null
                ? 'Start a run or play a recording to see the monitor work.'
                : ended
                  ? 'The run ended before the first step.'
                  : 'Waiting for the first step of the agent.'}
            </p>
          ) : (
            <>
              {result && (
                <section className={`replay-outcome replay-outcome-${result.look}`} aria-labelledby="result-title">
                  <p className="replay-outcome-label">FINAL RESULT</p>
                  {result.look === 'resolved' && <Burst kind="resolved" />}
                  <h2 key={result.title} id="result-title">{result.title}</h2>
                  <p>{result.text}</p>
                </section>
              )}
              {k >= FIRST_STEP && (
                <Card className="live-charts">
                  <ReplayCharts data={data} k={k} onSeek={(step) => setSelected(step === latest ? null : step)} live />
                  {selected !== null && (
                    <Button className="live-latest" onClick={() => setSelected(null)}>
                      Back to the latest step ({latest})
                    </Button>
                  )}
                </Card>
              )}
              <AgentLog data={data} k={k} live />
            </>
          )}
        </div>
      </div>
    </>
  )
}

function statusText(view: LiveView, session: Session, ended: boolean): string {
  if (session.connection === 'gone') {
    return 'The backend was restarted, so this run ended. Its steps are saved as a recording.'
  }
  if (session.connection === 'lost') return 'The connection to the backend is lost. Trying again …'
  if (ended) return session.source === 'recording' ? 'End of the recording.' : 'The run has ended.'
  return view.status ?? 'Starting the run.'
}

function TaskNote({ task: { title, recorded } }: { task: LiveTask }) {
  return (
    <p className="live-monitor-note">
      {title}. In the recorded runs, {recorded.resolved} of {recorded.agents} agents resolved it, with a median of{' '}
      {recorded.median_steps} steps. The value rule stopped {recorded.stopped_by_d} of them.
    </p>
  )
}

function recordingLabel({ started_at, task_id, mode, steps, resolved, exit_status }: RecordingEntry): string {
  const time = new Date(started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const result =
    resolved !== null
      ? resolved
        ? 'resolved'
        : 'unresolved'
      : exit_status === 'StoppedByMonitor'
        ? 'stopped'
        : exit_status === 'Cancelled'
          ? 'cancelled'
          : 'no result'
  return `${task_id.split('__').at(-1)} · ${mode} · ${steps} steps · ${result} · ${time}`
}

const METERS: { key: keyof Quota; label: string }[] = [
  { key: 'requests_per_minute', label: 'Requests / min' },
  { key: 'tokens_per_minute', label: 'Input tokens / min' },
  { key: 'requests_per_day', label: 'Requests / day' },
]

function QuotaMeters({ quota }: { quota: Health['quota'] }) {
  return (
    <section className="live-quota" aria-labelledby="quota-title">
      <h2 id="quota-title">FREE-TIER QUOTA</h2>
      {METERS.map(({ key, label }) => {
        const { used, limit } = quota[key]
        return (
          <div key={key} className={`live-meter live-meter-${key}`}>
            <p>
              <span>{label}</span>
              <b>
                {formatCount(used)} / {formatCount(limit)}
              </b>
            </p>
            <div aria-hidden="true">
              <span style={{ width: `${Math.min(100, (100 * used) / limit)}%` }} />
            </div>
          </div>
        )
      })}
      <p className="live-quota-note">Counted by this backend. The agent waits when a limit per minute is reached.</p>
    </section>
  )
}

function ErrorCard({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="live-error">
      <div>
        <h2>The run could not go on</h2>
        <p>{plainError(text)}</p>
        <details>
          <summary>Original message</summary>
          <pre>{text}</pre>
        </details>
      </div>
      {onRetry && <Button onClick={onRetry}>Start again</Button>}
    </div>
  )
}

function BackendDown({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="live-error" role="alert">
      <div>
        <h2>The backend does not answer</h2>
        <p>
          Start it in a terminal in the repository with <code>.\scripts\live.ps1</code>. This page connects again by itself.
        </p>
      </div>
      <Button onClick={onRetry}>Try now</Button>
    </div>
  )
}
