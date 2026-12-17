import { useState } from 'react'
import { AgentLog } from '../components/AgentLog.tsx'
import { Button } from '../components/Button.tsx'
import { Card } from '../components/Card.tsx'
import { MonitorInspector } from '../components/MonitorInspector.tsx'
import { ReplayCharts } from '../components/ReplayCharts.tsx'
import { SectionTitle } from '../components/SectionTitle.tsx'
import { Tag } from '../components/Tag.tsx'
import type { Tone } from '../components/tone.ts'
import { useRun, useRunIndex } from '../lib/data.ts'
import { formatMtok } from '../lib/format.ts'
import { hasStopped, monitorState, outcomeText, valueRuleText, type MonitorState } from '../lib/replay.ts'
import type { RunCase, RunData, RunIndexEntry } from '../lib/types.ts'
import { FIRST_STEP, useReplayPlayer, type ReplayPlayer, type Speed } from '../lib/useReplayPlayer.ts'
import './Replay.css'

const CASE_TONE: Record<RunCase, Tone> = {
  only_value_rule_stops: 'stop',
  only_threshold_stops: 'success',
  good_run_cut: 'continue',
  neither_stops: 'neutral',
  both_stop: 'caramel',
}

const SPEEDS: Speed[] = [0.5, 1, 2]

export function Replay() {
  const index = useRunIndex()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Kept here, so they survive a change of run.
  const [speed, setSpeed] = useState<Speed>(1)
  const [pauseAtStop, setPauseAtStop] = useState(true)

  const runs = index.status === 'ready' ? index.data.runs : []
  const selected = runs.find((r) => r.id === selectedId) ?? runs[0]
  const run = useRun(selected?.file ?? null)

  return (
    <div className="page container">
      <div className="replay-title">
        <SectionTitle level={1} title="Run Replay">
          Step through a recorded run and see when each rule would stop it. The outcome stays hidden until the last step.
        </SectionTitle>
        <span className="replay-badge">REPLAY OF A RECORDED RUN</span>
      </div>

      {index.status === 'error' || run.status === 'error' ? (
        <p className="replay-message" role="alert">
          The recorded run could not be loaded. Reload the page to try again.
        </p>
      ) : (
        <>
          <RunPicker runs={runs} selected={selected} onSelect={setSelectedId} />
          {run.status === 'ready' ? (
            // The key resets the player, so a new run starts paused at step 3.
            <RunPlayer
              key={run.data.run.run_id}
              data={run.data}
              settings={{ speed, setSpeed, pauseAtStop, setPauseAtStop }}
            />
          ) : (
            <p className="replay-message">Loading the recorded run …</p>
          )}
        </>
      )}
    </div>
  )
}

type RunPickerProps = { runs: RunIndexEntry[]; selected?: RunIndexEntry; onSelect: (id: string) => void }

function RunPicker({ runs, selected, onSelect }: RunPickerProps) {
  return (
    <div className="replay-picker" role="group" aria-label="Recorded runs">
      {runs.map((run) => (
        <button key={run.id} type="button" aria-pressed={run === selected} onClick={() => onSelect(run.id)}>
          <Tag tone={CASE_TONE[run.case]}>{run.tag}</Tag>
          <b>{run.agent_id}</b>
          <code>
            {run.instance_id} · {run.T} steps
          </code>
        </button>
      ))}
    </div>
  )
}

type PlayerSettings = {
  speed: Speed
  setSpeed: (speed: Speed) => void
  pauseAtStop: boolean
  setPauseAtStop: (value: boolean) => void
}

function RunPlayer({ data, settings }: { data: RunData; settings: PlayerSettings }) {
  const { run } = data
  const player = useReplayPlayer({
    T: run.T,
    stopSteps: [run.stop_step_d, run.stop_step_b],
    speed: settings.speed,
    pauseAtStop: settings.pauseAtStop,
  })
  const { k } = player

  return (
    <>
      <StatusBar data={data} k={k} />
      {/* A live region must exist before its content changes. */}
      <div role="status">
        <StopBanner rule="d" data={data} k={k} />
        <StopBanner rule="b" data={data} k={k} />
      </div>
      <div className="replay-main">
        <Card className="replay-panel">
          <Controls player={player} T={run.T} settings={settings} />
          <ReplayCharts data={data} k={k} onSeek={player.seek} />
        </Card>
        <div className="replay-side">
          <MonitorInspector data={data} k={k} />
          <Outcome data={data} k={k} />
        </div>
      </div>
      <AgentLog data={data} k={k} />
    </>
  )
}

const PILL: Record<MonitorState, { text: string; look: 'continue' | 'watch' | 'stop' | 'ended' }> = {
  not_started: { text: 'Starts at step 3', look: 'ended' },
  continue: { text: 'Continue', look: 'continue' },
  watch: { text: 'Near threshold', look: 'watch' },
  stop: { text: 'Stop', look: 'stop' },
  stopped: { text: 'Stop', look: 'stop' },
  ended: { text: 'Run ended', look: 'ended' },
}

