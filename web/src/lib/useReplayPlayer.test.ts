import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { STEP_MS, useReplayPlayer, type Speed } from './useReplayPlayer.ts'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function setup(options: { T?: number; stopSteps?: (number | null)[]; speed?: Speed; pauseAtStop?: boolean } = {}) {
  return renderHook((props) => useReplayPlayer(props), {
    initialProps: { T: 10, stopSteps: [null, null], speed: 1 as Speed, pauseAtStop: true, ...options },
  })
}

/** Runs the clock step by step, so React can schedule the next timer in between. */
function run(steps: number, ms = STEP_MS) {
  for (let i = 0; i < steps; i++) act(() => vi.advanceTimersByTime(ms))
}

test('starts paused at step 3', () => {
  const { result } = setup()
  run(5)
  expect(result.current).toMatchObject({ k: 3, playing: false, atEnd: false })
})

test('plays one step per interval and stops at the last step', () => {
  const { result } = setup({ T: 6 })
  act(() => result.current.toggle())
  act(() => vi.advanceTimersByTime(STEP_MS - 1))
  expect(result.current.k).toBe(3)
  act(() => vi.advanceTimersByTime(1))
  expect(result.current.k).toBe(4)
  run(10)
  expect(result.current).toMatchObject({ k: 6, playing: false, atEnd: true })
  expect(vi.getTimerCount()).toBe(0)
})

test.each([
  [0.5, 1300],
  [2, 325],
] as const)('speed %s takes %s ms per step', (speed, ms) => {
  const { result } = setup({ speed })
  act(() => result.current.toggle())
  act(() => vi.advanceTimersByTime(ms - 1))
  expect(result.current.k).toBe(3)
  act(() => vi.advanceTimersByTime(1))
  expect(result.current.k).toBe(4)
})

test('a speed change applies during playback', () => {
  const { result, rerender } = setup()
  act(() => result.current.toggle())
  rerender({ T: 10, stopSteps: [null, null], speed: 2, pauseAtStop: true })
  run(2, STEP_MS / 2)
  expect(result.current).toMatchObject({ k: 5, playing: true })
})

test('pauses exactly at each stop step and goes on after Play', () => {
  const { result } = setup({ stopSteps: [5, 8] })
  act(() => result.current.toggle())
  run(10)
  expect(result.current).toMatchObject({ k: 5, playing: false })
  act(() => result.current.toggle())
  run(10)
  expect(result.current).toMatchObject({ k: 8, playing: false })
  act(() => result.current.toggle())
  run(10)
  expect(result.current).toMatchObject({ k: 10, playing: false })
})

test('plays through the stop steps when pauseAtStop is off', () => {
  const { result } = setup({ stopSteps: [5, 8], pauseAtStop: false })
  act(() => result.current.toggle())
  run(4)
  expect(result.current).toMatchObject({ k: 7, playing: true })
})

test('Play at the last step starts again from step 3', () => {
  const { result } = setup()
  act(() => result.current.seek(10))
  expect(result.current.atEnd).toBe(true)
  act(() => result.current.toggle())
  expect(result.current).toMatchObject({ k: 3, playing: true })
  run(1)
  expect(result.current.k).toBe(4)
})

test('previous and next pause and stay inside the run', () => {
  const { result } = setup({ T: 4 })
  act(() => result.current.toggle())
  act(() => result.current.stepBy(-1))
  expect(result.current).toMatchObject({ k: 3, playing: false })
  act(() => result.current.stepBy(1))
  act(() => result.current.stepBy(1))
  expect(result.current.k).toBe(4)
})

test('pause and unmount leave no timer', () => {
  const { result, unmount } = setup()
  act(() => result.current.toggle())
  expect(vi.getTimerCount()).toBe(1)
  act(() => result.current.toggle())
  expect(vi.getTimerCount()).toBe(0)
  act(() => result.current.toggle())
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})
