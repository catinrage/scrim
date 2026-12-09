# Scrim First-Party Games (`games/`)

Every game mode shipped with Scrim is a standalone scripted package built exclusively on the blank `"scripted"` engine runtime, the public **Scrim SDK (`"scrim"` v1.19 + `"scrim/std"`)**, and the sandboxed **Scrim Surface** HUD (`std/hud`).

> **SDK Documentation:** [https://catinrage.github.io/scrim/](https://catinrage.github.io/scrim/)

## Shipped Packages (11/11)

| Package | Description | Launch (Browser / CLI) |
| --- | --- | --- |
| [`tdm`](tdm/) | **Team Deathmatch** — Team score race to target eliminations or time limit. | `?game=tdm` · `--game=tdm` |
| [`dm`](dm/) | **Deathmatch** — Free-for-all combat with spread spawns and FFA leaderboard. | `?game=dm` · `--game=dm` |
| [`elimination`](elimination/) | **Elimination** — Last-team-standing round elimination. | `?game=elimination` · `--game=elimination` |
| [`sandbox`](sandbox/) | **Sandbox** — Open testing arena with `F1` sandbox panel, vehicles, and full arsenal. | `?game=sandbox` · `--game=sandbox` |
| [`ctf`](ctf/) | **Capture the Flag** — Scriptable 3D flags, carrier attachment, drop/return timers, and CTF bot AI. | `?game=ctf` · `--game=ctf` |
| [`beacon`](beacon/) | **Beacon** — Rotating king-of-the-hill beacon capture zones with contested tracking. | `?game=beacon` · `--game=beacon` |
| [`nightfall`](nightfall/) | **Nightfall** — Co-op wave survival against the Hollow with wave economy and Armory Buy Menu. | `?game=nightfall` · `--game=nightfall` |
| [`strike`](strike/) | **Strike** — Competitive bomb defusal (`de_`) with rounds, economy, Buy Menu (`B`), and A/B sites. | `?game=strike&map=dust-strike` · `--game=strike` |
| [`battle-royale`](battle-royale/) | **Battle Royale** — Free-for-all survival with shrinking storm zone and loot crates. | `?game=battle-royale` · `--game=battle-royale` |
| [`heist`](heist/) | **Heist** — Night stealth infiltration: vaults, extraction, alarms, and lighting mechanics. | `?game=heist` · `--game=heist` |
| [`basewar`](basewar/) | **Base War** — Team HQ siege with forward capture pads, income drip, and Buy Menu. | `?game=basewar` · `--game=basewar` |

## Building Your Own Game

Any folder matching the same `scrim.json` + `scripts/game.ts` (+ optional `ui/`, `data/`, `shaders/`) structure can be loaded via `--addon=path/to/your-game` or packaged with **Scrim Tools** into a `.scrimpack`.

- [Getting Started](https://catinrage.github.io/scrim/guide/getting-started)
- [Core SDK Reference (`scrim` v1.19)](https://catinrage.github.io/scrim/reference/scrim-sdk)
- [Standard Library Reference (`scrim/std`)](https://catinrage.github.io/scrim/reference/scrim-std)
- [Scrim Surface UI Reference (`window.ScrimUI`)](https://catinrage.github.io/scrim/reference/surface-api)
