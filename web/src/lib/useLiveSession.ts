import { useCallback, useEffect, useState } from 'react'
import { backend, BACKEND_URL, EVENT_TYPES, type Health, type LiveEvent, type Mode, type RunMeta } from './live.ts'

const HEALTH_MS = 5000
/** Time before each step, and before the evaluation, when a recording plays. */
export const RECORDING_STEP_MS = 800

export type Session = {
  meta: RunMeta
  source: 'live' | 'recording'
  events: LiveEvent[]
  /** Number of events on screen. A recording shows them one after the other. */
  shown: number
  /** No more events will come. */
  closed: boolean
  /** "lost": the browser tries again by itself. "gone": the backend does not know the run any more. */
  connection: 'ok' | 'lost' | 'gone'
}

export type LiveSession = {
  session: Session | null
  start: (taskId: string, model: string, mode: Mode) => Promise<void>
  /** Follow a run that is active in the backend. */
  follow: (runId: string) => Promise<void>
  play: (runId: string) => Promise<void>
  skipToEnd: () => void
}

type Recording = RunMeta & { events: LiveEvent[] }

export function useLiveSession(): LiveSession {
  const [session, setSession] = useState<Session | null>(null)
  const liveId = session?.source === 'live' && !session.closed ? session.meta.run_id : null

  useEffect(() => {
    if (liveId === null) return
    const source = new EventSource(`${BACKEND_URL}/api/runs/${liveId}/events`)
    const update = (change: (session: Session) => Partial<Session>) =>
      setSession((s) => (s?.meta.run_id === liveId ? { ...s, ...change(s) } : s))

    const receive = (message: Event) => {
      // "error" is also the name of the browser's own event for a lost connection, which has no data.
      if (!(message instanceof MessageEvent)) return
      const event = JSON.parse(message.data as string) as LiveEvent
      // A new connection can start again from the first event.
      update((s) => (event.seq < s.events.length ? {} : { events: [...s.events, event], shown: event.seq + 1 }))
    }
    for (const type of EVENT_TYPES) source.addEventListener(type, receive)
    source.addEventListener('end', () => {
      source.close()
      update(() => ({ closed: true }))
    })
    source.onopen = () => update(() => ({ connection: 'ok' }))
    source.onerror = (event) => {
      if (event instanceof MessageEvent) return
      const gone = source.readyState === EventSource.CLOSED
      update(() => (gone ? { connection: 'gone', closed: true } : { connection: 'lost' }))
    }
    return () => source.close()
  }, [liveId])

  const playing = session?.source === 'recording' && session.shown < session.events.length
  const next = playing ? session.events[session.shown] : null
  useEffect(() => {
    if (next === null) return
    const pause = ['step', 'finished', 'evaluation'].includes(next.type) ? RECORDING_STEP_MS : 0
    const timer = setTimeout(() => setSession((s) => s && { ...s, shown: next.seq + 1 }), pause)
    return () => clearTimeout(timer)
  }, [next])

  const follow = useCallback(async (runId: string) => {
    // The stream sends all events from the start, so only the description of the run is used here.
    const meta: RunMeta = await backend<Recording>(`/api/recordings/${runId}`)
    setSession({ meta, source: 'live', events: [], shown: 0, closed: false, connection: 'ok' })
  }, [])

  const start = useCallback(
    async (taskId: string, model: string, mode: Mode) => {
      const { run_id } = await backend<{ run_id: string }>('/api/runs', { task_id: taskId, model, mode })
      await follow(run_id)
    },
    [follow],
  )

  const play = useCallback(async (runId: string) => {
    const { events, ...meta } = await backend<Recording>(`/api/recordings/${runId}`)
    setSession({ meta, source: 'recording', events, shown: 0, closed: true, connection: 'ok' })
  }, [])

  const skipToEnd = useCallback(() => setSession((s) => s && { ...s, shown: s.events.length }), [])

  return { session, start, follow, play, skipToEnd }
}

/** The state of the backend, refreshed while the page is open. `down` is true when the last request failed. */
export function useHealth(): { health: Health | null; down: boolean; refresh: () => void } {
  const [state, setState] = useState<{ health: Health | null; down: boolean }>({ health: null, down: false })

  const refresh = useCallback(() => {
    backend<Health>('/api/health').then(
      (health) => setState({ health, down: false }),
      () => setState((s) => ({ ...s, down: true })),
    )
  }, [])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, HEALTH_MS)
    return () => clearInterval(timer)
  }, [refresh])

  return { ...state, refresh }
}
