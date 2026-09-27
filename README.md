# Echo Strike

A top-down tactical shooter in the spirit of CS2D, drawn the way Sonic Sense is drawn: the same overhead perspective
camera, walls rising in 3D, procedural materials and characters, real-time light and shadow, and cinematic
post-processing.

The first stage is a **sandbox prototype**; see [PLAN.md](PLAN.md). The code layout, contracts and file ownership are
in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Status: M0 (skeleton).** A sand yard with walls of three heights renders through the Sonic Sense camera; a
placeholder soldier (a disc) moves with WASD and faces the mouse, driven by a deterministic 64 Hz simulation.

## Run

```bash
bun install
bun run dev        # http://localhost:3000 (desktop browser with WebGL2)
```

| Input | Action |
| --- | --- |
| `W A S D` | Move (world-aligned) |
| Mouse | Aim: the soldier faces the cursor; the camera leans toward it |
| `Shift` | Walk (half speed, silent) |

The other bindings from PLAN §4 (fire, reload, slots, use, flashlight, panel…) are already read by the input layer
and reach the simulation as commands; the milestones give them something to do.

## Develop

```bash
bun test                 # unit tests (sim determinism, collision, loop, camera, render contracts, registries, conventions)
bun run typecheck        # tsc --noEmit
bun run build            # production bundle in dist/
bun tools/shot.ts basic /tmp/shots   # headless screenshots: basic, walls, move, live, custom (+ each track's own)
```

Scenarios live in `tools/scenarios/` (one file per track).

`bun tools/shot.ts custom <dir>` runs `SHOT_SCRIPT` (`js;; snap name;; wait ms;; …`) against `window.__echo`
(`debugStep`, `teleport`, `setAim`, `camera`, `restart`, `timeOfDay`, `dump`, `BUTTON`, `ext.<track>`…);
`SHOT_LIVE=1` uses the real-time loop.
Open the page with `?manual` to stop the clock (time only moves through `__echo.debugStep`).
