/** Short particle effects in the comic style of the poster. They are decoration only and carry no information. */

export type BurstKind = 'tap' | 'splash' | 'stop' | 'resolved'

type BurstStyle = { drops: number; lines: number; distance: number; size: number; colors: string[] }

const CARAMEL = ['var(--caramel-300)', 'var(--caramel-500)', 'var(--caramel-600)']

const STYLES: Record<BurstKind, BurstStyle> = {
  tap: { drops: 5, lines: 0, distance: 40, size: 10, colors: CARAMEL },
  splash: { drops: 16, lines: 0, distance: 135, size: 19, colors: CARAMEL },
  stop: { drops: 12, lines: 14, distance: 130, size: 15, colors: ['var(--stop)', 'var(--caramel-300)', 'var(--stop-dark)'] },
  resolved: {
    drops: 28,
    lines: 0,
    distance: 170,
    size: 16,
    colors: ['var(--continue)', 'var(--caramel-300)', 'var(--oracle)', 'var(--caramel-500)'],
  },
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

const between = (low: number, high: number) => low + Math.random() * (high - low)

/** Throw drops and impact lines from a point of the viewport. The elements remove themselves. */
export function burst(x: number, y: number, kind: BurstKind): void {
  if (prefersReducedMotion() || typeof Element.prototype.animate !== 'function') return
  const { drops, lines, distance, size, colors } = STYLES[kind]
  const layer = document.createElement('div')
  layer.className = 'fx-layer'
  layer.setAttribute('aria-hidden', 'true')
  layer.style.left = `${x}px`
  layer.style.top = `${y}px`
  const animations: Animation[] = []

  const add = (className: string, width: number, height: number, frames: Keyframe[], duration: number, index: number) => {
    const part = document.createElement('span')
    part.className = className
    part.style.width = `${width}px`
    part.style.height = `${height}px`
    part.style.background = colors[index % colors.length]
    layer.append(part)
    animations.push(part.animate(frames, { duration, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)', fill: 'forwards' }))
  }

  for (let i = 0; i < drops; i++) {
    const angle = (2 * Math.PI * (i + Math.random())) / drops
    const reach = distance * between(0.5, 1)
    const [dx, dy] = [Math.cos(angle) * reach, Math.sin(angle) * reach]
    const width = size * between(0.6, 1.2)
    add(
      'fx-drop',
      width,
      width * 1.25,
      [
        { transform: 'translate(-50%, -50%) scale(0.4)' },
        { transform: `translate(${dx}px, ${dy - distance * 0.25}px) scale(1)`, offset: 0.45 },
        { transform: `translate(${dx * 1.15}px, ${dy + distance * 0.55}px) scale(0)` }, // Falls at the end.
      ],
      between(520, 820),
      i,
    )
  }
  for (let i = 0; i < lines; i++) {
    const turn = `rotate(${(360 * i) / lines}deg)`
    add(
      'fx-line',
      distance * between(0.3, 0.55),
      7,
      [
        { transform: `${turn} translateX(${distance * 0.35}px) scaleX(0.2)` },
        { transform: `${turn} translateX(${distance * 0.7}px) scaleX(1)`, offset: 0.4 },
        { transform: `${turn} translateX(${distance * 1.2}px) scaleX(0)` },
      ],
      420,
      i,
    )
  }

  document.body.append(layer)
  void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => layer.remove())
}

/** Burst from the middle of an element, when it is on screen. */
export function burstFrom(element: Element, kind: BurstKind): void {
  const box = element.getBoundingClientRect()
  const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
  if (x >= 0 && x <= window.innerWidth && y >= 0 && y <= window.innerHeight) burst(x, y, kind)
}

/** A few drops at every click on a button or a navigation link. Main buttons splash more. */
export function tapEffect(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target.closest('button, .button, .site-nav a, .site-logo') : null
  if (!target || target.hasAttribute('data-no-tap')) return
  const kind = target.classList.contains('button-primary') ? 'splash' : 'tap'
  // A click from the keyboard has no position.
  if (event.detail === 0) burstFrom(target, kind)
  else burst(event.clientX, event.clientY, kind)
}
