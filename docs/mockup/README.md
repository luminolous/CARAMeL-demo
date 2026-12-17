# Design mockup

Approved visual design for the CARAMeL demo, made as a design canvas. Use it as the visual reference when building `web/`.

| Page | Source | Screenshot |
|---|---|---|
| Home / summary | `Main.dc.html` | `screens/home.png` |
| How it works | `Workflow.dc.html` | `screens/how-it-works.png` |
| Run Replay | `Replay.dc.html` | `screens/replay.png` |
| Trade-off Explorer | `Explorer.dc.html` | `screens/explorer.png` |
| Live (localhost) | `Live.dc.html` | `screens/live.png` |

## How to read the `.dc.html` files

- They are Design Component files for the design canvas. They do not run on their own: the `support.js` runtime they load is not included.
- The markup and inline styles inside `<x-dc>` are the visual reference: sizes, colours, spacing, borders, shadows, copy.
- `{{name}}` placeholders are filled by the `renderVals()` method in the `<script type="text/x-dc">` block at the end of each file. That block also shows the intended interaction logic (playback, toggles, stage rail).
- `<sc-for>` repeats a block for each item of a list; `<sc-if>` shows a block when a value is true.
- **All data in the mockup is illustrative** (per-step curves, features, log lines, the curve shape between recall 0.90 and 0.95). Real values come from `web/public/data/`.
- The screenshots were taken with fallback fonts in some places; the intended fonts are Fredoka, Nunito and JetBrains Mono.
- `screens/replay.png` shows the final controls (Play, speed, pause at stop). The caption in `screens/explorer.png` about a "mockup" curve does not apply to the real build: the curves come from the export.
