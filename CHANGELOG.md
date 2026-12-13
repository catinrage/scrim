# Changelog

All notable changes to Scrim are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows the 4-segment `MAJOR.MINOR.PATCH.HOTFIX` rulebook in [docs/VERSIONING.md](docs/VERSIONING.md).

## [Unreleased]

## [0.5.2.0] - 2026-12-13

### Changed

- **Detailed Soldier Kits (All 8 Faction Looks)**: Rebuilt all four Raider kits (`Desert Raiders`, `Street Crew`, `Guerrilla`, `Mercenary`) and all four Task Force kits (`Task Force`, `Urban SWAT`, `Arctic`, `Recon`) with fitted clothing creases, sculpted headgear & visors, chevron shoulder patches, and layered tactical packs & webbing.
- **Hollow & Deadwatch Infected Anatomy Overhaul**: Upgraded Nightfall's Hollow and every Deadwatch infected strain (`Shambler`, `Runner`, `Brute`, `Crawler`, `Plated`, `Reaper`, `Bloater`, `Crimson Mother`, and more) with sculpted faces, hunched rigs, and strain-specific anatomy across all 7 infection types (`Wasted`, `Scarred`, `Plated`, `Crawling`, `Spines`, `Colony`, `Crest`).
- **Sprung Vehicle Fittings, Weathered Panels & Reflective Automotive Glass**: Added sprung exterior fittings (`pickup-trim`, `humvee-trim`, `quad-trim` — roof racks, expedition case with tie-down straps, wipers, hood vents/grilles, detailed spare wheel, jerry cans, and cargo stowage), weathered panel shading, and reflective automotive glass across the Pickup, Humvee, and Quad.
- **Multi-Cycle Vehicle Engine Combustion Audio**: Replaced the legacy vehicle engine synthesis with multi-cycle combustion pressure traces (`vehicle-combustion.ts`) and smoother clutch and load transitions across gear shifts.

### Visual Comparisons (Before vs After)

