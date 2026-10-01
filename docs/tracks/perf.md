# Perf track (M6 performance pass)

PLAN pillar 4 (60 fps at 1080p on a mid-range GPU, adaptive resolution), §9 (the perf scenario), §10 (shader cost).
What was measured, what changed, the numbers, and what is left.

## Verdict

- **GPU: already inside budget before the pass.** Measured the steady way (after the driver has settled, medians),
  the heaviest frame the perf scenario makes costs about **2.5–3.5 ms of GPU time at 1920×1080** on this machine
  (RTX 3070 Laptop through WSL's d3d12 Mesa driver). The aim was ≤ 12 ms, and it was met from the start. On a
  quiet machine, the final build measured **1.85 ms of GPU**, 3.0 ms a frame back to back and ~5 ms one at a time
  (golden hour and night alike).
- The lead's baseline (25.6 ms a frame at 1080p) timed a single frame waited for with `readPixels`, shortly after
  load. Under WSL that includes a fixed round trip of about 5–10 ms (the calm courtyard costs 1.4 ms of GPU but
  10–13 ms waited for one at a time), and several seconds during which the driver re-optimises freshly built
  programs.
- **Live loop:** at 1080p with the full stress load and the adaptive resolution running, the game holds **60 fps**
  on a 60 Hz cap (night: p50 16.7 ms, p95 16.8 ms, worst 33 ms) with ~1.6 ms of JS a frame. Uncapped it runs at
  ~120 fps (p50 7.6–8.6 ms) when the machine is quiet.
- What costs frame time here is the browser's GPU process (it translates GL through ANGLE → Mesa → D3D12 → WSL on
  the CPU) and the other programs sharing the 4 CPUs and the GPU. The pass therefore:
  - made the adaptive resolution robust (it used to blur the game on every stall);
  - added a graphics quality setting;
  - removed per-frame garbage and a forced layout;
  - removed the GPU work that was pure waste, proving it pixel-identical.

## Tools (all in `tools/scenarios/perf*.ts`; run with `SHOT_QUERY="bots=2v3&ai=1"` to skip a reload)

| Scenario / tool | What |
| --- | --- |
| `perf` | PLAN §9: the staged 3 v 3 (smoke, an HE, the player firing), fog on, topped up to 16 shadowed lights and ~3,000 particles (`__scrim.ext.perf.stress`), golden hour and night, 720p and 1080p, render scale 1. It also measures the calm courtyard. Reports GPU per pass (medians), frames back to back, one at a time, and CPU per frame. Options: `PERF_QUICK`, `PERF_DETAIL` (every entity draw timed), `PERF_NOCULL`, `PERF_REPORT=<file>` |
| `perf-lab` | A/B experiments in one GPU session, alternating rounds, medians: `PERF_LAB='[{name,a,b}]'` (page-JS snippets, e.g. `__scrim.ext.perf.sceneVariant([[find, replace]])` or `renderer.skipEntities`) |
| `perf-live` | The real-time loop at 1080p: frame intervals, JS per frame, GPU passes, stalls and the slow WebGL calls behind them. Options: `SHOT_LIVE=1`, `SHOT_UNCAPPED=1`, `PERF_ADAPT=1` (adaptive resolution left running), `PERF_SETTLE`, `PERF_TIMES` |
| `perf-profile` | A CPU profile of the live loop (Chrome DevTools protocol), top functions by self and total time, named by source module |
| `perf-cpu` | The staged fight stepped at 60 fps with each frame waited for (JS alone, no GL blocking): ms per frame, CPU profile, allocation profile (KB per frame by function) |
| `perf-quality` | Each quality preset clicked in the settings menu, its budgets checked in the game, the fight benched at its ceiling |
| `tools/perf-diff.ts` | Before / after pixel diff of two shot directories (mean, PSNR, share over a threshold, max) |

Measuring here: three agents share 4 CPUs and the GPU, so frame times swing ±50 % between runs. Use medians and
alternate A/B rounds, and wait until no other `chrome --type=gpu-process` is running. Treat the `entities` timer
with caution: on this driver it sometimes absorbs neighbouring work (0.2 ms one run, 2.8 ms the next for the same
frame). For entity costs, use the lab's `skipEntities` A/B instead.

## Before / after

**Before** = `8011251` (the instrumentation commit, the state the pass started from). **After** = this branch.
Both builds carried the same measurement tooling and ran alternately, two rounds each. After also contains other
tracks' work merged meanwhile (props now cast shadows from lamps, flashes and flashlights; sound pings), which adds
work. GPU values are medians in ms.

Staged fight, 1920×1080, golden hour (16 lights, ~2,700 particles, 54 entities):

