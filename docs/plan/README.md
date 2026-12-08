# Scrim — the plan

**Scrim is a base game: an engine, gameplay kits and tools, with many games built on it.** Today it is a top-down
tactical sandbox shooter (formerly Echo Strike). The goal is a general platform, not a Counter-Strike clone:
first-party games as packages ("Scrim: Strike", "Scrim: Heist"), and custom games on community servers (server
scripts, bot scripts, data packs), in the spirit of CS2D and SourceMod.

- **Owner:** decides direction and playtests. **Lead:** Claude, who keeps this folder; agents report and the lead
  updates it (agents never edit `docs/plan/`).
- **Source:** the platform plan of 2026-10-01 ([archive](archive/platform-plan-2026-10-01.md)), split into the files in
  §6 and revised the same day (D16–D20 below).
- Read this file and the one milestone file you were given. Nothing else is required reading.

## 1. What every game inherits

- the straight-down perspective camera;
- walls ray-cast through a tile height field, and the **2.5D line rule**: a solid blocks a line (bullet, sight, blast,
  light) only where the line passes below its top;
- real light and shadow, and a fog of war derived from them;
- sound made visible as rings (footsteps are heard, not drawn: D28);
- procedural materials, SDF-drawn characters, cinematic post-processing.

**Games:** Sandbox, Team Deathmatch, Deathmatch and Elimination (today's game) · **Capture the Flag** · **Beacon** (hold a moving light) · **Nightfall** (survive until dawn against the Hollow) · **Strike** (bomb defusal: rounds, economy, buy menu across Dust Strike & Harbor Strike) · **Battle Royale** (64-combatant survival on Riverbend 768 × 768 m) · **Heist** (no weapons: thieves against guards at night; light, darkness, cameras and noise are the mechanics) · custom games scripted by server operators (incl. Deadwatch, Wildcard, Shardfall, Doghouse, and `.scrimpack` packages with Scrim Surface UI). Parked: Lanes (a top-down shooter-MOBA), the tank.

**Non-goals:** first-person rendering; accounts, progression, matchmaking, monetization; mobile touch controls; untrusted native/arbitrary code downloaded to clients (client UI runs only inside the strict-CSP sandboxed Scrim Surface iframe).

## 2. Principles

1. **Server-authoritative.** The server's sim is the truth; single player runs through the same path as online play.
2. **The sim's only inputs are tick-stamped, logged inputs** (commands, actions, rule changes). Nothing pushes values
   into sim state from outside the tick. Everything is replayable.
3. **One rule, one implementation:** sight, hearing, darkness, roofs, movement, damage, inventory invariants, lifecycle
   resets. Bots, fog, effects, audio, UI, networking and scripts ask that one implementation.
4. **Data first.** Everything a game is made of is a definition in a registry; behaviour is looked up by kind, never by id.
5. **Packages, not patches.** The engine knows no specific game; dependencies point down (engine ← kits ← games).
6. **Fairness by construction.** Bots, scripts and players perceive through the same service; the server only sends a
   client what its player may know.
7. **Fail visible, degrade gracefully, fail closed** (the fog of war, permissions).
8. **Machine-enforced rules.** Invariants are tests, not prose.
9. **Data to clients, code on servers.**
10. **Keep the look.** It is the identity every game inherits, and it is never traded away for speed of delivery.

## 3. Decisions

| # | Decision |
| --- | --- |
| D1 | Networking: server-authoritative snapshots, client prediction of the local soldier, lag compensation, interest management. Not lockstep. *Confirmed by the network spike (2026-10-01), with one simplification: the client keeps a never-stepped `Sim` as its replica, so no client system is ported.* |
| D2 | Single player is an in-process listen server over a loopback transport: one code path. Hosting for friends is done from the desktop app (a browser tab cannot accept connections). |
| D3 | Top-down camera only. |
| D4 | Scripts: **TypeScript/JavaScript** (*owner, 2026-10-01*), in an isolated runtime on the server. The spike in M10 picks the runtime (candidate QuickJS-WASM), not the language. |
| D5 | Clients receive data only (definitions, maps, looks, sound recipes, HUD layouts), never code. |
| D6 | Transport: a `Transport` interface that offers reliable and unreliable delivery from day one. WebSocket first; datagrams at the start of networked play, not its end (the spike: at 2 % loss a reliable stream freezes about 190 ms). The desktop app can open a UDP socket; the browser keeps the WebSocket. |
| D7 | Determinism: bit-exact, **across engines** (revised by D18). State hashes are canonical. |
| D8 | Content is scoped per match (content sets built from packages), when packages arrive (M4). |
| D9 | Code layout `src/engine`, `src/kits`, `src/games`, `server/`: one scripted move, when the tree is quiet. |
| D10 | Lanes (MOBA): a prototype behind a go/no-go gate. Parked (D19). |
| D11 | Big maps: a chunked world, only if battle royale is confirmed. *Battle royale confirmed 2026-10-08 (D29): big worlds are under way.* |
| D12 | Reference games: **Heist** first (it proves the base is not bound to guns), then Strike (bomb defusal; the competitive game for networked play). *Revised 2026-10-01: the owner discarded a first Strike test.* |
| D13 | Bun is pinned exactly: 1.4.2. |
| D14 | Script trust, like SourceMod: the operator chooses and trusts the scripts; isolation is for robustness. |
| D15 | Name: Scrim, spelled so. Games are "Scrim: \<game\>"; the names **Strike** and **Heist** are confirmed (*owner, 2026-10-01*). Prefixes: `scrim`, `SCRIM_`, `__scrim`. |
| D16 | **Primary client: the desktop app** (Electron on ANGLE Vulkan). Budgets and checks target it first. The browser build stays supported, best effort: Chrome on Windows compiles shaders slowly through FXC. *Owner, 2026-10-01.* |
| D17 | **Game-first.** Games are built on today's code; kits and packages are extracted from working games. No kit without a game that needs it. |
| D18 | **Deterministic maths is mandatory in the sim** (`smath`): transcendental functions built from + − × ÷ √, so results match bit for bit in Bun (JavaScriptCore) and V8. Replays and the golden master become portable. The netcode never depends on it: it reconciles by state. |
| D19 | **Parked:** Lanes, battle royale, big worlds, the tank. No work, and no kits built for them, until the owner un-parks one. *Battle royale and big worlds un-parked by the owner on 2026-10-08 (D29); Lanes and the tank stay parked.* |
| D20 | **Light process:** a local merge gate (type check + the full suite on every merge), cheap checks by agents (§5), a nightly check on GitHub. |
| D21 | **Servers are self-hosted only, for now:** a dedicated server, or a game hosted from the desktop app; players connect by address. No official servers and no master server list yet. *Owner, 2026-10-01.* |
| D22 | **Competitive Strike has no sandbox tools;** they exist only in practice mode. *Owner, 2026-10-01.* |
| D24 | **The desktop app runs Chromium's GPU process without its sandbox on Windows** (`disable-gpu-sandbox`, with `use-angle=vulkan`). Measured 2026-10-02: inside the sandbox ANGLE's Vulkan swapchain cannot attach to the window, Chromium falls back to software compositing in silence, and the app presents at 24–30 fps with laggy DOM overlays and an idle GPU; without it, 165 fps on a 165 Hz panel and a first frame in 2–4 s. The page itself stays sandboxed and isolated. `desktop:check` fails on software compositing or a frame rate far under the refresh. Revisit before clients connect to strangers' servers (track S). *Lead; the owner can veto.* |
| D25 | **The main menu is the first screen** (*owner, 2026-10-02: "yes"*). A page opened without game options shows it; a URL that names a mode, a map or bots opens that match; `menu=0` forces the match. The menu's look (Tektur, the logo's gold, print on kit) is approved and carries the settings page, the console and the pause and results screens. |
| D26 | **The fog of war shows the player's own sight alone** (*owner, 2026-10-06*): enemies and allies are drawn only where the player's eyes see them; what teammates spot marks the radar, which also shows teammates (CS). The bots' shared team sight is unchanged. The visible world never grows with the window: any shape shows at most the 16:9 box at the current zoom. |
| D27 | **Low walls are crouch cover, as in CS** (*owner, 2026-10-06*): crouched heights sit under a low wall's top (eye 0.75 m, chest and muzzle 0.65 m, top 0.9 m, against 0.95 m), so a soldier crouched against one neither sees, is seen, shoots nor is shot across it; standing, it sees and shoots over. Players and bots alike, through the one line rule. |
| D28 | **Footsteps are heard, not drawn** (*owner, 2026-10-06*): no ring or radar ping for a step, whoever takes it; others' steps are placed by an HRTF panner (screen-up ahead), heard to about 25 m. Every other sound keeps its ring (§1's "sound made visible as rings", footsteps excepted). |
| D29 | **Battle royale, on a big map** (*owner, 2026-10-08*): one map of **768 × 768 m** (Riverbend), **64 players** (bots fill), terrains **desert, grassland and farms, forest, city** and **a river with swimming**, **a plane drop**. The lead's defaults until the owner says otherwise: one fixed curated map, solo first, a fixed hour per match, one global weather. The working plan and handoff: [battle-royale.md](milestones/battle-royale.md). |
| D23 | **Spectating and replay sharing are in scope for the first servers:** spectators join as viewers, and a server records every match as a small replay file (inputs, seed, content hash) that plays on any machine, which D18 makes possible. *Owner, 2026-10-01.* |

