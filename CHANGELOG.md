# Changelog

All notable changes to Scrim are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/catinrage/scrim/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/catinrage/scrim/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/catinrage/scrim/releases/tag/v0.1.0
