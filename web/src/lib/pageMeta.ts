import { useEffect } from 'react'

type PageMeta = { title: string; description: string }

/** The first entry is also in index.html, for visitors and link previews that do not run JavaScript. */
export const PAGE_META: Record<string, PageMeta> = {
  '/': {
    title: 'CARAMeL · Stop an agent run before it burns your tokens',
    description:
      'Interactive demo of CARAMeL, a runtime monitor for LLM coding agents. It stops runs that are predicted to be expensive and not likely enough to succeed.',
  },
  '/how-it-works': {
    title: 'How it works · CARAMeL',
    description: 'Walk through one real decision of the CARAMeL monitor, from the agent log to the value rule.',
  },
  '/replay': {
    title: 'Run Replay · CARAMeL',
    description: 'Play a recorded agent run step by step and see where each rule would stop it.',
  },
  '/explorer': {
    title: 'Trade-off Explorer · CARAMeL',
    description: 'Pick a recall target and compare the tokens that each stop rule saves at the same recall.',
  },
  '/live': {
    title: 'Live monitor · CARAMeL',
    description: 'Follow a real agent run on this computer while CARAMeL monitors it.',
  },
}

export function usePageMeta(pathname: string): void {
  useEffect(() => {
    const { title, description } = PAGE_META[pathname] ?? PAGE_META['/']
    document.title = title
    document.querySelector('meta[name="description"]')?.setAttribute('content', description)
  }, [pathname])
}
