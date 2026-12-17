import type { ComponentProps, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import pipelineImage from '../assets/pipeline.png'
import posterImage from '../assets/poster.jpg'
import { ButtonLink } from '../components/Button.tsx'
import { Mascot } from '../components/Mascot.tsx'
import { Pill } from '../components/Pill.tsx'
import { SectionTitle } from '../components/SectionTitle.tsx'
import { StatCard } from '../components/StatCard.tsx'
import type { Tone } from '../components/tone.ts'
import { useSummary } from '../lib/data.ts'
import { formatCount, formatFraction, formatInterval, formatPp } from '../lib/format.ts'
import type { Summary } from '../lib/types.ts'
import './Home.css'

export function Home() {
  const summary = useSummary()
  const data = summary.status === 'ready' ? summary.data : null

  return (
    <>
      <Hero dataset={data?.dataset} />
      <section className="container home-stats" aria-label="Main results" aria-busy={summary.status === 'loading'}>
        {summary.status === 'error' ? (
          <p role="alert">The results could not be loaded. Reload the page to try again.</p>
        ) : (
          <Stats data={data} />
        )}
      </section>
      <Pipeline />
      <Story limits={data?.limits ?? []} />
    </>
  )
}

function Hero({ dataset }: { dataset?: Summary['dataset'] }) {
  return (
    <section className="container home-hero">
      <div className="home-hero-text">
        <Pill>RUNTIME MONITORING FOR LLM AGENTS</Pill>
        <h1>
          Stop an agent run <span className="home-accent">before</span> it burns your tokens.
        </h1>
        <p className="home-lead">
          CARAMeL reads each step of a coding agent&apos;s run, predicts the chance of success{' '}
          <b className="home-success">p&apos;</b> and the tokens still to come <b className="home-cost">ĉ</b>, and stops
          the run when <code className="home-rule">p&apos; / ĉ &lt; τ</code>.
        </p>
        <div className="home-actions">
          <ButtonLink to="/replay" variant="primary">
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 4 L20 12 L7 20 Z" fill="currentColor" />
            </svg>
            Watch a run replay
          </ButtonLink>
          <ButtonLink to="/how-it-works">How it works</ButtonLink>
        </div>
        <p className="home-data-line">
          SWE-bench Verified
          {dataset && ` · ${formatCount(dataset.agents)} agents · ${formatCount(dataset.runs)} runs`} · replay of
          recorded runs
        </p>
      </div>
      <div className="home-hero-art">
        <Mascot />
      </div>
    </section>
  )
}

/** The three cards keep their place while the data loads. */
function Stats({ data }: { data: Summary | null }) {
  const gain = data?.headline.d_minus_b_matched_090
  const costOnlyGap = data?.headline.d_minus_cost_only_matched_090
  const stopped = data?.stopped
  return (
    <>
      <StatCard label="More tokens saved" value={gain ? formatPp(gain.value_pp) : '…'}>
        {gain && (
          <>
            than a plain threshold on p&apos;, at the same recall 0.90. CI {formatInterval(gain.ci)}. Unseen agents and
            tasks. The trade-off: some good runs get cut too.
          </>
        )}
      </StatCard>
      <StatCard tone="cost" label="Where the gain comes from" value="ĉ">
        {costOnlyGap && (
          <>
            A rule that only uses the predicted remaining cost comes within{' '}
            {formatPp(costOnlyGap.value_pp).replace('+', '')} of the full value rule, at the same recall 0.90.
          </>
        )}
      </StatCard>
      <StatCard tone="stop" label="When it stops" value={stopped ? formatFraction(stopped.median_stop_frac_d) : '…'}>
        {stopped && (
          <>
            median position in the failing runs it stops, often before the agent edits a file. A threshold stops at{' '}
            {formatFraction(stopped.median_stop_frac_b)}.
          </>
        )}
      </StatCard>
    </>
  )
}

const STEPS: { tone: Tone; title: string; text: string }[] = [
  {
    tone: 'features',
    title: 'Watch.',
    text: 'Actions, errors, edits, tests and tokens from steps 1 … k. Black-box: only the log.',
  },
  {
    tone: 'cost',
    title: 'Predict.',
    text: "ĉ = tokens still to come, p' = chance of success given the prefix and ĉ.",
  },
  {
    tone: 'stop',
    title: 'Decide.',
    text: "Stop when p' / ĉ falls below τ, calibrated to keep 90% of successful runs going.",
  },
]

function Pipeline() {
  return (
    <section className="home-band">
      <div className="container">
        <div className="home-band-head">
          <SectionTitle title="How it works">
            After every step k ≥ 3, two LightGBM heads read only the run so far. Offline, each fold hides one agent: the
            heads train on the others, and τ comes from calibration runs of the others.
          </SectionTitle>
          <Link to="/how-it-works" className="home-walk-link">
            Walk through it step by step ›
          </Link>
        </div>
        <Figure
          className="home-pipeline"
          name="diagram"
          src={pipelineImage}
          width={2000}
          height={828}
          alt="CARAMeL pipeline. At run time, prefix features feed a remaining-cost head and a success head, then the value rule decides to continue or stop. Offline, one agent is held out, the heads train on other agents, and calibration runs of other agents set the threshold."
        />
        <ol className="home-steps">
          {STEPS.map((step, i) => (
            <Step key={step.title} number={i + 1} tone={step.tone}>
              <b>{step.title}</b> {step.text}
            </Step>
          ))}
        </ol>
      </div>
    </section>
  )
}

type FigureProps = ComponentProps<'img'> & { src: string; alt: string; name: string }

/** Wide image. On a small screen its text is too small to read, so a link opens it in full size. */
function Figure({ className, name, ...image }: FigureProps) {
  return (
    <figure className={`home-figure ${className}`}>
      <img loading="lazy" {...image} />
      <figcaption>
        <a href={image.src} target="_blank" rel="noreferrer">
          Open the {name} in full size
        </a>
      </figcaption>
    </figure>
  )
}

function Step({ number, tone, children }: { number: number; tone: Tone; children: ReactNode }) {
  return (
    <li>
      <span className={`home-step-number tone-${tone}`} aria-hidden="true">
        {number}
      </span>
      <p>{children}</p>
    </li>
  )
}

function Story({ limits }: { limits: string[] }) {
  return (
    <section className="container home-story">
      <div className="home-story-text">
        <SectionTitle title="The story in six panels">
          A quick comic of the method, from the agent that keeps running to the run that got cut too early.
        </SectionTitle>
        {limits.length > 0 && (
          <div className="home-limits">
            <h3>Honest limits</h3>
            <ul>
              {limits.map((limit) => (
                <li key={limit}>{limit}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <Figure
        className="home-poster"
        name="comic"
        src={posterImage}
        width={2000}
        height={1116}
        alt="Six-panel comic. 1: an agent keeps running and burns tokens. 2: CARAMeL watches the log so far. 3: it predicts the remaining cost and the chance of success. 4: the value rule weighs them and stops the run. 5: τ is calibrated on other agents. 6: it saves 4.6 percentage points more tokens than a plain success threshold at the same recall, and one good run says it would have made it."
      />
    </section>
  )
}
