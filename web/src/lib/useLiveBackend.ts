import { useEffect, useState } from 'react'
import { BACKEND_URL } from './live.ts'

const HEALTH_URL = `${BACKEND_URL}/api/health`
const TIMEOUT_MS = 1500

export type LiveBackend = { available: boolean; checking: boolean }

function isLocalHost(): boolean {
  return ['localhost', '127.0.0.1'].includes(window.location.hostname)
}

async function checkHealth(): Promise<boolean> {
  try {
    const response = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    return response.ok
  } catch {
    return false
  }
}

/** Whether the local live-mode backend answers. On any other host it never sends a request. */
export function useLiveBackend(): LiveBackend {
  const [state, setState] = useState<LiveBackend>(() => ({ available: false, checking: isLocalHost() }))

  useEffect(() => {
    if (!isLocalHost()) return
    let active = true
    void checkHealth().then((available) => {
      if (active) setState({ available, checking: false })
    })
    return () => {
      active = false
    }
  }, [])

  return state
}
