# Changelog

All notable changes to Scrim are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.1] - 2026-12-06

### Added

- **Scrim Tools & Scrim Hammer**: Split creator tools into a standalone **Scrim Tools** app (`--tools`, with its own Windows taskbar identity, window state, `Scrim Tools` shortcuts on the Desktop and in the install folder, and `Scrim-Tools.cmd` / `Scrim-Tools` launchers) sharing `%APPDATA%\Scrim\addons\` with **Scrim**. Includes a Workshop Project Launcher, the embedded live WebGL2 **Scrim Hammer** map editor (JSON Map Schema v2, real-time tile/prop/lighting edits, CAD gizmos, Inspector, and validator), Manifest & Rules editor, Attributes & Teams editor, `.scrimpack` builder/inspector, and side-by-side **Test Play** launching a local `scrim-server` and live `Scrim.exe` window.
- **Custom Game Packages & `.scrimpack` Auto-Download**: Added self-contained folder addon packages (`addons/<id>/scrim.json` v2) bundling custom maps, `data/attributes.json`, `data/teams.json`, and server-only TypeScript scripts. Hosted and dedicated servers automatically bundle client-safe assets into compressed, SHA-256-verified `.scrimpack` archives (strictly excluding server scripts) that joining players download with progress and IndexedDB LRU caching (`PROTOCOL = 16`). Added live `script.reload`, four new starter modes (**Knife Arena**, **Zombie Infection**, **VIP Escort**, **Low Gravity**), and the `examples/packages/arena-duel` reference package.
- **Two New Maps**: Added **Night Harbor** (`harbor` — twilight rain-slick shipping docks with floodlit containers and moored barges) and **Frostpeak** (`frostpeak` — high-altitude alpine radar outpost with snowfields, ice corridors, and heated research interior).
- **LAN Discovery, Host Pause & Update Check**: Added zero-config UDP LAN server discovery in **Join a server**, a live host status & **Restart match** panel in the pause menu, and a cached non-blocking update check on the main menu.
- **Strike Competitive Polish**: Added full Strike bot buy economy, tactical bomb/retake roles, buy-menu kill rewards and team economy summary, and HUD round-history indicators.
- **Intel & Stealth Buildings**: Added **Generator**, **Camera Post**, **Listening Post**, and **Decoy Projector** buildables with models, looks, and audio.

### Changed

- Streamlined `Scrim.exe` (`Play → Custom`) into a pure player client by moving map editing and custom-game creation into **Scrim Tools**.

### Fixed

- Preserved scoreboard rows across Strike team switches and enforced freeze-time bomb invariants.
- Dimmed enemy floating nametags in unlit dark rooms to match visibility rules.
- Locked Scrim Hammer's CSS grid column width (`minmax(0, 1fr)`) so hovering tiles never pushes the right Inspector panel off-screen.

## [0.3.0] - 2026-12-06

### Added

- Organized **Play** and **Host a game** into three tabs (**Modes**, **Scenarios**, and **Custom**) with `Q`/`E` and arrow-key tab switching.
- Added the **Custom** games tab with automatic loading of community `.ts`/`.js` scripts from the `addons/` folder (supporting optional `@title`, `@blurb`, `@mode`, and `@map` header comments), a desktop **Open addons folder** button with live refresh on tab switch and window focus, and shipped starter examples (**Gun Game** and **One in the Chamber**) playable solo or hosted.
- Added automated itch.io publishing via `butler` to `.github/workflows/release.yml` for Windows, Linux, Windows Server, and Linux Server channels (`catinrage/scrim`), alongside formatted release notes in the workflow summary.

### Changed

- Replaced the Demo / Full split with **Main** and **Dev** builds: public Main releases include multiplayer hosting and joining, Replays, the full CS-style developer console, and all polished Modes & Scenarios, while gating experimental modes (`Base War`, `Shardfall`) to Dev builds (`build:dev`, `desktop:build:dev`).
- Moved **Tutorial** directly onto the Main Menu as a one-click direct launch.
- Replaced ragged scoreboard `BOT` / `DOWN` text pills with aligned icon columns.
- Updated desktop runtime and tooling dependencies (`electron` 45.6.0, `@electron/packager` 20.3.1, `playwright-core` 1.65.2).

### Fixed

- Pre-warmed the persistent SQLite worker (`bun:sqlite`) before signaling readiness and enabled `PRAGMA synchronous=NORMAL` to prevent cold-start query timeouts on Windows.

## [0.2.0] - 2026-12-05

### Security

- Hardened server command authority: stripped untrusted `Command.steps` and `rewind` fields on ingest, bounded wire unpackers and `rewindCap`, throttled `ready` and answer packets, and gated scripted action dispatch.
- Hardened the UDP datagram lane and dedicated server: tightened UDP handshake and peer path validation, `RconGuard` rate limiting, `/status` stale-session cleanup, and `script.load` access boundaries.
- Closed Fog of War, spectator, ping, interest-management, and Base War possession leaks so clients only receive state and events permitted for their viewer role.
- Hardened the Electron desktop client: tightened IPC message validation, gated `--dev`, `--boot-report`, and DevTools out of release builds, hardened `LaneRelay` socket handling, and constrained replay and addon file reads.
- Hardened the QuickJS-NG scripting runtime and persistent SQLite worker with stricter execution budgets, sandbox isolation, and `WeakRef`-based content-host registry eviction.

### Fixed

- Fixed deterministic simulation and replay edge cases across determinism caches, match-reset carryover, RNG stream routing (including script RNG resets through `src/sim/random.ts`), replay timeline seeking, and Shardfall snapshots.
- Unified 2.5D oriented bounding box (OBB) blockers across line of sight, hitscan, projectiles, blasts, flashes, roofs, low-prop crouch cover, shove/stun collisions, and hidden-entity damage.
- Enforced `hidden` flags and `visibilityCheck` hooks consistently across bot senses, team sight, and guard perception, and passed nearby solid boxes into soldier separation so bots respect vehicles, buildings, and barred enemy Team Gates.
- Added WebGL context-loss recovery, aligned startup shader probe pipeline state objects (PSOs), and culled occluded armour draws.
- Fixed client frame-cap oscillation, WebGL canvas resize stalls, and modal/pause cursor-lock conflicts.
- Fixed audio voice stealing, guard recovery, and looped buffer edge stability.
- Changed macOS (`darwin`) desktop GPU selection to use Chromium's native ANGLE Metal backend by default instead of forcing `--use-angle=vulkan`.
- Enforced LF line endings in `.gitattributes`, fixed Windows SQLite persistent-worker stdout framing and 8.3 temp-path symlink checks, and normalized cross-platform test paths so the full test suite passes natively on Windows as well as Linux.

### Performance

- Eliminated six O(N²) bot loops using `world.near` spatial queries, replaced per-push A* heap allocations with reusable typed-array buffers, avoided 64 Hz scavenge A* resets on sub-0.5 m target shifts, and added deterministic per-tick A* plan and node budgets for rosters above 12 bots.
- Capped big-world VRAM usage for decals, melt surfaces, and level textures.
- Removed hot-loop CPU/UI allocations and bloom resize overhead in the client renderer and HUD.
- Reduced audio memory and CPU cost through streaming, source pooling, and idle DSP teardown.

### Changed

- Excluded the standalone `scrim-server` binary from demo desktop builds (`--demo`) and shipped-file allowlists, and split HUD world and hint overlays out of `src/ui/game-ui.ts`.
- Replaced the private nightly workflow with push and pull-request CI across Linux and Windows.

### Added

- Added GitHub Actions push/PR CI (`.github/workflows/ci.yml`), tag-driven cross-platform Release automation (`.github/workflows/release.yml`) with `SHA256SUMS.txt` generation and automatic pre-release detection, and Dependabot configuration (`.github/dependabot.yml`).
- Added a SemVer and changelog release helper CLI (`tools/release.ts`) for version bumping, changelog promotion, and release-notes extraction.

## [0.1.0] - 2026-10-02

### Added

- Hand-written WebGL2 2.5D top-down perspective renderer with tile height-field ray-cast walls, procedural materials, SDF-drawn characters, dynamic lighting and shadows, per-player Fog of War, particles, and bloom/ACES/grain/shock post-processing.
- WebAudio HRTF spatial sound engine with synthesized foley, looped weather/vehicle beds, audio guard self-healing, and visual sound-ring cues.
- Pure, bit-exact deterministic 64 Hz simulation engine built on cross-engine `smath` math, separated RNG streams, canonical state hashes, and portable replay recording and playback.
- Server-authoritative networking over WebSockets and an optional UDP datagram lane, with binary wire encoding, interest management, client prediction and reconciliation, lag compensation, and a standalone dedicated server (`scrim-server`) with RCON and `server.cfg` administration.
- QuickJS-NG TypeScript custom-game scripting runtime and SDK with hook points, server-authoritative data delivery, and sample custom games (`deadwatch`, `wildcard`, `shardfall`).
- Electron desktop client for Windows and Linux with integrated hosting and joining, settings registry, developer console, replay browser, and shipped game modes (Sandbox, Team Deathmatch, Deathmatch, Capture the Flag, Nightfall, Beacon, Strike, Heist, Base War, and Battle Royale).

[Unreleased]: https://github.com/catinrage/scrim/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/catinrage/scrim/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/catinrage/scrim/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/catinrage/scrim/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/catinrage/scrim/releases/tag/v0.1.0
