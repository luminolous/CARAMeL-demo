import { useEffect, useState } from 'react'
import type { Curves, Deployable, RunData, RunIndex, Summary } from './types.ts'

export type Loadable<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

const cache = new Map<string, Promise<unknown>>()

/** Load a file from public/data/ once. A failed request is not cached, so a later call tries again. */
export function loadData<T>(file: string): Promise<T> {
  const cached = cache.get(file)
  if (cached) return cached as Promise<T>

  const request = fetch(`${import.meta.env.BASE_URL}data/${file}`).then((response) => {
    if (!response.ok) throw new Error(`Could not load ${file} (HTTP ${response.status})`)
    return response.json() as Promise<T>
  })
  cache.set(file, request)
  request.catch(() => cache.delete(file))
  return request
}

const LOADING = { status: 'loading' } as const

function useData<T>(file: string | null): Loadable<T> {
  const [result, setResult] = useState<{ file: string; value: Loadable<T> } | null>(null)

  useEffect(() => {
    if (file === null) return
    let active = true
    loadData<T>(file).then(
      (data) => active && setResult({ file, value: { status: 'ready', data } }),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        if (active) setResult({ file, value: { status: 'error', message } })
      },
    )
    return () => {
      active = false
    }
  }, [file])

  // A result for another file is out of date.
  return result !== null && result.file === file ? result.value : LOADING
}

export const useSummary = () => useData<Summary>('summary.json')
export const useCurves = () => useData<Curves>('curves.json')
export const useDeployable = () => useData<Deployable>('deployable.json')
export const useRunIndex = () => useData<RunIndex>('runs/index.json')

/** `file` comes from the run index. Pass null while no run is selected. */
export const useRun = (file: string | null) => useData<RunData>(file)
