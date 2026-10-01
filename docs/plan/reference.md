# Reference: budgets and glossary

> Part of the [Scrim plan](README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Shader builds: the budget that counts is the desktop app's (first frame in 2–3 s, about
18 s on the very first launch). The Chrome-on-Windows (FXC) figure is best effort: a cold first frame takes 56 s today.

---

## 8. Budgets and targets (initial; refine with measurements)

| Area | Target |
| --- | --- |
| Client frame | 60 fps at 1080p on a mid-range GPU (adaptive resolution allowed); JS ≤ 4 ms per frame; ≤ 50 KB garbage per frame |
| Shader builds | Cold first frame on Chrome/Windows (FXC) ≤ 30 s; no single program > 5 s; no blocking builds during play |
| Sim (server), 64 Hz | Strike 5v5: ≤ 2 ms per tick. Lanes (6 heroes, 60 creeps): ≤ 4 ms. Battle royale (64 players): ≤ 8 ms. Budget is 15.6 ms. |
| Bots | ≤ 0.05 ms per bot per tick average; worst tick ≤ 5 ms with 32 bots |
| Network | Strike: ≤ 64 kbit/s down per client at 32 Hz snapshots. Battle royale: ≤ 128 kbit/s. Input up ≤ 16 kbit/s. |
| Latency | Playable at 150 ms RTT with 2% loss: lag compensation capped at 200 ms; interpolation 60–100 ms |
| Memory | Client GPU ≤ 1 GB on big maps (chunk streaming); no unbounded growth over a 2 h session |

## Appendix B — Glossary

| Term | Meaning |
| --- | --- |
| **Scrim** | The platform's name (formerly Echo Strike). In gamer slang, a practice match. |
| **Tick** | One 1/64 s step of the simulation |
| **Command** | One soldier's input for one tick (move, aim, buttons/actions, slot, target) |
| **SimAction** | A tick-stamped, logged non-movement input: sandbox, admin, buy, rules change… (M3.1) |
| **Sim / SimState** | The deterministic simulation, and its plain-data state |
| **Entity kind** | A registered type of world object (projectile, area, mine, vehicle, unit…) with its step, phase, shape and damage response |
| **Registry / content set** | A frozen, validated set of definitions by id. A content set is all of a match's registries, built from its packages. |
| **Package** | A game or feature bundle with a manifest: rules, content, maps, bots, HUD, input map, looks |
| **Kit** | An optional engine-level gameplay module packages build on (economy, rounds, abilities…) |
| **Perception service** | The single implementation of "who can see or hear what", used by everything |
| **2.5D line rule** | A solid tile blocks a line only where the line passes below its top |
| **Fog of war** | Not drawing (or, online, not even sending) what the local player can't perceive |
| **Team sight / sightings** | What a team currently sees, and where enemies were last seen (the radar) |
| **Interest management** | Server-side filtering of what each client receives |
| **Snapshot / delta compression** | Periodic world state sent to clients, encoded relative to the last state the client acknowledged |
| **Prediction / reconciliation** | The client simulates its own soldier ahead of the server, then corrects to authoritative state |
| **Lag compensation** | The server rewinds targets to the shooter's view time to judge a hit |
| **Listen server / dedicated server** | The host plays on the server / a headless server process |
| **Golden master** | Byte-exact recorded event logs of scripted sim runs (`tests/golden/`) that catch behaviour changes |
| **Shot harness** | `tools/shot.ts`: Playwright scenarios that drive the game and capture screenshots |
| **Look / model atlas** | Presentation data for a definition; parametric models packed into one texture and drawn by one GLSL loop |
| **ANGLE / FXC** | Chrome's GL-on-D3D layer, and Microsoft's HLSL compiler it uses on Windows (slow to compile) |
| **Brain** | A bot AI implementation registered by id; it turns a perception-filtered view into Commands |