function StatusBar({ data: { run, steps }, k }: { data: RunData; k: number }) {
  const step = steps[k - 1]
  const pill = PILL[monitorState(step, run)]
  const overBudget = step.used_mtok > run.budget_token_mtok
  return (
    <div className="replay-status">
      <div className="replay-meter">
        <p>
          <span>STEP</span>
          <span>
            {k} of {run.T}
          </span>
        </p>
        <div aria-hidden="true">
          <span style={{ width: `${(100 * k) / run.T}%` }} />
        </div>
      </div>
      <div className="replay-meter replay-meter-tokens" data-over={overBudget}>
        <p>
          <span>TOKENS USED</span>
          <span>
            {step.used_mtok.toFixed(2)} / budget {formatMtok(run.budget_token_mtok)}
            {overBudget && ' · over'}
          </span>
        </p>
        <div aria-hidden="true">
          <span style={{ width: `${Math.min(100, (100 * step.used_mtok) / run.budget_token_mtok)}%` }} />
        </div>
      </div>
      <p className="replay-monitor">
        MONITOR <span className={`replay-pill replay-pill-${pill.look}`}>{pill.text}</span>
      </p>
    </div>
  )
}

/** Appears at the stop step of a rule and stays until the end of the run. */
function StopBanner({ rule, data: { run, steps }, k }: { rule: 'd' | 'b'; data: RunData; k: number }) {
  const stop = rule === 'd' ? run.stop_step_d : run.stop_step_b
  if (stop === null || !hasStopped(rule, k, run)) return null
  const step = steps[stop - 1]
  return (
    <div className={`replay-banner replay-banner-${rule}`}>
      <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
        <path d="M13 3 L27 3 L37 13 L37 27 L27 37 L13 37 L3 27 L3 13 Z" fill="#ffffff" />
        <rect x="11" y="18" width="18" height="4" rx="2" fill="currentColor" />
      </svg>
      <div>
        <h2>
          {rule === 'd' ? 'Value rule' : 'Threshold rule (b)'} stops the run at step {stop}
        </h2>
        {rule === 'd' ? (
          <p>
            Low expected value: likely expensive, and success is not likely enough to justify the remaining tokens.{' '}
            <span className="replay-banner-rule">p&apos; / ĉ = {valueRuleText(step, run)}</span>
          </p>
        ) : (
          <p>
            Low predicted success, whatever the cost.{' '}
            <span className="replay-banner-rule">
              p&apos; = {step.p_prime.toFixed(3)} &lt; {run.tau_b.toFixed(3)}
            </span>
          </p>
        )}
      </div>
      <p className="replay-banner-note">Replay continues to show the rest</p>
    </div>
  )
}

function Controls({ player, T, settings }: { player: ReplayPlayer; T: number; settings: PlayerSettings }) {
  const { k, playing, atEnd } = player
  const { speed, setSpeed, pauseAtStop, setPauseAtStop } = settings
  return (
    <div className="replay-controls">
      <div className="replay-controls-row">
        <button
          type="button"
          className="replay-step-button"
          aria-label="Previous step"
          disabled={k <= FIRST_STEP}
          onClick={() => player.stepBy(-1)}
        >
          ‹
        </button>
        <button
          type="button"
          className="replay-step-button replay-step-next"
          aria-label="Next step"
          disabled={atEnd}
          onClick={() => player.stepBy(1)}
        >
          ›
        </button>
        <Button variant="primary" className="replay-play" onClick={player.toggle}>
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
            {playing ? <path d="M5 4 H10 V20 H5 Z M14 4 H19 V20 H14 Z" /> : <path d="M6 4 L20 12 L6 20 Z" />}
          </svg>
          {playing ? 'Pause' : atEnd ? 'Replay' : 'Play'}
        </Button>
        <label htmlFor="replay-step">
          Step {k} / {T}
        </label>
        <input
          id="replay-step"
          type="range"
          min={FIRST_STEP}
          max={T}
          value={k}
          onChange={(event) => player.seek(Number(event.target.value))}
        />
      </div>
      <div className="replay-controls-row">
        <div className="replay-speeds" role="group" aria-label="Playback speed">
          {SPEEDS.map((value) => (
            <button key={value} type="button" aria-pressed={value === speed} onClick={() => setSpeed(value)}>
              {value}×
            </button>
          ))}
        </div>
        <label className="replay-pause">
          <input type="checkbox" checked={pauseAtStop} onChange={(event) => setPauseAtStop(event.target.checked)} />
          Pause when a rule stops the run
        </label>
      </div>
    </div>
  )
}

function Outcome({ data, k }: { data: RunData; k: number }) {
  const { T, label } = data.run
  const look = k < T ? 'hidden' : label === 1 ? 'resolved' : 'unresolved'
  const title = { hidden: `Hidden until step ${T}`, resolved: 'Resolved', unresolved: 'Unresolved' }[look]
  return (
    <section className={`replay-outcome replay-outcome-${look}`} aria-labelledby="outcome-title">
      <p className="replay-outcome-label">OUTCOME</p>
      <h2 id="outcome-title">{title}</h2>
      <p>
        {look === 'hidden'
          ? 'Step to the end of the run to reveal whether the agent resolved the task.'
          : outcomeText(data)}
      </p>
    </section>
  )
}