| | GPU total | occlusion | decals | scene | entities | lit | glow | shock | bloom | composite | back to back | one at a time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| before, round 1 | 6.73 | 0.02 | 0.00 | 1.07 | 2.84 | 0.31 | 0.02 | 0.01 | 0.09 | 0.09 | 13.90 | 17.1 |
| after, round 1 | 3.81 | 0.02 | 0.00 | 1.06 | 0.67 | 0.30 | 0.01 | 0.01 | 0.09 | 0.09 | 9.30 | 16.3 |
| before, round 2 | 2.75 | 0.02 | 0.00 | 1.05 | 0.29 | 0.30 | 0.01 | 0.01 | 0.08 | 0.09 | 5.75 | 12.3 |
| after, round 2 | 2.93 | 0.02 | 0.00 | 1.05 | 0.25 | 0.30 | 0.01 | 0.01 | 0.08 | 0.09 | 6.40 | 9.2 |

Per resolution, GPU total median (back to back), in ms:

| Frame | before, 720p | after, 720p | before, 1080p | after, 1080p |
| --- | --- | --- | --- | --- |
| calm courtyard | 3.03 (6.50) | 1.07 (3.35) | 2.49 (6.50) | 1.35 (3.95) |
| fight, golden hour | 2.75 (6.15) | 2.99 (5.72) | 2.75 (5.75) | 2.93 (6.40) |
| fight, night | 2.24 (4.05) | 2.65 (5.05) | 3.19 (6.35) | 2.44 (5.08) |

These are round 2, the quieter one. Pass by pass at 1080p (fight, night, after): scene 1.04, entities 0.24, lit
0.27, bloom 0.08, composite 0.09, the rest ≤ 0.03.

The pixel-bound passes (scene, lit particles, bloom, composite) did not change: the only shader change is
pixel-identical by design. The GPU differences between rounds are the machine's noise.

**Pixel proof:**

| Frames compared | Result |
| --- | --- |
| before / after the soldier-shadow change | max difference 0 on all six |
| culled / `PERF_NOCULL` | max difference 0 on all six |
| main / this branch after the last merge | max difference 0 on all six |

`bun tools/perf-diff.ts <dirA> <dirB>` compares the perf scenario's six frames (HUD hidden).

**Where the scene's ~1.1 ms goes** (lab, 1080p golden fight):

| Part | Cost |
| --- | --- |
| sun shadow march | ≈ 0.30 ms |
| 16 shadowed point lights | ≈ 0.34 ms |
| sun steps 10 → 6 | saves ≈ 0.05 ms (not worth a quality knob) |
| fog of war | ≈ 0 ms |
| decals | ≈ 0.03 ms |
| ray cast, materials, AO | the rest |

**CPU / JS** (the staged fight, the player firing, each frame waited for):

| | before | after |
| --- | --- | --- |
| JS per frame (median, the perf scenario's `cpu()`) | 2.9 / 1.9 ms | 1.6 / 1.3 ms |
| allocations (sampled, perf-cpu, two rounds) | 224.7 / 222.7 KB a frame | 136.5 / 136.1 KB a frame (−39 %) |

Sequential runs earlier in the session showed the same trend: 2.8–2.9 ms → 1.3 ms median. JS times swing with
the machine's load; the allocation figures do not. The removed forced layout (renderer and input read
`clientWidth` every frame) was 0.5–0.7 ms of JS a frame. In live play the browser still lays out the HUD once a
frame, after the JS.

