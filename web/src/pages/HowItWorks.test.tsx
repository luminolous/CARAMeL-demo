/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { HowItWorks } from './HowItWorks.tsx'

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const text = readFileSync(`public${url}`, 'utf8')
      return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(text)) })
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const heading = () => screen.getByRole('heading', { level: 2 }).textContent
const click = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))

test('Next walks through all nine stages, across both tabs, and back to the start', async () => {
  render(<HowItWorks />)
  await screen.findByText(/EXAMPLE · gpt-5-mini · step 19/)
  const seen = new Set([heading()])
  for (let i = 0; i < 8; i++) {
    click(/Next|offline part/)
    seen.add(heading())
    expect(document.querySelectorAll('.how-example dd').length).toBeGreaterThan(2)
  }
  expect(seen.size).toBe(9)
  expect(screen.getByRole('tab', { name: /Offline/ }).getAttribute('aria-selected')).toBe('true')
  click(/Back to the start/)
  expect(heading()).toBe('The agent takes one step')
})

test('the value rule stage shows the real decision', async () => {
  render(<HowItWorks />)
  click(/Value rule/)
  expect(await screen.findByText('0.64 / 2.96 = 0.216 < τ 0.259 → STOP')).toBeTruthy()
})

test('arrow keys move along the stage rail', () => {
  render(<HowItWorks />)
  fireEvent.keyDown(screen.getByRole('button', { name: /Agent step/ }), { key: 'ArrowRight' })
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Prefix features/ }))
  expect(document.activeElement?.getAttribute('aria-current')).toBe('step')
})
