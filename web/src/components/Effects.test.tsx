import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { TapEffects } from './Effects.tsx'
import { Mascot } from './Mascot.tsx'

let finish: () => void

beforeEach(() => {
  const finished = new Promise<void>((resolve) => {
    finish = resolve
  })
  Element.prototype.animate = vi.fn(() => ({ finished }) as unknown as Animation)
})

afterEach(() => {
  cleanup()
  document.querySelectorAll('.fx-layer').forEach((layer) => layer.remove())
  Reflect.deleteProperty(Element.prototype, 'animate')
  vi.unstubAllGlobals()
})

const layers = () => document.querySelectorAll('.fx-layer')

function renderButton() {
  render(
    <>
      <TapEffects />
      <button type="button">Press</button>
      <p>Text</p>
    </>,
  )
}

test('a click on a button throws drops, which are removed at the end', async () => {
  renderButton()
  fireEvent.click(screen.getByText('Text'))
  expect(layers()).toHaveLength(0)
  fireEvent.click(screen.getByRole('button'), { detail: 1, clientX: 10, clientY: 10 })
  expect(layers()).toHaveLength(1)
  expect(layers()[0].getAttribute('aria-hidden')).toBe('true')
  finish()
  await waitFor(() => expect(layers()).toHaveLength(0))
})

test('there are no drops when the reader prefers reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  renderButton()
  fireEvent.click(screen.getByRole('button'), { detail: 1 })
  expect(layers()).toHaveLength(0)
})

test('the mascot says another line at each click', () => {
  render(<Mascot />)
  const line = () => document.querySelector('.mascot-speech')?.textContent
  expect(line()).toBe('Not worth the tokens.Stop here!')
  fireEvent.click(screen.getByRole('button'))
  expect(line()).toBe('Cheap and promising.Keep going!')
})
