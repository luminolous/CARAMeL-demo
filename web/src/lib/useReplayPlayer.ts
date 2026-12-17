import { useEffect, useState } from 'react'

/** Time per step at speed 1. */
export const STEP_MS = 650

/** The replay starts where the monitor starts. Steps 1 and 2 only appear in the log. */
export const FIRST_STEP = 3

export type Speed = 0.5 | 1 | 2

type PlayerOptions = {
  /** Last step of the run. */
  T: number
  /** Steps where a rule stops the run. */
  stopSteps: (number | null)[]
  speed: Speed
  pauseAtStop: boolean
}

export type ReplayPlayer = {
  k: number
  playing: boolean
  atEnd: boolean
  /** Play, pause, or start again from the first step when the run is over. */
  toggle: () => void
  /** Jump to a step. Playback goes on from there. */
  seek: (k: number) => void
  /** Go one step back (-1) or forward (1), and pause. */
  stepBy: (delta: -1 | 1) => void
}

export function useReplayPlayer({ T, stopSteps, speed, pauseAtStop }: PlayerOptions): ReplayPlayer {
  const [k, setK] = useState(FIRST_STEP)
  const [playing, setPlaying] = useState(false)

  const clamp = (step: number) => Math.min(Math.max(step, FIRST_STEP), T)
  const pausesNext = k + 1 >= T || (pauseAtStop && stopSteps.includes(k + 1))

  // One timer per step. React clears it when the step, the speed or the state changes, and on unmount.
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      setK(Math.min(k + 1, T))
      if (pausesNext) setPlaying(false)
    }, STEP_MS / speed)
    return () => clearTimeout(timer)
  }, [playing, k, T, speed, pausesNext])

  return {
    k,
    playing,
    atEnd: k >= T,
    toggle: () => {
      if (!playing && k >= T) setK(FIRST_STEP)
      setPlaying(!playing)
    },
    seek: (step) => {
      setK(clamp(step))
      if (step >= T) setPlaying(false)
    },
    stepBy: (delta) => {
      setK(clamp(k + delta))
      setPlaying(false)
    },
  }
}