## 4. Order of work

Edited by the lead only. ◐ in progress · ☐ not started · ☑ done · ⏸ waiting.

| When | What | Branch | File | |
| --- | --- | --- | --- | --- |
| **Done** | Toolchain pinned, `bun run check`, test isolation, the merge gate in the repo, a nightly check | `track/toolchain` | [M0](milestones/m00-guardrails.md) | ☑ |
| | The desktop app renamed to Scrim: `Scrim.exe`, `%USERPROFILE%\Scrim\`, the profile and settings carried over, `SCRIM_BOOT_APP_DIR` to boot-check a build that is not installed. The owner installs it. | `track/desktop-scrim` | [M0](milestones/m00-guardrails.md) | ☑ |
| | The desktop app presented at 30 fps with laggy overlays (the owner, 2026-10-01). Cause: software compositing behind the GPU sandbox (D24). Fixed: 165 fps in a match, with the panel open and under the pause menu; `desktop:check` now measures it. The owner rebuilds and installs | `track/desktop-fps` | [tracks](milestones/tracks.md) | ☑ |
| | Bots act on what they saw, not what they heard (B1–B6); the perception service. Done; fights are as intense as before | `track/bots-seen` | [M2](milestones/m02-one-rule.md) | ☑ |
| | The shell, first step: the UI kit and the main menu over a live backdrop. Done, on `main` behind `?menu=1`; waiting for the owner's yes on the look | `track/shell-menu` | [Shell](milestones/shell.md) | ☑ |
| | Deterministic sim maths (`smath`): done. Every golden script reproduces byte for byte under V8; the cost in Bun is 0–5 % | `track/smath` | [M3](milestones/m03-sim-inputs.md) | ☑ |
| | Heist, first piece: doors, switchable lamps and a fuse box, the noise payload and its throwable (`?map=test-annex`) | `track/heist-world` | [M14](milestones/m14-heist.md) | ☑ |
| | High-severity sim defects (A1, A2, A3, A4, A10, A12): all six fixed; one more found and under way (A25) | `track/sim-reds` | [M1](milestones/m01-defects.md) | ☑ |
| | High-severity client defects (C1–C3, D1, D2, F1, F2, G1): all eight fixed; a small follow-up on F2 | `track/client-reds` | [M1](milestones/m01-defects.md) | ☑ |
| | Renderer guard (E1–E3, a context-loss screen): done and probed clean on three backends; a small follow-up (what counts as required; a notice for skipped effects) | `track/render-guard` | [M1](milestones/m01-defects.md) | ☑ |
| | M3, the boundary: actions, weather and time in the sim, a read-only sim for the client, the match recipe out of the client, a driver seam. Done; the golden master unchanged | `track/sim-boundary` | [M3](milestones/m03-sim-inputs.md) | ☑ |
| | Network spike: a real server and two clients on today's code. Reported: keep D1; the split is smaller than planned | `spike/net` | [spikes/net.md](spikes/net.md) | ☑ |
| | Heist, second piece: the mode (thieves, guards, safe, loot, extraction, cuffs, the alarm). Done: `?mode=heist`; guards stand still until they get a brain | `track/heist-mode` | [M14](milestones/m14-heist.md) | ☑ |
| **Now** (the second wave, started 2026-10-02 after WSL got 16 cores) | Heist: hearing cut by walls and doors (M2.2), then the guards' brain. Done: Heist is playable end to end (`?mode=heist`) (patrol, suspicion, alarm, taser and cuffs, doors closed behind them) | `track/heist-guards` | [M14](milestones/m14-heist.md) | ☑ |
| | Heist: the level, a night depot (doors, lamps on circuits, a fuse box, the safe, guard posts and routes, two ways in). Done, with the night readable: Heist's first playable is complete | `track/heist-level` | [M14](milestones/m14-heist.md) | ☑ |
| | Heist: the thief and the guard as characters, with their animations (sneaking, lockpicking, carrying, cuffing); the noise maker in the thief's kit | `track/heist-looks` | [M14](milestones/m14-heist.md) | ☑ |
| | Heist: the HUD (light gem, noise ring, suspicion marks, objectives) and sound (alarm, locks, guards) | `track/heist-hud` | [M14](milestones/m14-heist.md) | ☑ |
| | Build hygiene. Done: the app holds only its minified bundle (75 files; `tools/shipped.ts` fails a build on anything else), shader comments are stripped (126 KB), a third-party notices file ships and is held against the bundled fonts, one copyright line (`package.json`'s `author`: the owner's to fill in), a build number in the menu and the app's log (`0.1.0 (commit, date)`), a content security policy on every `app://` response, the `ui-panel` and `ui-hud` scenarios pass. Left: the app's frame rate measured on a quiet machine (142–145 fps against 165 under other agents' load) | `track/build-clean` | [M0](milestones/m00-guardrails.md) | ☑ |
| | M3, the state: snapshot and load, a canonical hash, events with tick and sequence, RNG streams, field groups, an exported soldier step, replays. Done: M3 is complete | `track/sim-state` | [M3](milestones/m03-sim-inputs.md) | ☑ |
| | The model atlas widened (M4.7): 2048 materials, 128 animations, 256 parts a model; every old model pixel-identical; no cost at play zoom (+0.2 %) | `track/atlas-v2` | [M4](milestones/m04-packages.md) | ☑ |
| | The shell: starting, leaving and changing a match inside the page (SH.3). Done: with `?menu=1` the loop menu → match → menu works without a reload | `track/shell-session` | [Shell](milestones/shell.md) | ☑ |
| | Arcana, twenty unusual items for the sandbox (the owner's list, 2026-10-02), batch 1: space and time (Rift Dagger, Changeling Bolt, Backstep Hourglass, Void Pearl) | `track/arcana-space` | [Arcana](milestones/arcana.md) | ☑ |
| | Arcana, batch 3: nature and death (Starfall Scroll, Bloodthirst Blade, Mirror Ward, Bonecaller, Thornseed with the timed tile change) | `track/arcana-nature` | [Arcana](milestones/arcana.md) | ☑ |
| | Shader diet: the scene and soldier programs were at their Windows compile budgets (8.63 of 9 s; 51.4 of 52 s). Done: features only some content needs are variants, a quarter or more of each limit is free, the picture unchanged; the app untouched at 165 fps | `track/shader-diet` | [tracks](milestones/tracks.md) | ☑ |
| | Arcana, batch 2: elements (Rime Flask, Stormcaller Staff, Tide Orb, Gale Fan) | `track/arcana-elements` | [Arcana](milestones/arcana.md) | ☑ |
| | Buildings, a construction kit (the owner's list, 2026-10-02), batch 1: the shared building system, the Floodlight Tower, the Supply Depot, the Med Tent | `track/build-system` | [Buildings](milestones/buildings.md) | ☑ |
| | Buildings, batch 2: sentries (Sentry Turret with modules, Flame Sentry, Spotter Mortar, Interceptor, Tesla Coil) | `track/build-sentries` | [Buildings](milestones/buildings.md) | ☑ |
| | The shell: one registry of settings, the settings page (Video, Audio, Controls with rebinding, Game, Accessibility), pause and results in the look, the desktop bridge (SH.4, SH.6, SH.7). Done, and the menu is the first screen (D25) | `track/shell-settings` | [Shell](milestones/shell.md) | ☑ |
| | The shell: the console (SH.5). Done: every setting a variable, commands as definitions (everything the sandbox panel can do, and `connect`), completion and history, in the look; Heist's own scene behind its menu entry; the final score in the look | `track/shell-console` | [Shell](milestones/shell.md) | ☑ |
| | Playing with a friend (M9, first part). Done: the server as a program of its own (Windows and Linux), "Host a game" in the app (it starts the server, joins it, shows the address to give), a team pick in the ready step, an empty server pauses; checked with two apps on one PC (`bun run desktop:host`). Two machines on a LAN are still to be tried | `track/net-host` | [M9](milestones/m09-dedicated-server.md) | ☑ |
| | The shell: replays — every match recorded from its first tick, the tapes kept as files, a list in the menu, watched with a timeline (play, speed, seek, whom the camera follows); `session.ts` split. Done (shipped v0.1.0–v0.2.0) | `track/shell-replays` | [Shell](milestones/shell.md) | ☑ |
| | No glow in the dark (the owner, 2026-10-02; "no need to hide them literally"). Done: a soldier is lit by the world's light alone — no team-colour emission, rim or ring that grows at night; the player's own body and its side's keep a quiet mark; by day nothing changed, and who sees what is untouched. Left as it was: an enemy's name tag (now the brightest thing in a dark scene: the owner is asked), the spawn halo, the night rim on models | `track/dark-bodies` | [Shell](milestones/shell.md) | ☑ |
| | The join screen's lines take a click; the player's name is a setting (a line of text on the Game tab, the registry's fifth type: `game.name`) that Join and Host start from — done by the lead at the owner's asking | `track/join-fields` | [Shell](milestones/shell.md) | ☑ |
| | An audio guard and a check of the app's sound. Done: the engine notices a master chain that carries "not a number" or runs away, cuts the mix, makes the chain anew, restarts the beds and says so once (`src/audio/guard.ts`; a bus that fails three times in 30 s is left out until the match ends); `bun run desktop:sound` plays a scripted minute in the app, muted, and fails on anything not finite or out of bounds — with the old rain texture it catches the fault and the guard heals it; every looped source checked (one vehicle loop's start was off a frame) | `track/audio-guard` | [defects](defects.md) (G12) | ☑ |
| | Small things the owner asked for, done by the lead (2026-10-02): the stance's figure and key stand on the vitals' line; the screen's own window comes back with Alt+Tab (it minimized again on the blur Windows says as it restores it); a switch for network information — frames a second, the ping and the loss in and out, small, in a corner (`game.net_info`) | `track/fix-hud-window`, `track/net-info` | [Shell](milestones/shell.md) | ☑ |
| | Arcana, batch 5: sound (Echo Bell, Whisper Stone, Banshee Horn) | `track/arcana-sound` | [Arcana](milestones/arcana.md) | ☑ |
| | The client/server split in one process (M7), first half: a match server, a loopback link, the client's replica; single player runs through it, with the same input delay as before and 165 fps in the app | `track/loopback` | [M7](milestones/m07-client-server.md) | ☑ |
| | M7, second half: what each client may know (a player's view in the perception service, a public roster, event classes, last-seen memory, who-sees-what tests) | `track/interest` | [M7](milestones/m07-client-server.md) | ☑ |
| | M7, closing: client code can only read what a client is sent (no bot minds in the HUD or overlays). Done: the view's type is cut from the field groups, and the server's own reaches the client by a debug channel alone. M7 is complete | `track/client-fair` | [M7](milestones/m07-client-server.md) | ☑ |
| | Rain silenced the desktop app (the owner, 2026-10-02): its browser plays past the end of some looped buffers and a filter runs away. Fixed: every buffer's length is one that loops whole; measured in the app | `track/fix-rain-sound` | [defects](defects.md) (G12) | ☑ |
| | Networked play, first part (M8a): a headless server process (`bun run server`), a WebSocket link, joining with a ready step, "Join a server" in the menu. Done: two packaged apps play one server's match (`bun run desktop:net`); two people at two machines is still to be tried | `track/net-server` | [M8](milestones/m08-networked-play.md) | ☑ |
| | Networked play, the client's timing (M8a): clock sync, inputs that survive loss, others drawn in the past, one's own soldier predicted and reconciled. Done: 98 % of predicted ticks exact up to ping 200, corrections of millimetres; a lossy link still stalls (one stream) | `track/net-timing` | [M8](milestones/m08-networked-play.md) | ☑ |
| | Networked play on a real link (M8b), first piece: the player's own hands and shots at once, and lag compensation for what strikes at once. Done: a well-aimed shot at a strafing body hits at ping 100 and 200 (0 % without); the hands agree with the server on every tick | `track/net-timing` | [M8](milestones/m08-networked-play.md) | ☑ |
| | Networked play (M8b), third piece: reconnect & seat hold (`mp.seat_hold_s`, reconnect tokens), late joiners by the mode's rule, spectators, a body whose player left. Done (shipped v0.4.0) | `track/net-timing` | [M8](milestones/m08-networked-play.md) | ☑ |
| | Networked play, the wire (M8a). Done: a binary format for every message on the socket — 72 KB/s per client at 5v5 became 5.7 (the budget is 8); counters declared as steps, a tolerance on others' bodies, `unpack` fuzzed clean. M8a is complete | `track/net-codec` | [M8](milestones/m08-networked-play.md) | ☑ |
| | Networked play on a real link (M8b), second piece: an unreliable lane of its own — UDP in the desktop app with 48-bit session tokens and peer path-validation challenges, states against an acknowledged baseline, seamless fallback to WebSocket. Done (shipped v0.1.0, hardened v0.2.0) | `track/net-codec` | [M8](milestones/m08-networked-play.md) | ☑ |
| | Networked play (M8b) & dedicated server ops (M9), hardening & Zero-VPS networking: command authority & Fog-of-War/spectator leak hardening, `RconGuard` rate limits, admin console (`kick`/`ban`/`changelevel`/`server.cfg`/`rcon`), HUD splits, desktop UPnP auto port-forwarding, UDP LAN discovery, and end-of-match map/mode vote (`sv.map_vote`). Done (shipped v0.2.0–v0.4.0) | `main` | [M7](milestones/m07-client-server.md), [M8](milestones/m08-networked-play.md), [M9](milestones/m09-dedicated-server.md) | ☑ |
| | Strike (bomb defusal), on today's code, single player first; the owner said go (2026-10-02). Done: the round machine, the money, the catalogue and the `buy` action, the plain HUD, Strike in the menu | `track/strike-rules` | [M6](milestones/m06-strike.md) | ☑ |
| | Strike: the map, Dust Strike — two sites, three lanes, made for the overhead camera. Done | `track/strike-map` | [M6](milestones/m06-strike.md) | ☑ |
| | Strike: the bomb (B). Done, and reworked after the owner played it (2026-10-06): an item on key 8, planted by holding Fire in a site for 3.2 s as the medkit is used (seven keypad presses), dropped with G; E defuses (10 s, 5 with the kit); a 40 s fuse whose 2730 Hz beep is heard through walls and drawn as nothing; the blast; one bomb, always (invariants, soak) | `track/strike-bomb` | [M6](milestones/m06-strike.md) | ☑ |
| | Strike: the bots play the bomb (E, first piece). Done: the attackers take it to a site and plant, the defenders hold both sites, rotate, retake and defuse (the kit's holder first), no defuse that cannot finish, and two down after a plant they save; 17 plants in 19 rounds the attackers lived through, in the soak. Left for E: eco and force buys, roles, rush and split, and balance (attackers win 60–80 % of rounds) | `track/strike-bots` | [M6](milestones/m06-strike.md) | ☑ |
| | Strike polish: buy menu (D) with kill rewards & team economy summary, eco/force/retake bots (E), round-history HUD & sound (F), `strike-practice` vs competitive (G), and second competitive map `harbor-strike`. Done (shipped v0.3.1–v0.4.0) | `main` | [M6](milestones/m06-strike.md) | ☑ |
| | The owner's asks of 2026-10-06, all done: tips on every loading screen; a vehicle's health in its crew's HUD, and the pickup's bonnet and bed low (1 m); shields never break; rockets explode however close; a grenade wound up at its thrower's death goes off; the binoculars and the M1 Garand; the fog shows only the player's own sight, allies too, and a window of any shape shows at most the 16:9 box (D26); low walls are crouch cover (D27); a new round clears the map's marks and puts its pieces back; footsteps are heard, not drawn (D28) | `track/loading-tips`, `track/vehicle-hull`, `track/weapon-fixes`, `track/binoculars-garand`, `track/fog-view`, `track/round-clean`, `track/footstep-sound` | [Shell](milestones/shell.md) | ☑ |
| | Three new modes, made while the owner was away (2026-10-06): **Capture the Flag** (`?mode=ctf`: a flag a team, first to 3 captures in 10 min, returns by touch or after 20 s, bots in roles; Dust Yard, Dust Valley, Dust Strike; a cloth shader of its own, cosmetic tier); **Nightfall** (`?mode=nightfall`: the hour runs from dusk to dawn over 7 min, one in eight turns Hollow, the Hollow's kills rise as Hollow, light slows them, survivors win at dawn; the depot, Dust Yard, Dust Valley; F flashlight, 4 flare, E fuse box); **Beacon** (`?mode=beacon`: a real light on one of 5–7 spots, moving every 60 s with a 10 s warning, holding it alone scores, first to 200; all three Dust maps; bots' flashlights off by the mode). Each soaked on its maps with no stuck bots. Left: CTF's Dust Valley is long (some seeds end 0–1); Nightfall not soaked on Dust Valley; a match from the menu reuses one seed for its dice (found by Nightfall, worked round for its pick: to check for every mode) | `track/mode-ctf`, `track/mode-nightfall`, `track/mode-beacon` | [tracks](milestones/tracks.md) | ☑ |
| | The owner's asks of 2026-10-07, all done: **Strike online** (Host a game and the server offer it; a leaver's body kept by its bot; a game's forms hosted; Strike opens on Dust Strike); **match rules** (one registry, `src/sim/match-rules/`: 28+ rules in the setup, Host a game, server flags and the console's `mp.*`, incl. off-screen damage (direct blows only) and COD-style regeneration); **server administration like CS2** (`src/server/admin/`: `sv.*`, `status`, `kick`/`ban`, `changelevel`, `mp.restartgame`, `bot.*`, `say`, `exec` and `server.cfg`, the dedicated server's own console, the operator's console in the app, `rcon`; a per-address guard on tokens and passwords; protocol 9); **spectating** (`mp.spectate` = `mp_forcecamera`, `mp.free_camera`, enforced by the server); every item droppable (K drops gear, 0 holsters), the drone lies until taken with E, weather cuts its radio; smoke veils soldiers by its height; a visible idle; the rocket's trail is real smoke (16 clouds drawn at most). Open: the slow aim at high ping (no ping delay in one's own aim was found; seated aim and late commands on a lossy stream are the suspects: the owner is asked); a seat held for a dropped link and late joiners watching (`track/net-timing`, stale since 2026-10-02, conflicts in 7 files); bans kept only while the server runs | `track/strike-online`, `track/match-rules`, `track/server-console`, `track/spectate`, `track/items-drone`, `track/smoke-idle`, `track/rocket-smoke`, `track/net-aim` | [M9](milestones/m09-dedicated-server.md) | ☑ |
| | The owner's asks of 2026-10-16: **R rebuys** in Strike's buy list — done by the lead: what was bought the last round anything was, as far as the player lacks it (a gun only over the side's own pistol, grenades less those on the belt, armour not whole), one ask an entry judged by the server, a refusal named; refunding the row in focus moves to Delete | `track/strike-rebuy` | [M6](milestones/m06-strike.md) | ☑ |
| | **Deathmatch spawns anywhere on the map** (the owner, 2026-10-16: "random location on map, not predefined spawn points"). Done by the lead: a tile of the walkable floor joined to the map's points, drawn by the gameplay dice, with room, out of fire and gas, no living enemy within 10 m and none with it on its screen and a clear line (CS's deathmatch); the spawn points only where nothing is found (`src/sim/teams/dm-spawns.ts`). Found on the way: a filtered client rang a shot twice as its maker came into sight, and a sprinting step at 26.7 m was not sent (a sound is now sent a metre past where it is made out) | `track/dm-spawn2` | [M8](milestones/m08-networked-play.md) | ☑ |
| | **Spectating within reach, the CS way** (the owner: "i cant see it or clearly use it" — the dead watched, but nobody could choose to). Done: `mp.allow_spectators` (CS's `mp_allowspectators`, on); a spectator with no side is sent everything, in every mode (the dead under Team only and a late joiner stay held to their side); Spectate on the pick for the host and the guest in every mode; the team menu (P, and Team in the pause menu: Auto, each side, Spectate, "Now" on one's own) and `spectate` / `jointeam`; a match against bots on one's own machine watched (a bot keeps the place); switching judged by the server (to watch: the mode's `gone`; back: its `late`; another side while alive costs the life, no score to anyone); PROTOCOL 13 (`team`); the bar's shade darker over bright sand. Left: P or M for the team menu (M is the radar's; CS's is M: the owner is asked); a side changed in Strike's freeze still costs the life (CS respawns one then); a side changed gives a new score row (CS keeps it); the host scenario's two stale checks (the main list now has Replays, more games can be hosted) | `track/spectate-choose` | [M8](milestones/m08-networked-play.md) | ☑ |
| **Shipped (v0.3–v0.4)** | **Scripting, Scrim Surface & 4-Tier 3D Modding**: QuickJS-NG WASM sandbox (SDK v1.15.0), 64 `before*`/`after*` hooks, SQLite & async HTTP bridges, shipped custom games (`deadwatch`, `wildcard`, `shardfall`, `doghouse`), **Scrim Surface** strict-CSP iframe UI + SyncTables, 4-tier 3D graphics/custom GLSL post shaders/VFX/3D SDF models (`examples/packages/prism-showcase`), and Custom tab search & pagination. Done (shipped v0.1.0–v0.4.0) | `main` | [M10](milestones/m10-scripting.md) | ☑ |
| | **Bot AI API, Scrim Tools & Scrim Hammer, `.scrimpack` Packages**: `bot.*` scripting API, standalone **Scrim Tools** studio (`--tools`) with live WebGL2 **Scrim Hammer** map editor (symmetry/mirror, copy/paste, vehicles), Custom Items & 3D Models editors, side-by-side Test Play, and SHA-256-verified `.scrimpack` auto-download packages (`PROTOCOL = 16`). Done (shipped v0.3.1–v0.4.0) | `main` | [M11](milestones/m11-bot-api.md)–[M13](milestones/m13-content-packs.md) | ☑ |
| | **Buildings batches 4 & 5 & Heist security/art pass**: Generator, Listening Post, Camera Post, Smoke Stack, Decoy Projector, Respawn Beacon; Rune Ward, Sun Mirror, Bone Obelisk; Heist sweeping security cameras, fuse-box power-down, breakable windows, extraction beacon; plus Night Harbor (`harbor`) and Frostpeak (`frostpeak`) maps. Done (shipped v0.3.1–v0.4.0) | `main` | [Buildings](milestones/buildings.md), [M14](milestones/m14-heist.md) | ☑ |
| | **Battle Royale** (D29): big-world engine work (W1–W5), shallow/deep water & swimming, `riverbend` 768 × 768 m map with 32 × 32 HPA* routing, plane drop, shrinking storm zone + post shader, seeded loot & airdrops, 64-bot BR AI, BR HUD, and `M` full-map overlay. Done (shipped v0.4.0) | `main` | [Battle royale](milestones/battle-royale.md) | ☑ |
| | **Client Install Integrity & Desktop Hardening**: Electron FuseV1 (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, disabled `RunAsNode`/`NODE_OPTIONS`/`--inspect`), build-time `resources/integrity.json` SHA-256 boot verification with shell warning badge, and opt-in `sv.pure` / `sv.pure_hash` server door (`PROTOCOL = 18`). Done (shipped v0.4.0) | `main` | [tracks](milestones/tracks.md) | ☑ |
| **Later** | Kits and packages internal source-tree extraction (`src/engine`, `src/kits`, `src/games`: D9) | | [M4](milestones/m04-packages.md), [M5](milestones/m05-kits.md) | ☐ |
| | The Arcana polish list | | [Arcana](milestones/arcana.md) | ⏸ |
| **Parked** | Lanes, the tank | | [parked](milestones/parked.md) | ⏸ |

## 5. Rules for every agent

1. **Your own worktree and branch.** Never switch the branch of the main checkout or edit files in it: the owner
   playtests there, and other agents (Codex and others) use the repo too. Leave their branches alone.
   ```bash
   git -C <main checkout> worktree add <worktrees dir>/<name> -b track/<name> main
   ln -s <main checkout>/node_modules <worktrees dir>/<name>/node_modules
   ```
   On the owner's machine the main checkout is `<repo-root>` and the worktrees dir is `<worktrees-dir>`.
2. **The merge gate lands your work.** A loop merges every `track/*` branch into `main` when the merge is clean and the
   type check and the full suite pass. Commit in small green steps; before you finish, merge `main` into your branch and
   re-run your tests. Branches with another prefix (`spike/`, `review/`, `codex/`) are never merged automatically.
3. **Checks are cheap.** Run your own test files and `bunx tsc --noEmit`; the gate runs the full suite. Screenshots:
   for work that is seen (looks, UI, effects) up to 5–6, each looked at once and judged honestly against the look the
   game already has, because good visuals need the iteration (*owner, 2026-10-01; it was 2–3*); for work that is not
   seen, none. No performance measurements, sound renders or before/after series unless that is the task. Tests for core logic; a bug fix gets one failing-then-passing test. A test's own definitions, kinds and
   modes are registered through the helpers in `tests/test-defs.ts` and `tests/test-kinds.ts`, never added to a
   registry directly (a lint test enforces it), and stubbed browser globals are put back exactly.
4. **Golden master** (`tests/golden/`): never re-record inside a feature commit. If behaviour changed on purpose,
   re-record with `bun tests/golden/record.ts <names>` in its own commit that says which scripts changed and why. If the
   logs conflict after merging `main`: take `main`'s, then re-record yours.
5. **The sim stays pure:** no `Math.random`, `Date` or `performance.now`; no transcendental `Math.*` once `smath` has
   landed (a lint test enforces it). `src/sim/state.ts`, `events.ts` and `command.ts` are append-only.
6. **Data first:** a new thing is a definition in a registry plus its look. Never special-case by id.
7. **The look is a requirement.** Do not lower visual quality. Shader changes must pass `tests/shader-budget.test.ts`.
8. **Docs:** short, next to the code. Do not edit `docs/plan/`; say in your report what changed and the lead updates it.
9. **Report in 10 lines or fewer:** what landed (commits), what you skipped and why, what the lead must decide.

## 6. Files

| File | What |
| --- | --- |
| [milestones/](milestones/) | One file per milestone (M0–M14), [the shell](milestones/shell.md) (menus, settings, console), [Arcana](milestones/arcana.md) (twenty unusual items), [Buildings](milestones/buildings.md) (a construction kit), [battle royale](milestones/battle-royale.md) (M16–M17, the working plan and handoff), [parked](milestones/parked.md) (M15, the tank), [tracks](milestones/tracks.md) (performance, security). Each starts with the lead's notes: what of it is being done, and when. |
| [defects.md](defects.md) | The defect register: about 150 audited defects with location, fix and owning milestone. |
| [architecture.md](architecture.md) | The target architecture: layers, package manifest, content sets, actors, input, stats, abilities, economy, rounds, objectives, perception, networking, scripting, maps. |
| [repo-map.md](repo-map.md) | Where the code is today: the repository map, key contracts, strengths, lessons from the history. |
| [reference.md](reference.md) | Budgets and the glossary. |
| [spikes/](spikes/) | Findings of spikes (the network spike first). |
| [archive/](archive/) | The original plan, verbatim. |

## 7. Open questions for the owner

None blocking. The five questions of 2026-10-01 were answered the same day and are recorded as D4, D15 and D21–D23.
For later: a tagline for the public page.