![Soldier Kits — Before vs After](https://raw.githubusercontent.com/catinrage/scrim/v0.5.2.0/docs/media/v0.5.2.0/soldiers-before-after.png)

![Hollow & Deadwatch Infected — Before vs After](https://raw.githubusercontent.com/catinrage/scrim/v0.5.2.0/docs/media/v0.5.2.0/infected-before-after.png)

![Vehicles — Before vs After](https://raw.githubusercontent.com/catinrage/scrim/v0.5.2.0/docs/media/v0.5.2.0/vehicles-before-after.png)

## [0.5.1.0] - 2026-12-12

### Added

- **Creator CLI (`pack:new` & `pack:check`)**: Added `bun run pack:new` package scaffolder with 4 curated starter templates (`minimal`, `surface-hud`, `stealth`, `content-pack`) and `bun run pack:check` pre-publish validator, plus Scrim Tools pre-export validation checklists and starter templates.
- **Shadow Ops Stealth Showcase Package**: Added `examples/packages/shadow-ops/` demonstrating stealth infiltration with rear-arc melee takedowns and a custom sandboxed Surface HUD, alongside new Creator Workflow and Shadow Ops walkthrough pages in the VitePress SDK docs.
- **Persistent Server Bans**: Added persistent ban storage (`sv.ban_file`) with canonical IP normalization so bans survive server restarts.
- **Community Discord Integration & Release Announcements**: Linked the official Scrim Discord server directly from the main menu and added automated Discord `#announcements` release notifications in CI.

### Changed

- **Multiplayer Security Hardening**: Hardened UI HTML escaping and CSS color validation (`S.4`), tightened `.scrimpack` / network / server payload, path, and codec validation (`S.2`, `S.5`), and strengthened desktop Electron IPC validators, rate limits, URL checks, and subframe isolation.

### Fixed

- **Main Menu Theme Music ("Silent Breach")**: Restored main menu theme playback on the desktop `app://` protocol by enabling custom-scheme streaming (`stream: true`), adding HTTP `206 Partial Content` byte-range serving, and adding automatic `fetch()` + `decodeAudioData()` fallback with gesture retry.
- **Satchel Charge Zero-Count Guard**: Blocked throwing or sticking satchel charges when the player's remaining satchel count is `0`.

## [0.5.0.1] - 2026-12-09

### Changed

- **Pixel-Parity 100% Scrim Surface Standard HUD (`std/hud`)**: Upgraded Scrim's built-in sandboxed Surface HUD to match the handcrafted native HUD pixel-for-pixel while running exclusively inside `<iframe sandbox="allow-scripts">` via `window.ScrimUI` — inheriting live Cinzel/Jost typography and design tokens, circular compass bezel radar with pre-rendered `drawPlan` architectural floorplan, ray-casted visibility & shared-ally cones, sound ripples, ghosts, storm ring, mode bar with alive pips & FFA leaderboard pill, SVG weapon silhouettes with fire-mode badge, animated multi-row sliding tile bar, worn kit chips, vitals, killfeed, scoreboard, and Armory Buy Menu.
- **Exhaustive Scrim SDK Documentation**: Expanded the VitePress SDK docs at `https://catinrage.github.io/scrim/` into 10 complete reference pages documenting every `scrim` v1.19 function, event, hook, argument, `scrim/std` helper, and `window.ScrimUI` API.

### Fixed

- **Legacy HUD Double-Render & Economy Box**: Suppressed top-level native `.mode-bar`, `.killfeed`, `.scoreboard`, and `.mode-banner` nodes cleanly when Surface owns the HUD (`sandbox.css`), fixed `std-hud` DOM ID mismatches, and hid `runEconomy`'s `B` Buy Menu bind (`listed: false`) from the generic `Game actions` popup box.

## [0.5.0.0] - 2026-12-09

### Added

- **Scrim v0.5.0 Platform Architecture**: Transformed Scrim into a script-first 2.5D multiplayer game platform powered by the blank `"scripted"` engine, server-only QuickJS-NG WASM gameplay scripts, and sandboxed Scrim Surface HUDs (`<iframe sandbox="allow-scripts">`).
- **100% First-Party Scripted Game Parity (11/11 Modes)**: Rebuilt every shipped mode (`tdm`, `dm`, `elimination`, `sandbox`, `ctf`, `beacon`, `nightfall`, `strike`, `battle-royale`, `heist`, `basewar`) as standalone pure scripted packages under `games/` using exclusively the public `"scrim"` and `"scrim/std"` SDKs, and promoted Main Menu Play & Host (`?game=<id>` / `--game=<id>`) to launch them by default.
- **Scrim SDK `v1.16`–`v1.19` & Standard Library (`scrim/std`)**: Added generic scriptable 3D entities (`world.spawnEntity`, carrier attachment, `E` interaction channels, custom 3D SDF models), player control modes (`"soldier"`, `"cursor"`, `"raw"`, `cursorClick`), 2D/2.5D camera overrides (`lockX`, `lockY`, `followEntity`, `followSoldier`, `lookAhead`), map-authored placement discovery (`world.map().placements`), and reusable `scrim/std` kits (`runScoreMatch`, `runRoundMatch`, `runEconomy`, `defaultShopCatalog`, `runStormZone`, `runWaveSurvival`, `useSandboxLoadout`, `useDmSpawns`).
- **100% Scrim Surface Standard HUD (`std/hud`)**: Replaced the hardcoded match HUD with a forkable, sandboxed Scrim Surface HTML/CSS/JS standard HUD featuring fog-of-war-safe objective chips & radar markers, live storm/safe-zone radar rings, `$money` badge, and an interactive categorized Armory Buy Menu modal (`B`).
- **Official VitePress SDK Documentation Site**: Published searchable SDK guides, API references, and full examples at `https://catinrage.github.io/scrim/` with automated GitHub Pages deployment.

### Changed

- **Client Replica Boundary Strictness**: Enforced `Known<CustomEntity>` across Surface HUD snapshot projection (`src/ui/surface/hud-bridge.ts`) so client-side HUD bridges remain strictly replica-safe and fog-of-war-isolated.

## [0.4.5.0] - 2026-12-09

### Added

- **Realistic 3D Articulated FLIR Thermal Goggles**: Replaced overhead thermal head markers with full-body 3D articulated FLIR rendering (head, torso, arms, hands, legs, and smooth anatomical contours) alongside heat signatures for muzzle flash cones anchored to visual barrel tips, in-flight hot projectiles (rockets, Molotovs, flares, meteors, orbs), running machinery (generators, sentries, floodlights, smokestacks, spires, ruins), active drones, and lit map lamps.
- **Satchel Close-Range Surface Mounting**: Pressing Fire (`LMB`) while close to and facing a wall, vehicle, building, prop, or soldier now mounts the satchel flush onto that surface with a two-handed reach animation instead of throwing it; farther away or aiming into open space throws normally, while Right-click (`Alt`) and `V` always detonate all owned satchels.
- **Automatic Reload on Empty Magazine**: All reloadable weapons (rifles, sidearms, shotguns, snipers, tasers, and single-shot launchers such as the RPG-7) now automatically begin reloading once emptied when reserve ammo remains, with single-shot launchers starting reload after a brief 0.35 s recoil beat.

### Changed

- **Wall-Mounted Satchel Orientation**: Satchels planted or thrown onto vertical walls, vehicle flanks, props, or bodies now sit flat against the surface with their front face (straps, blasting cap, receiver, and blinking LED) pointing outward toward players and rotate naturally with moving vehicles.
- **Simultaneous RPG Smoke Clouds**: Increased the rocket smoke pool cap (`ROCKET_SMOKE_AREA.max`) from 16 to 64 so firing multiple RPGs preserves earlier smoke trails and backblast clouds instead of deleting the previous rocket's cloud.

### Fixed

- **Windows Desktop Socket Stability**: Made `pinnedLookup` asynchronous and deferred overflow socket teardown to a macrotask in `desktop/lane-socket.ts` to prevent Bun 1.4.2 Win32 use-after-free crashes.

## [0.4.4.0] - 2026-12-09

### Added

- **Shared Ally Vision (`rules.shared_vision` / `sv_shared_vision`)**: Added an optional Dota-style fog-of-war rule where living teammates share live vision across simulation perception, server interest filtering, GPU multi-eye fog occlusion, and radar sight cones (excluding dead/blinded allies and FFA hostiles).

### Changed

- **Authentic Counter-Strike Strike (`de_`) Bomb Rules**: Hid the exact planted-bomb detonation countdown from players on both teams (spectators keep the live fuse clock) and hid the planted bomb's site and position from defenders until spotted in line of sight or until a defending teammate begins defusing.
- **Main Menu Backdrop Polish**: Removed tactical ground circles beneath wandering soldiers in the main menu camera backdrop.

### Fixed

- **Windows Desktop Socket Stability**: Deferred HTTP request destruction out of the response `data` callback in `desktop/lane-socket.ts` to avoid a Bun 1.4.2 Win32 use-after-free crash when closing oversized status responses.

## [0.4.3.2] - 2026-12-08

### Fixed

- **LAN Discovery Multi-NIC Deduplication**: Fixed hosted games appearing multiple times under **Join a server › Local Network (LAN)** on machines with virtual network adapters (WSL, Docker, Hyper-V, VMware). Servers now skip virtual adapters when real LAN interfaces exist and stamp a stable per-process `sid` into UDP beacons; the desktop listener deduplicates by `sid`, deterministically prefers real LAN host IPs over virtual `.1` gateways with zero flicker, and fails over cleanly if an interface drops.
- **Host Setup UI Alignment & Overflow**: Split the UPnP toggle into a two-line **Port forward / auto UPnP** row with label overflow guards so it never collides with `ON`, aligned the **Port** input (`4477`) pixel-for-pixel with all option rows above it, restored `29 RULES` small-caps styling, and gave two-line labels clean vertical breathing room.

## [0.4.3.1] - 2026-12-08

### Fixed

- **Silent Windows Click-to-Update & Detached Relaunch**: Eliminated the lingering Windows Terminal / PowerShell window after **RESTART TO UPDATE** (where closing the terminal also terminated Scrim). Both desktop and standalone server Windows updaters now launch the swap script silently via GUI-subsystem `wscript.exe //B //NoLogo` (`SW_HIDE`) and relaunch `Scrim.exe` through `Shell.Application.ShellExecute` so PowerShell exits immediately with zero console attached.

### Changed

- **Engine / Kits / Games Layer Separation (`M4`/`M5`)**: Decoupled `src/render/` from `src/client/` via render-owned contracts and lazy atlas/palette providers, extracted 5 pluggable leaf code registries (`kind-registry`, `mode-registry`, `work-registry`, `behaviour-registry`, `brain-registry`), eliminated all non-sim runtime import cycles, added `ContentSet` / `GamePackage` composition and `validateSimContent` / `validateClientLooks`, and established CI-enforced `src/engine/` ← `src/kits/` ← `src/games/` layer boundaries with a standalone non-shooter reference package.

## [0.4.3.0] - 2026-12-08

### Added

- **Persistent Dedicated Server Ban List (`bans.json`)**: `scrim-server` now persists operator bans atomically to `bans.json` across restarts (configurable via `--bans=FILE|off`), recovering safely if the file is missing or corrupt.

### Changed

- **Internationalized READMEs Synced (`docs/i18n/`)**: Brought all 10 translated READMEs (`zh-CN`, `es`, `ja`, `ko`, `ru`, `de`, `fr`, `pt-BR`, `ar`, `fa`) up to date with the English `README.md` (itch.io release badge, Fair 16:9 viewport framing, verified desktop & `scrim-server --update` auto-updates).

### Fixed

- **Windows Detached Click-to-Update Swap**: Fixed PowerShell 5.1 silently exiting with code `0` without running `-File` when spawned directly with `detached: true` (`DETACHED_PROCESS`). Both desktop and standalone server Windows updaters now launch the swap script via `cmd.exe /d /c powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File <script>` so updates actually swap, write `updater.log`, and relaunch.
- **Live Solo Match RNG Seeding**: Solo matches started or restarted from the main menu now draw a fresh RNG seed each time instead of repeating the default seed, while still honoring explicit `?seed=N` URLs, replays, remote servers, and harness runs.

## [0.4.2.0] - 2026-12-08

### Added

- **Fair 16:9 Viewport Framing (`Settings › Video › Display › Viewport`)**: Eliminated aspect-ratio cropping and sightline disparities across `4:3`, `16:10`, `16:9`, `21:9`, and `32:9` displays. Defaults to **Fog-masked fill** — rendering the full 16:9 combat arena with a smooth atmospheric fog fade into darkened static outer terrain while sealing all dynamic gameplay signals (entities, particles, footsteps, vehicle tracks, explosion/bullet decals, mud impressions, dynamic snow melt/freeze stamps, dynamic lights/flashes, smoke veil/glow, grass trails/blast waves, shockwave ripples, thermal heat signatures, and HUD tags) inside the 16:9 boundary. Includes an opt-in **Fit 16:9** matte-bar mode.
- **Standalone Dedicated Server Self-Updater (`scrim-server`)**: Added `--version` (`-v`), `--check-update`, and `--update` CLI flags to compiled `scrim-server` / `scrim-server.exe` binaries (Linux x64 & Windows x64), enforcing the GitHub HTTPS host allowlist, `SHA256SUMS.txt` verification, symlink/path-escape checks, and rollback-safe binary swaps.

### Fixed

- **Desktop Click-to-Update Swap on Windows**: Fixed **RESTART TO UPDATE** closing the app without applying the update when launched from desktop shortcuts or Explorer (`WorkingDirectory = installDir` caused PowerShell to lock `$installDir` against `Move-Item`). Now spawns outside the install directory, escapes CWD inside the swap script, waits for Chromium child processes, preserves `Scrim Tools.lnk`, launches with `-WindowStyle Normal`, and writes diagnostic progress to `%APPDATA%\Scrim\updater.log`.
- **Zoom-Out Cap Consistency**: Enforced `game.view` zoom-out caps in all non-Sandbox matches even when Fog of War is disabled, and fixed exiting a vehicle, manned emplacement, or drone bypassing the foot-view zoom cap.
- **Script SQLite Worker Latency**: Avoided per-commit `fsync` stalls in the script SQLite worker while keeping atomic rollback journaling intact.

## [0.4.1.2] - 2026-12-08

### Fixed

- Always query GitHub Releases live on fresh app boot (instead of serving a stale 12-hour cache across restarts), shortened in-session update-check caching to 15 minutes without caching transient HTTP failures, and added a manual **Settings › Game › Diagnostics › Check for updates** action.
- Pointed the **Export bug report** link (and bundled `README.txt`) directly to the `bug_report.yml` GitHub Issue Form prefilled with platform, build version, GPU summary, and archive filename.

## [0.4.1.1] - 2026-12-08

### Changed

- Adopted the machine-enforced 4-segment versioning rulebook (`MAJOR.MINOR.PATCH.HOTFIX`, documented in [docs/VERSIONING.md](docs/VERSIONING.md)) across `tools/release.ts`, `.github/workflows/release.yml`, the desktop auto-updater, and version checks (with full backward comparison compatibility for legacy `0.1.0`–`0.4.1` releases).

## [0.4.1] - 2026-12-08

### Added

- **In-App Click-to-Update Auto-Updater (Windows & Linux)**: Desktop builds now update directly from GitHub Releases via the Main Menu footer (`UPDATE TO vX.Y.Z` → live download progress → `RESTART TO UPDATE`). Downloads enforce a strict GitHub HTTPS allowlist, verify the archive against `SHA256SUMS.txt`, verify the staged build's `resources/integrity.json` before swapping, and apply a rollback-safe atomic folder swap (automatically falling back to the GitHub Releases link on dev/check, read-only, or itch.io-managed installs).
- **Local Zero-Telemetry Bug-Report Export**: Added **Settings › Game › Diagnostics › Export bug report** in the desktop app. Writes a local archive (`<userData>/bug-reports/scrim-bug-report-<timestamp>.zip`) bundling `README.txt` (with GitHub Issues submission instructions), `report.json` (version, GPU, integrity, and sanitized settings), a redacted 128 KB `scrim.log` tail, and the latest `.scrim-replay` (up to 2 MB), reveals it in the file manager, and provides a one-click **Open GitHub Issues ↗** link.
- **Release Workflow & Main Menu Screenshot Automation**: Added [docs/RELEASE-CHECKLIST.md](docs/RELEASE-CHECKLIST.md) and `bun run media:menu` (`tools/capture-main-menu.ts`) wired into `tools/release.ts` so every release refreshes the README Main Menu hero screenshot.

### Changed

- Refocused [README.md](README.md) around Scrim's custom engine, custom-game platform/creator studio, and security architecture (removing mode/map/keybinding manual tables), refreshed [docs/media/main-menu.png](docs/media/main-menu.png), and synced [docs/plan/README.md](docs/plan/README.md) with shipped v0.4.0 milestones.

### Fixed

- Fixed layout and footer overlap edge cases across **Host Setup**, **Play Setup**, **Join a Server** (LAN/recents list), and **Settings** at `1280×720` and `1920×1080`.
- Fixed `ViewerBar.dispose()` leaking its `DEBUG_EXT.viewer` debug registration across sessions.

## [0.4.0] - 2026-12-07

### Added

- **Scrim Surface (Full Sandboxed Custom UI)**: Custom game packages can now ship a full HTML/CSS/TypeScript UI under `ui/` inside `.scrimpack` (with automatic `ui/*.ts` → `ui/*.js` transpilation and `scrim-ui.d.ts` IntelliSense). Runs inside a strict CSP transparent `<iframe>` (`/__surface`, `sandbox="allow-scripts"`, `connect-src 'none'`) with pointer pass-through, `Shift+F8` toggle, `game.custom_ui` setting, heartbeat watchdog, **SyncTables** (`tables.set` / `setFor` / `setTeam` with strict interest scoping), bidirectional typed events (`ui.send` / `ui.on`), and the `ScrimUI` client SDK (`tables`, `self`, `match`, `roster`, `worldToScreen`, `assetUrl`).
- **4-Tier 3D Graphics, VFX, Shaders & Custom 3D Models Modding**:
  - **Post-Processing, Atmosphere & Camera API (`graphics.*`)**: Per-match and per-player color grading (grayscale/noir, contrast, bloom, tint, split-tone, hue shift, sepia, invert, posterize, pixelate, scanlines, vignette, grain, chromatic aberration, blur), fog/sun/ambient atmosphere overrides, and camera zoom/offset/roll/shake/flash.
  - **Validated Custom GLSL Post Shaders (`shaders/*.frag`)**: Ship custom fragment shaders with static GLSL safety validation (no `while` loops, bounded iterations & texture taps), runtime GPU watchdog, and a `video.custom_shaders` Settings toggle.
  - **Custom VFX, Dynamic 3D Lights, Beams & Decals (`data/vfx.json`, `vfx.*`)**: Multi-layer particle/shockwave/flash/decal recipes plus persistent dynamic 3D point/spot lights, 3D beams, and world decals wired directly into Scrim's WebGL2 pipeline.
  - **Custom 3D SDF Models (`data/models.json`, `models.*`)**: Author brand-new 3D weapons, props, actors, and buildings from SDF primitives and PBR/emissive materials packed dynamically into the WebGL2 model atlas, with a **3D Models** editor in **Scrim Tools**.
- **PRISM Reference Example Package**: Added `examples/packages/prism-showcase` demonstrating all 4 3D graphics/VFX tiers, 3 custom GLSL shaders, 3 custom 3D SDF weapons, persistent arena lights/beams, bot squad command, and a full Scrim Surface tactical HUD on Dust Yard.
- **Battle Royale (`Riverbend`, 768×768 m)**: Added shallow/deep water, swimming and vehicle sinking, the 768×768 `riverbend` map with 32×32 HPA* routing, plane drop, shrinking storm zone + post shader, seeded loot & airdrops, 64-bot BR AI, BR HUD, and `M` full-map overlay.
- **Harbor Strike, Heist Security & 5 New Buildings**: Added the `harbor-strike` 5v5 competitive bomb-defusal map, Heist sweeping security cameras (fuse-box power-down, LOS/smoke/darkness-aware), breakable windows, extraction beacon, and 5 new buildings (**Smoke Stack**, **Respawn Beacon**, **Rune Ward**, **Sun Mirror**, **Bone Obelisk**).
- **Zero-VPS Networking**: Added desktop **UPnP auto port-forwarding** when hosting, **Reconnect & Seat Hold** (`mp.seat_hold_s`) with reconnect tokens, and an **End-of-Match Map/Mode Vote** (`sv.map_vote`).
- **Scrim Tools, Hammer Power Tools, Custom Items & Bot AI API**: Added Hammer symmetry/mirror editing, multi-select copy/paste/duplicate, vehicle placement, one-click `.scrimpack` export, zero-code **Custom Items (`data/items.json`)** editor, the **Bot AI scripting API** (`bot.moveTo` / `attack` / `hold` / `follow` / `setRole`), and automatic `scrim.d.ts` + `scrim-ui.d.ts` + `tsconfig.json` scaffolding.
- **Client Install Integrity & `sv.pure` (`PROTOCOL = 18`)**: Enabled native Electron FuseV1 hardening (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, disabled `RunAsNode` / `NODE_OPTIONS` / `--inspect`), build-time `resources/integrity.json` SHA-256 verification on boot with shell warning badge, and opt-in `sv.pure` / `sv.pure_hash` server door enforcement (`--pure`, `--pure-hash`).
- **Custom Games Search & Pagination**: Added live search and 10-per-page pagination to **Play → Custom** and **Host → Custom**.

### Changed

- Stripped 54 unused Chromium browser-chrome locale `.pak` files from desktop packages (keeping `en-US.pak` and full Unicode `icudtl.dat`), shrinking desktop installs by ~48 MB.
- Removed the `NO FOG OF WAR` and `MOONLIGHT XX %` clutter pills from the top-center match HUD across all modes.
- Aligned Custom games menu badges (`PACKAGE` / `EXAMPLE`) into a clean right column with ellipsis truncation and clear spacing above the footer.
- Suppressed the top-right `Game actions` overlay when a custom game ships its own active Surface UI.

### Fixed

- Fixed clicking or dragging controls inside a custom Surface UI iframe triggering auto-pause in fullscreen solo play, and ensured pointer exit / button release returns keyboard focus to the game.
- Fixed CommonJS bundling in Electron main (`import.meta` guard + `"type": "commonjs"`) and anchored Scrim Tools/Hammer status toasts cleanly at the bottom-right.
- Hardened Windows CI test sharding, UDP socket test isolation, and SQLite cold-DDL timeouts.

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

[Unreleased]: https://github.com/catinrage/scrim/compare/v0.5.2.0...HEAD
[0.5.2.0]: https://github.com/catinrage/scrim/compare/v0.5.1.0...v0.5.2.0
[0.5.1.0]: https://github.com/catinrage/scrim/compare/v0.5.0.1...v0.5.1.0
[0.5.0.1]: https://github.com/catinrage/scrim/compare/v0.5.0.0...v0.5.0.1
[0.5.0.0]: https://github.com/catinrage/scrim/compare/v0.4.5.0...v0.5.0.0
[0.4.5.0]: https://github.com/catinrage/scrim/compare/v0.4.4.0...v0.4.5.0
[0.4.4.0]: https://github.com/catinrage/scrim/compare/v0.4.3.2...v0.4.4.0
[0.4.3.2]: https://github.com/catinrage/scrim/compare/v0.4.3.1...v0.4.3.2
[0.4.3.1]: https://github.com/catinrage/scrim/compare/v0.4.3.0...v0.4.3.1
[0.4.3.0]: https://github.com/catinrage/scrim/compare/v0.4.2.0...v0.4.3.0
[0.4.2.0]: https://github.com/catinrage/scrim/compare/v0.4.1.2...v0.4.2.0
[0.4.1.2]: https://github.com/catinrage/scrim/compare/v0.4.1.1...v0.4.1.2
[0.4.1.1]: https://github.com/catinrage/scrim/compare/v0.4.1...v0.4.1.1
[0.4.1]: https://github.com/catinrage/scrim/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/catinrage/scrim/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/catinrage/scrim/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/catinrage/scrim/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/catinrage/scrim/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/catinrage/scrim/releases/tag/v0.1.0