**Quality presets** (perf-quality, fight at golden hour, at each preset's ceiling):

| Preset | Resolution | scene | lit | bloom |
| --- | --- | --- | --- | --- |
| low | 1344×756 | 0.49 ms | 0.17 ms | 0.05 ms |
| medium | 1632×918 | 0.74 ms | 0.24 ms | 0.07 ms |
| high | 1920×1080 | 1.19 ms | 0.30 ms | 0.09 ms |

## What changed

- **Instrumentation** (`render/gpu-timer.ts`, `client/perf-debug.ts`, `client/systems/perf-stress.ts`):
  - per-pass `EXT_disjoint_timer_query_webgl2`, off and free unless asked;
  - means, medians and min, and a detailed per-entity mode;
  - `__scrim.ext.perf`: `gpu`, `timings`, `reset`, `settle`, `bench`, `latency`, `throughput`, `cpu`, `stress`,
    `sceneVariant`, `info`.
  - The ui track's stats card reads `gpu` / `timings` / `reset` (`ui/gpu-readout.ts`); keep those stable.
- **Entity culling** (`render/entity-list.ts`): quads whose projected bounding circle misses the view are not
  drawn (off-screen dummies, racks, lamps), with a stable order and no allocation. Pixel-identical: `PERF_NOCULL`
  frames match exactly (tested geometry in `tests/perf-entities.test.ts`).
- **Soldier shadow** (`glsl/entity-soldier-shadow.ts`): the floor's sun march ran on every pixel of the long
  golden-hour shadow quad for the team ring's paint. It now runs once, only where a shadow or the ring shows.
  Pixel-identical (perf frames, max difference 0).
- **Adaptive resolution** (`client/perf.ts`, `tests/perf-adaptive.test.ts`):
  - It judges a second of frames at a time on the mean without the slowest 15 %. Before, one 120 ms frame cost
    0.2 of scale and a minute to win back.
  - It drops above 24 ms and raises below 17.5 ms; under 10 fps it drops 0.2 in one go.
  - A failed raise is undone and the next try waits twice as long (10–160 s).
  - A drop that does not make frames ≥ 5 % faster is undone and drops pause 30–300 s. When frames are not slow for
    their pixels (CPU, driver, another program), a lower resolution only blurs.
  - `maxScale` is the quality ceiling.
  - Checked live: at 60 Hz it stayed at 1.0 through the stalls above.
- **Graphics quality** (`client/quality.ts`, `settings.graphicsQuality`, the settings menu's Graphics › Quality,
  remembered). Presets (low / medium / high; high = the game as designed, the default):

  | Budget | low | medium | high |
  | --- | --- | --- | --- |
  | resolution ceiling | 0.7 | 0.85 | 1 |
  | lights | 8 | 12 | 16 |
  | glow particles | 2,500 | 4,000 | 6,000 |
  | lit particles | 1,200 | 2,000 | 3,000 |
  | bloom levels | 4 | 5 | 6 |

  Applied through `AdaptiveResolution.maxScale`, `FrameBuilder.lightBudget`, `Particles.budget` and
  `Renderer.bloomLevels`.
- **CPU**:
  - `core/element-size.ts`: sizes measured only after a resize.
  - props: no array literals or new bounds / casters per prop per frame.
  - sky refilled in place; `darkness()` cached per hour.
  - IK in scalars; `norm` fallback constant; `sqrt` for `Math.hypot` in the rig and per particle.
  - The light cull no longer filters into a new array.
  - Indexed loops in the draw path.

## Stalls (what the live loop showed)

- **Load-time stalls.** In the first ~20 s after load there are stalls of 1–3 s. The blocked calls are ordinary
  async GL commands (the command buffer is full), not a program's first use: the WSL d3d12 driver is re-optimising
  the programs in the background (`settle()` exists for this). After a 25 s settle they are gone.
- **Contention stalls.** Stalls of 50–500 ms remain and follow CPU contention from other processes.
- Neither is load: the adaptive resolution now ignores both.

## Edits outside this track (M6 lead)

| Track | Files |
| --- | --- |
| world+light | `client/systems/props.ts`, `client/world-props.ts` (`casterFor(p, sway, out?)`), `client/sky.ts` (`skyAt` in place, `darkness` cache, `sunElevation`), `client/systems/map-lights.ts` |
| soldier | `client/rig/ik.ts`, `client/rig/vec.ts`, `render/glsl/entity-soldier-shadow.ts` |
| effects | `client/particles.ts` (`budget`, sqrt) |
| ui | `ui/menus.ts` (Graphics group), `ui/prefs.ts` (`CHOICE_PREFS`), `tests/ui-prefs.test.ts`; `core/input.ts` (`viewWidth` / `viewHeight` cached) |
| lead | `client/settings.ts` (appended `graphicsQuality`), `client/game.ts`, `client/frame-builder.ts`, `client/perf.ts`, `render/renderer.ts`, `docs/ARCHITECTURE.md` |

## Open

- **ui:**
  - The radar is the biggest single JS item left (~0.35–0.4 ms a frame: `drawRadar`, `castSight`, `drawSight`);
    redrawing it at 30 Hz would halve that.
  - The HUD's DOM changes cost a style / layout pass each frame; transforms instead of layout properties would
    keep it cheap.
- **soldier:** the rig still builds immutable vectors (`rig.ts` update, `inFrame`, `add`, `v3`: ~20 KB a frame
  for six soldiers). The next step is still a reused pose with out-param helpers (see soldier.md).
- **Harness:** under WSL a frame waited for one at a time carries a fixed 5–10 ms round trip. Compare GPU medians
  and frames back to back, not single-frame latency.
- **Not measured:** a genuinely mid-range or integrated GPU. At the measured fill costs a GPU a third as fast
  stays under ~10 ms at 1080p, and the adaptive resolution and the quality presets cover weaker ones.
