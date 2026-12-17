import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from './App.tsx'

const HOME_TITLE = 'Stop an agent run before it burns your tokens.'

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('No network in tests'))))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test.each([
  ['/', HOME_TITLE],
  ['/how-it-works', 'How CARAMeL works'],
  ['/replay', 'Run Replay'],
  ['/explorer', 'Trade-off Explorer'],
  ['/no-such-page', HOME_TITLE],
])('route %s shows "%s"', async (path, title) => {
  renderAt(path)
  expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy()
})

test('without a backend there is no Live link and /live goes to the home page', async () => {
  renderAt('/live')
  expect(await screen.findByRole('heading', { level: 1, name: HOME_TITLE })).toBeTruthy()
  expect(screen.queryByRole('link', { name: /live/i })).toBeNull()
})

test('with a backend the Live link and page appear', async () => {
  vi.stubGlobal('location', new URL('http://localhost:5173/'))
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true })))
  renderAt('/live')
  expect(await screen.findByRole('heading', { level: 1, name: 'Live monitor' })).toBeTruthy()
  expect(screen.getByRole('link', { name: /live/i })).toBeTruthy()
})

test('navigation works when scrollTo returns a promise, as in recent browsers', async () => {
  vi.stubGlobal('scrollTo', vi.fn(() => Promise.resolve()))
  renderAt('/')
  fireEvent.click(screen.getByRole('link', { name: 'Run Replay' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Run Replay' })).toBeTruthy()
  expect(window.scrollTo).toHaveBeenCalledTimes(2)
})
