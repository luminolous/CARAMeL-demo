/** Types of the JSON files in public/data/. They mirror .agents/conventions/data-contract.md. */

export type Meta = { generated_at: string; source: string[]; scheme: string }

/** Confidence interval: [low, high]. */
export type Interval = [number, number]

export type HeadlineKey =
  | 'd_minus_b_matched_090'
  | 'd_minus_b_matched_095'
  | 'd_minus_b_area'
  | 'd_minus_cost_only_matched_090'
  | 'oracle_minus_d_matched_090'

export type Summary = {
  meta: Meta
  dataset: { agents: number; runs: number; steps: number; resolved_pct: number; runs_evaluated_p2: number }
  headline: Record<HeadlineKey, { value_pp: number; ci: Interval }>
  stopped: {
    median_stop_frac_d: number
    median_stop_frac_b: number
    no_edit_frac_d: number
    no_edit_frac_b: number
  }
  limits: string[]
}

export type CurveKey = 'a' | 'b' | 'c' | 'd' | 'cost_only' | 'budget_token' | 'budget_step' | 'ocost' | 'ocost_only'

export type Curves = { meta: Meta; recall_grid: number[]; curves: Record<CurveKey, number[]> }

export type TableRule = 'a' | 'b' | 'c' | 'd' | 'cost_only' | 'budget_token' | 'rule_based' | 'ocost'
export type Target = 0.9 | 0.95
export type Calibration = 'other_agents' | 'test_agent_10' | 'test_agent_25'

export type DeployableRow = {
  target: Target
  calibration: Calibration
  rule: TableRule
  savings_pct: number
  savings_ci: Interval
  recall: number
  lowest_agent: { agent_id: string; recall: number }
}

export type DeployableGap = {
  target: Target
  calibration: Calibration
  pair: [TableRule, TableRule]
  value_pp: number
  ci: Interval
}

export type AgentResult = { target: Target; rule: TableRule; agent_id: string; recall: number; savings_pct: number }

export type Deployable = {
  meta: Meta
  targets: Target[]
  calibrations: Calibration[]
  rows: DeployableRow[]
  gaps: DeployableGap[]
  per_agent: AgentResult[]
}

export type RunCase = 'only_value_rule_stops' | 'only_threshold_stops' | 'good_run_cut' | 'neither_stops' | 'both_stop'

export type RunIndexEntry = {
  id: string
  case: RunCase
  tag: string
  agent_id: string
  instance_id: string
  T: number
  file: string
}

export type RunIndex = { meta: Meta; runs: RunIndexEntry[] }

/** "n/a" before k_min, "stop" at the stop step, "stopped" after it. */
export type Decision = 'n/a' | 'continue' | 'stop' | 'stopped'

export type RunInfo = {
  run_id: string
  agent_id: string
  instance_id: string
  fold_id: string
  T: number
  label: 0 | 1
  exit_status: string
  rho: number
  k_min: number
  tau_d_per_mtok: number
  tau_b: number
  stop_step_d: number | null
  stop_step_b: number | null
  total_tokens_mtok: number
  tokens_after_stop_d_mtok: number
  budget_token_mtok: number
}

export type RunStep = {
  k: number
  p: number
  p_prime: number
  c_hat_mtok: number
  ratio_per_mtok: number
  used_mtok: number
  remaining_true_mtok: number
  tokens_in: number
  tokens_out: number
  rc: number | null
  obs_status: 'ok' | 'error' | 'empty' | 'timeout'
  error_type: string | null
  test_result: string | null
  is_write: boolean
  format_error: boolean
  timeout: boolean
  flags: { loop: 0 | 1; error_streak: 0 | 1; no_progress: 0 | 1 }
  features: Record<string, number | null>
  contrib_share: { behaviour: number; cost: number; c_hat: number }
  decision_d: Decision
  decision_b: Decision
  thought: string
  action: string
  obs: string
}

/** The part of a run that the charts, the inspector and the log need. Recorded and live runs both have it. */
export type MonitoredRun = {
  run: Pick<
    RunInfo,
    'T' | 'k_min' | 'tau_d_per_mtok' | 'tau_b' | 'stop_step_d' | 'stop_step_b' | 'budget_token_mtok'
  >
  feature_labels: Record<string, string>
  steps: MonitoredStep[]
}

export type MonitoredStep = Omit<RunStep, 'p' | 'flags' | 'decision_d' | 'decision_b' | 'remaining_true_mtok'> & {
  /** Null while nobody knows how long the run will be. */
  remaining_true_mtok: number | null
}

export type RunData = { meta: Meta; run: RunInfo; feature_labels: Record<string, string>; steps: RunStep[] }
