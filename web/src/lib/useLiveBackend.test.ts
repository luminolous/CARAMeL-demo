import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useLiveBackend } from './useLiveBackend.ts'

function setup(url: string, fetchMock: () => Promise<unknown>) {
  vi.stubGlobal('location', new URL(url))
  const spy = vi.fn(fetchMock)
  vi.stubGlobal('fetch', spy)
  return spy
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('the public site never sends a request', async () => {
  const spy = setup('https://luminolous.github.io/CARAMeL-demo/', () => Promise.resolve({ ok: true }))
  const { result } = renderHook(() => useLiveBackend())
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(spy).not.toHaveBeenCalled()
  expect(result.current).toEqual({ available: false, checking: false })
})

test('on localhost the backend is available when it answers', async () => {
  const spy = setup('http://localhost:5173/', () => Promise.resolve({ ok: true }))
  const { result } = renderHook(() => useLiveBackend())
  await waitFor(() => expect(result.current).toEqual({ available: true, checking: false }))
  expect(spy).toHaveBeenCalledOnce()
})

test('on localhost without a backend the live mode stays hidden', async () => {
  setup('http://127.0.0.1:5173/', () => Promise.reject(new TypeError('Failed to fetch')))
  const { result } = renderHook(() => useLiveBackend())
  await waitFor(() => expect(result.current).toEqual({ available: false, checking: false }))
})
