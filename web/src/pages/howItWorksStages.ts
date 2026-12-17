import type { Tone } from '../components/tone.ts'
import { formatCount, formatPp } from '../lib/format.ts'
import type { Summary } from '../lib/types.ts'
import type { WalkthroughExample } from '../lib/walkthrough.ts'

export type Part = 'run' | 'offline'

/** Colour of a value in the example panel. */
export type ValueColour = 'plain' | 'command' | 'features' | 'cost' | 'success' | 'stop'

export type ExampleRow = { label: string; value: string; colour?: ValueColour }

export type Stage = {
  part: Part
  short: string
  title: string
  tone: Tone
  what: string
  input: string | ((summary: Summary) => string)
  output: string
  note: string | ((summary: Summary) => string)
  example: (e: WalkthroughExample) => { title: string; rows: ExampleRow[]; formula: string }
}

export const STAGES: Stage[] = [
  {
    part: 'run',
    short: 'Agent step',
    title: 'The agent takes one step',
    tone: 'caramel',
    what: "The LLM writes a bash command, often with a short thought. The command runs in the task's container and the output goes back to the model.",
    input: 'Task description and all earlier steps',
    output: 'Command, output, return code, tokens used',
    note: 'The monitor starts deciding from step 3, so it always has a short history to read.',
    example: (e) => ({
      title: `${e.agent} · step ${e.k}`,
      rows: [
        { label: 'command', value: e.command, colour: 'command' },
        { label: 'return code', value: e.returnCode },
        { label: 'input tokens', value: e.tokensIn },
        { label: 'output tokens', value: e.tokensOut },
      ],
      formula: `step ${e.k} logged → the monitor reads it`,
    }),
  },
  {
    part: 'run',
    short: 'Prefix features',
    title: 'Turn the run so far into numbers',
    tone: 'features',
    what: 'From steps 1 to k, the monitor counts what the agent has done and what it has spent. Behaviour features (beh_) and cost features (cost_) form one row.',
    input: 'Log of steps 1 … k',
    output: 'One feature row for step k',
    note: 'Task text is left out on purpose: with it, the model memorised the tasks and did worse on tasks it had not seen.',
    example: (e) => ({
      title: `some features at step ${e.k}`,
      rows: e.features.map((f) => ({
        label: `${f.group} ${f.label}`,
        value: f.value,
        colour: f.group === 'beh_' ? 'features' : 'stop',
      })),
      formula: `x(${e.k}) = [beh_…, cost_…]`,
    }),
  },
  {
    part: 'run',
    short: 'Remaining cost\u00a0ĉ',
    title: 'Predict the tokens still to come',
    tone: 'cost',
    what: 'A LightGBM model predicts how many more tokens this run will use, as a multiple of the tokens used so far. Multiplying back gives ĉ.',
    input: 'Feature row of step k',
    output: 'ĉ, the predicted remaining tokens',
    note: (summary) =>
      `This head is the main source of the gain. A rule that uses ĉ alone comes within ${formatPp(summary.headline.d_minus_cost_only_matched_090.value_pp).replace('+', '')} of the full rule, at the same recall 0.90.`,
    example: (e) => ({
      title: 'remaining-cost head',
      rows: [
        { label: 'tokens used so far', value: e.used },
        { label: 'predicted multiple', value: e.multiple, colour: 'cost' },
        { label: 'ĉ', value: e.cHat, colour: 'cost' },
        { label: 'actual remaining tokens, known only afterwards', value: e.actualRemaining },
      ],
      formula: `ĉ = ${e.costFormula}`,
    }),
  },
  {
    part: 'run',
    short: "Success\u00a0p'",
    title: 'Predict the chance of success',
    tone: 'success',
    what: 'A second LightGBM model predicts the chance that this run will resolve the task. It reads the same features plus ĉ.',
    input: 'Feature row of step k, and ĉ',
    output: "p', the chance of success",
    note: "During training, ĉ is cross-fitted by task, so p' never learns from a ĉ that saw its own answer.",
    example: (e) => ({
      title: 'success head',
      rows: [
        { label: 'features', value: `x(${e.k})` },
        { label: 'ĉ as input', value: e.cHat, colour: 'cost' },
        { label: "p'", value: e.pPrime, colour: 'success' },
      ],
      formula: `p' = ${e.pPrime}`,
    }),
  },
  {
    part: 'run',
    short: 'Value rule',
    title: 'Weigh success against cost',
    tone: 'stop',
    what: 'The value of continuing is the chance of success per token still to spend. If it falls below τ, the rule stops the run.',
    input: "p', ĉ and τ",
    output: 'Stop or continue',
    note: "The threshold rule (b) stops only when p' itself is low. In this example p' is still above that threshold, but the run is predicted to be expensive.",
    example: (e) => ({
      title: 'value rule',
      rows: [
        { label: "p'", value: e.pPrime, colour: 'success' },
        { label: 'ĉ', value: e.cHat, colour: 'cost' },
        { label: 'τ, from calibration', value: e.tau, colour: 'stop' },
        { label: "threshold of rule (b) on p'", value: e.tauB },
      ],
      formula: e.ruleFormula,
    }),
  },
  {
    part: 'run',
    short: 'Decision',
    title: 'Stop, or go to step k + 1',
    tone: 'continue',
    what: 'If the rule says stop, the run ends here and its remaining tokens are not spent. Otherwise the agent takes the next step and everything repeats.',
    input: 'Stop or continue',
    output: 'Run stopped, or step k + 1',
    note: 'The price: about half of the stopped runs would have succeeded. τ is set so that, on calibration runs, 90% of successful runs are never stopped.',
    example: (e) => ({
      title: 'outcome of this run',
      rows: [
        { label: 'value rule stops at', value: `step ${e.k} of ${e.T}`, colour: 'stop' },
        { label: 'outcome of the full recorded run', value: e.outcome },
        { label: `tokens after step ${e.k}`, value: `${e.actualRemaining} saved`, colour: 'features' },
      ],
      formula: `stop → save the rest · continue → step ${e.k + 1}`,
    }),
  },
  {
    part: 'offline',
    short: 'Hold out',
    title: 'Hide one agent',
    tone: 'neutral',
    what: 'Each fold hides one agent. In the main protocol the test tasks are hidden too, so the monitor meets a new agent on new tasks.',
    input: (summary) => `${formatCount(summary.dataset.runs)} runs of ${summary.dataset.agents} agents`,
    output: 'Train, calibration and test runs',
    note: 'Unseen-task protocol (main): 60 folds. Seen-task protocol: 12 folds, one per agent.',
    example: (e) => ({
      title: 'the fold of this run',
      rows: [
        { label: 'fold', value: e.foldId, colour: 'command' },
        { label: 'test agent', value: e.testAgent },
        { label: 'train and calibration', value: '11 other agents' },
        { label: 'test tasks', value: `group ${e.taskGroup}, not in train or calibration` },
      ],
      formula: 'fold = (hidden agent, hidden task group)',
    }),
  },
  {
    part: 'offline',
    short: 'Train heads',
    title: 'Train both heads on other agents',
    tone: 'cost',
    what: 'The remaining-cost head and the success head are trained on the steps of the training runs. The test agent never appears here.',
    input: 'Training runs of other agents',
    output: 'Two LightGBM models',
    note: 'ĉ is cross-fitted by task before it becomes an input of the success head.',
    example: (e) => ({
      title: `training for fold ${e.foldId}`,
      rows: [
        { label: 'rows', value: 'one per step' },
        { label: 'target of the cost head', value: 'remaining ÷ used tokens (log)', colour: 'cost' },
        { label: 'target of the success head', value: 'run resolved?', colour: 'success' },
      ],
      formula: "fit ĉ from x, then p' from (x, ĉ)",
    }),
  },
  {
    part: 'offline',
    short: 'Calibrate τ',
    title: 'Pick τ on calibration runs',
    tone: 'stop',
    what: "For each successful calibration run, find its lowest p' / ĉ. τ is the weighted quantile of these values that keeps the target share of runs from ever being stopped.",
    input: 'Successful calibration runs of other agents',
    output: 'τ for target recall 0.90 or 0.95',
    note: 'Recall on a new agent can miss the target. On a costly agent, successful runs look expensive too, so more of them get stopped.',
    example: (e) => ({
      title: `calibration for fold ${e.foldId}`,
      rows: [
        { label: 'target recall', value: e.targetRecall },
        { label: 'from each successful run', value: "lowest p' / ĉ" },
        { label: 'τ', value: e.tau, colour: 'stop' },
      ],
      formula: `τ keeps ${Math.round(Number(e.targetRecall) * 100)}% of these runs going`,
    }),
  },
]
