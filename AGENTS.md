# Scrim — start here (every agent)

Scrim (formerly Echo Strike) is a top-down 2.5D tactical game and the base for more games: Bun + TypeScript,
hand-written WebGL2 and WebAudio, no engine or framework. The Windows desktop app (Electron on Vulkan) is the primary
client; the browser build is best effort.

1. **Read [docs/plan/README.md](docs/plan/README.md)**: what we are building, the decisions, the order of work, and the
   rules for every agent (§5). Then the milestone file you were given. Nothing else is required reading.
2. `docs/plan/repo-map.md` maps the code. Contracts are in `docs/ARCHITECTURE.md` (large: search it, don't read it
   whole). `PLAN.md` and `docs/ROADMAP.md` are history.

## Commands

```bash
bun install            # Bun 1.4.2 exactly (.bun-version); TypeScript and @types/bun are pinned in package.json
bun run dev            # the game; port 4433 on the owner's machine (PORT in .env), 3000 without it
                       # the page opens on the main menu; a URL with game options (?game=, ?map=, ?mode=, ?bots= …) or ?menu=0
                       # opens the match directly, ?menu=1 the menu whatever else it names (src/ui/shell/gate.ts)
bun run test           # the whole suite, 8 workers (about 5 s)
bun test <file>        # one file
bunx tsc --noEmit      # types (TypeScript 7); bun run typecheck also checks desktop/
bun run build          # type check, then the production bundle in dist/ (minified; tools/build-game.ts)
bun run start          # serves dist/ as it was built (never bundles: build first)
bun run check          # typecheck + test + build: what "green" means
bun run gate           # the merge gate, one round: every track/* branch whose merge is green lands on main
bun run gate --loop 300    # the same every 5 minutes (tools/merge-gate.sh; log: merge-gate.log in SCRIM_WT_DIR)
bash tools/land-one.sh track/<name>   # the lead lands one branch alone (scratch merge, tsc, suite); then `… go <head>`
bun tools/shot.ts <scenario> <outDir>               # screenshot harness; scenarios drive window.__scrim
bun tools/replay.ts record <file> [mode] [map] [bots] [seconds]   # a bot match as a replay file; `check <file>` plays it back
bun run desktop:build && bun run desktop:install    # the desktop app, a release (no window.__scrim: src/core/debug-gate.ts)
bun run desktop:build:linux    # the same app for Linux x64: release/Scrim-linux-x64/Scrim (a launcher script)
bun run desktop:build:check && bun run desktop:check    # a check app (release/check/, the harness in it), booted and reported
bun run server --port=4477 --game=tdm --map=dust-yard --bots=5v5    # a headless match server (--help lists the rest);
                       # join it: the menu's "Join a server", ?join=ws://HOST:4477&name=Ada, or Scrim.exe --query=join=ws://HOST:4477
bun run server:build   # the server as a program of its own: release/server/scrim-server.exe (Windows), scrim-server (Linux)
bun --cwd site run build       # build the VitePress SDK docs site (site/ → https://catinrage.github.io/scrim/)
bun run desktop:net    # two apps join one server and report what each sees of the other
bun run desktop:host   # one app hosts through its menu, a second joins the address it shows
bun run desktop:sound  # the app, muted, plays a scripted minute and its sound is metered (finite, in bounds, the rain heard)
bun run media:menu     # refresh docs/media/main-menu.png for the current version (required on every release)
bun tools/release.ts bump <hotfix|patch|minor|major|pre>  # machine-enforced 4-segment release bump (docs/VERSIONING.md)
```

## The rules, in short (full text: docs/plan/README.md §5)

- Work in your own worktree on a `track/<name>` branch; never touch the main checkout or other agents' branches.
- A merge loop lands `track/*` branches on `main` when the type check and the full suite pass. Merge `main` into your
  branch before you finish.
- Checks are cheap: your own tests and `tsc`; no perf runs unless that is the task. Screenshots: up to 5–6 for work
  that is seen (looks, UI, effects), each looked at once and judged honestly; none for work that is not.
- Golden master: re-record only in its own commit, with the reason.
- The sim is pure and deterministic: no `Math.random`, `Date`, `performance.now`; `state.ts`, `events.ts`, `command.ts`
  are append-only.
- The sim's maths is `smath` (`src/core/smath.ts`), never the transcendental `Math.*`, `Math.pow` or `**`: the same bits
  in Bun and in V8 (`tests/smath-lint.test.ts` names what to write instead).
- A new thing is a definition in a registry plus its look, never a special case by id.
- A new field of the state (a soldier's, an entity kind's, an item's, the state's own) gets its group in
  `src/sim/field-groups.ts` — public, presence, owner or server — or it does not compile. A new draw of the dice goes to
  its stream (`src/sim/random.ts`: gameplay, bots, cosmetic). A listener of the sim's events runs once the tick is
  whole, never inside it; the event's tick and number are its second argument.
- The game runs through a server, even alone: a `MatchServer` (`src/server/`) steps the sim, and the client's `Sim` is a
  replica that is never stepped or written. Client code reads `ctx.sim` and asks for changes with `ctx.dispatch`; it
  may only read what a client is sent (no bot minds, no server-group fields), and an action's answer is not there at
  once. A test that sets a scene in a running `Game` writes to `game.authority` (the server's sim), never to the
  replica. Every new event type gets its class for the per-client filter, as every new field gets its group.
- A test's own definitions, entity kinds and modes (`test-` ids) go through `withTestDefs`, `withTestKind` and
  `withTestMode` (`tests/test-defs.ts`, `tests/test-kinds.ts`), which take them out again: the suite must pass in one
  process too (plain `bun test`).
- All 11 first-party games (`games/`: `tdm`, `dm`, `elimination`, `sandbox`, `ctf`, `beacon`, `nightfall`, `strike`,
  `battle-royale`, `heist`, `basewar`) run on the blank `"scripted"` runtime via `"scrim"` v1.19 + `"scrim/std"`, and
  Scrim's default HUD (`src/ui/surface/std-hud/`) runs 100% inside the sandboxed Scrim Surface iframe (`window.ScrimUI`).
  SDK docs live in `site/` (`https://catinrage.github.io/scrim/`).
- Never lower the visual quality. Small modules (200–400 lines). No `console.log` in game code.
- Report in 10 lines or fewer.

## Bun, not Node

`bun <file>`, `bun test`, `bun build`, `bun install`, `bun run <script>`, `bunx <package>`. `Bun.serve()` serves HTTP
and WebSockets (no express, no `ws`); `Bun.file` instead of `node:fs` reads and writes; Bun loads `.env` itself. API
docs: `node_modules/bun-types/docs/**.mdx`.

## The look

Scrim is drawn like its sister project Sonic Sense (`../sonic-sense` on the owner's machine, optional reading): an
overhead perspective camera, walls ray-cast through a tile height field, procedural materials, SDF-drawn characters,
particles, bloom/ACES/grain/shock post-processing. New visuals follow what is already in `src/render/` and
`src/client/looks/`, and are checked with a screenshot.
