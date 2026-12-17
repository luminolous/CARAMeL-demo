# CARAMeL demo

**Stop an agent run before it burns your tokens.** An interactive demo of CARAMeL, *Cost-Aware Early Stopping for Runtime Monitoring of LLM Agents*.

**[Open the live site](https://luminolous.github.io/CARAMeL-demo/)** · [Research code and results](https://github.com/luminolous/CARAMeL)

![Comic poster: the CARAMeL mascot watches an agent run and stops it when the expected value is too low](docs/assets/poster.jpg)

## What the demo shows

| Page | What you can do |
|---|---|
| **Summary** | See the main result and its limits |
| **How it works** | Walk through one real decision, stage by stage |
| **Run Replay** | Play a recorded agent run and see the step where each rule stops it |
| **Trade-off Explorer** | Pick a recall target and compare the tokens each rule saves |

## How CARAMeL works

![Pipeline: agent log, prefix features, remaining-cost head, success head, value rule](docs/assets/pipeline.png)

1. **Watch.** From step 3 on, CARAMeL reads the log so far: commands, outputs and token counts. It needs no access to the LLM itself.
2. **Predict.** One model predicts ĉ, the tokens still to come. Another predicts p', the chance that the run resolves the task.
3. **Decide.** The value rule stops the run when p' / ĉ < τ. The threshold τ is set on runs of other agents.

## Key results

Measured on recorded runs of 12 LLMs on SWE-bench Verified (6,000 runs, 5,983 evaluated). The test agents and tasks were never in the training data. *Recall* is the share of successful runs that a rule does not stop.

- **At the same recall (0.90), the value rule saves 4.6 percentage points more tokens than a threshold on p' alone** (95% CI [2.5, 6.7]): 23.6% against 19.0%.
- At the same recall of 0.95, the gap is 3.1 points (95% CI [1.1, 5.0]).

### Limits

- About half of the stopped runs would have succeeded.
- On a costly agent (DeepSeek V3.2), recall falls to 0.640 at a target of 0.90.
- CARAMeL stops expensive runs early. It does not detect deviant behaviour.
- The results cover one benchmark and one agent scaffold.

## Run it locally

The site needs [Node.js](https://nodejs.org/) (current LTS):

```bash
cd web
npm ci
npm run dev
```

`npm run build`, `npm run lint` and `npm run test` run the checks. Every push to `main` deploys the site with [GitHub Actions](.github/workflows/pages.yml).

The JSON files in `web/public/data/` are already in this repository. Rebuilding them needs [uv](https://docs.astral.sh/uv/) and the research data, which is not public in full. Set the paths in `.env` (see `.env.example`), then run:

```bash
uv run python scripts/export_demo_data.py
uv run pytest
```

### Live mode

The live mode runs a real mini-SWE-agent on a SWE-bench task on your own machine and monitors it step by step. In *shadow* mode the monitor only shows when it would stop. In *enforce* mode it stops the run. It is not part of the public site, and it needs the trained models, which are not public.

On Windows it runs inside WSL (`Ubuntu-24.04`) and needs Docker, uv and a Gemini API key (`GEMINI_API_KEY` in `.env`; the free tier is enough). Start the backend, then the site in a second terminal:

```powershell
.\scripts\live.ps1
```

```powershell
npm --prefix web run dev
```

Then open `http://localhost:5173/#/live`. The agent is outside the 12 agents of the study, so the measured results above do not apply to live runs.

## Data

The site replays recorded runs. It shows short snippets of commands and outputs only. The full trajectories, the processed data and the trained models are not included here.

## Licence

The code is released under the [MIT License](LICENSE).
