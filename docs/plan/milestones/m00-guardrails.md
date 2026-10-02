# M0 — Rename to Scrim, guardrails and toolchain *(size M; blocks everything)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Trimmed, and the trimmed part is **done** (`track/toolchain`, landed 2026-10-01): M0.1
(Bun 1.4.2, TypeScript 7.0.2 and `@types/bun` pinned; a test names a wrong Bun), M0.3 (test definitions, kinds and modes
leave the registries with their file: `tests/test-defs.ts`, `tests/test-kinds.ts`, with a lint; plain `bun test` passes
in one process), `bun run check`, the merge gate in the repo (`tools/merge-gate.sh`, `bun run gate`), M0.15, and a
nightly/manual GitHub workflow (the repo is private, so no Actions run per merge). M0.2 is done, except the desktop app's
own name (`track/desktop-scrim`, in progress). M0.5 is replaced by the renderer guard
in M1 (probe draws, GL errors read, `desktop:check` failing on them): the primary client is the desktop app on Vulkan
(D16), and no GLSL validator is installed here. The rest (M0.6–M0.14) waits until a milestone needs it; M0.14 (hiding the
debug API) goes with the client/server split.

**Build hygiene (`track/build-clean`, done 2026-10-02).** M0.7 in part, and what the owner's question about shipping
the source asked for: the packaged app holds its minified bundle and nothing else (no source, tests, tools, docs or
maps; `main.js` and `preload.js` are minified too; `tools/shipped.ts` lists what may ship and a build fails on anything
else); GLSL comments are stripped from production bundles (every program keeps the same tokens, features and variants:
a test); `bun run build` type-checks first and `bun run start` serves `dist/`. `THIRD-PARTY-NOTICES.md` (fdlibm, the
fonts, Electron and Chromium, the runtime dependencies) ships and is held against the bundled fonts by a test. One
copyright line: `package.json`'s `author` (empty: "© 2026 the Scrim authors" until the owner fills it in);
`"license": "UNLICENSED"`, no LICENSE file. A build number (`0.1.0 (commit, date)`; "dev" on the dev server). A content
security policy on every `app://` response and in `dist/index.html` (scripts from self only; style attributes, `data:`
images and fonts, and sockets to any address allowed). **Left:** assets compressed ahead of time, source maps kept
outside `dist/`, Electron's 55 locale packs (49 MB), and M0.14 (no `window.__scrim` in a production page — with the
hardening of M8b; note that the shot harness cannot drive a production page under the policy and runs on the dev
server).

---

**Goal:** the project carries its new name everywhere, and "green" is reproducible and enforced, so every later change is protected.

**Order:** M0.2 (the rename) is done. Merge it first; then M0.1 runs alone, and after it M0.3–M0.15 can run in parallel.

- [ ] **M0.1 Pin the toolchain** (A/K3).
  - Add `packageManager`, `engines.bun` and `.bun-version` with the exact Bun version (D13).
  - Move `typescript` to `devDependencies` at an exact version (7.0.2 installs today), and pin `@types/bun` (it is `"latest"` today).
  - Use one test command everywhere (README and CLAUDE.md disagree today).
- [x] **M0.2 Rename the project from Echo Strike to Scrim** (D15). **Done** in commit `7688837` on branch `claude/brave-mendel-560gb5`, ahead of M0.1. `bun.lock`'s root `name` was edited by hand (Bun 1.3.11 can't write lockfile v2); M0.1 regenerates it with the pinned Bun. Verified: golden master byte-identical, suite unchanged (the same 3 known failures on Bun 1.3.11), and in Chromium the title reads "Scrim", `window.__scrim` is present and settings saved under the old key load and move to the new one. Owner actions below are still open. The original brief follows for reference. One branch, one agent, an announced merge freeze. Re-run the inventory greps first; the counts below are as of `b8c285b`.

  **Inventory of what changes:**

  | What | Where (today) | Change to |
  | --- | --- | --- |
  | Package name | `package.json:2` `"name": "echo-strike"`; `bun.lock` records it | `"scrim"`; regenerate `bun.lock` **with the Bun version pinned in M0.1** |
  | Page title and boot screen | `src/index.html:6` (description meta), `:8` (`<title>`), `:19` (eyebrow text) | "Scrim" (e.g. `<title>Scrim</title>`; description "Scrim — a top-down tactical sandbox and the games built on it.") |
  | Dev server log line | `index.ts:15` ("Echo Strike is running at …") | "Scrim is running at …" |
  | Debug API global | `window.__echo`, about 1,866 occurrences: `src/main.ts:2,24,104`; ~37 in `src/client/`; one each in `src/ui/gpu-readout.ts`, `src/render/renderer.ts`, `tests/ui-gpu-readout.test.ts`, `tools/shot.ts` and `tools/render-sounds.ts`; ~1,773 inside strings in `tools/scenarios/`; 5 doc comments in `src/audio/catalog*.ts`; ~42 in the docs (`README.md`, `PLAN.md`, `docs/`) | `window.__scrim` everywhere. Optionally keep `window.__echo` as a deprecated alias for one milestone, then delete it. |
  | Debug API type | `EchoDebug` (`src/main.ts:24`, `src/client/debug.ts`) | `ScrimDebug` |
  | Saved preferences key | `src/ui/prefs.ts:16` `PREFS_KEY = "echo-strike:settings:v1"`; scenarios writing it: `tools/scenarios/ui-live.ts:262,267` and the check at `tools/scenarios/ui.ts:141` | `"scrim:settings:v1"`, with a **one-time migration**: if the new key is missing and the old one exists, copy it across and delete the old key. Add a unit test so players' saved settings survive the rename. |
  | Temporary and output folders | `/tmp/echo-strike-shots` (`tools/shot.ts:33` and ~9 scenarios); `/tmp/echo-strike-sounds` (`tools/render-sounds.ts:24`); `${tmpdir()}/echo-strike-golden` (`tests/golden/golden.test.ts:41`) | `scrim-shots`, `scrim-sounds`, `scrim-golden` (M0.10 and M0.12 later move these to per-run `mkdtemp`) |
  | Comments naming the project | `src/audio/echoes.ts:9`, `src/audio/engine.ts:6`, `src/client/fade.ts:3` ("Echo Strike adds…") | "Scrim adds…" |
  | Living docs | `README.md`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/tracks/*.md`, `docs/design/foundation.md` | "Echo Strike" → "Scrim", `__echo` → `__scrim` |
  | Historical docs | `PLAN.md`, `docs/plan-status.md` | Keep the text, and add one header line: "Historical — written when the project was called Echo Strike." |
  | Names introduced by this plan | — | Always the new prefix: `SCRIM_BENCH`, `window.__scrim`, `scrim:` storage keys, `scrim-*` folders |

  **Must NOT change.** In `src/audio/`, "echo" means **acoustic wall echoes**, not the brand. Leave these alone:
  - `src/audio/echoes.ts` (the file name)
  - `EchoTap`, `EchoMap`, `echoTaps`
  - `ECHO_RADIUS`, `ECHO_RAYS`, `ECHO_TAIL`, `ECHO_FAR`, `ECHO_MID`, `ECHO_LEVEL`
  - "echoes" in audio docs and comments

  Also leave the "Sonic Sense" references alone, and never hand-edit the golden-master logs: re-run them, and they must stay byte-identical, since the name appears in no sim output.

  **How:**
  1. Write the rename as a script (e.g. `tools/rename-to-scrim.ts`) with an explicit list of files and patterns, so it can be re-run and reviewed.
  2. Run it, then fix the leftovers by hand.
  3. Delete the script in the same PR, or keep it under `tools/archive/`.

  **Owner actions outside the repository:**
  - Rename the GitHub repository (e.g. `catinrage/echo-strike` → `catinrage/scrim`). GitHub redirects the old URLs, but local clones should update their `origin` remote.
  - Check that "Scrim" is clear to use: trademarks, Steam, the domain, the npm package name, the GitHub organisation.
  - Fix the public spelling (Scrim vs SCRIM) and a short tagline.

  **Done when:**
  - `grep -rniE "echo[ -]?strike|__echo|EchoDebug" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist .` finds only the historical docs (and the deprecated alias, if kept).
  - The golden master is byte-identical.
  - `typecheck`, tests and build pass.
  - The shot harness runs at least the core scenarios through `window.__scrim`.
  - A settings object saved under the old key loads after the rename.
- [ ] **M0.3 Test isolation** (A/K2).
  - Make "every X has a look/definition" completeness tests skip ids starting with `TEST_PREFIX`.
  - Turn module-level test registrations (`AREAS.add(...)` at import time in `tests/sim-bot-kit.test.ts`; seven other files) into a `withTestDefs()` helper that unregisters in teardown. Add `Registry.remove` for test use only, or build per-test registries.
  - Move `TEST_TEAM_DEFS` out of the production `TEAMS` registry (`src/sim/content/index.ts:69`).
  - Make CI run the suite **both** in one process (plain `bun test`) and isolated (`bun run test`), to catch order dependence.
- [ ] **M0.4 CI** (A/K1). Add a GitHub Actions workflow:
  - `oven-sh/setup-bun` (pinned), `bun install --frozen-lockfile`, `bun run typecheck`, `bun run test`, `bun run build`
  - caching
  - required status checks and branch protection on `main` (or a merge queue)
  - a `"check"` script, and an optional pre-push hook that runs it
- [ ] **M0.5 Shaders in CI** (A/K4).
  - A script enumerates `Renderer.programSpecs()` (all programs and `#ifdef` variants) over the existing null-GL proxy and compiles each with `glslangValidator` (GLSL ES 3.00; `apt install glslang-tools`).
  - A Playwright job runs headless Chrome with SwiftShader on `?shaderbench=1` and fails on any program error.
  - Optional: a Windows runner with `--use-angle=d3d11-warp` to cover FXC.
- [ ] **M0.6 Static checks** (A/K17, K18, J1, J2).
  - An **import-cycle test** using `Bun.Transpiler.scanImports` over `src/`. Start with an allowlist of today's cycles, which M2 and M4 burn down.
  - **Layer rules:**
    - `src/sim` imports no client, render, ui or audio code.
    - `render` importing `client` is allowlisted until M4.4.
  - `noUnusedLocals: true` in `tsconfig.json`.
  - A lint test forbidding `Math.random`, `Date` and `performance.now` in sim code.
  - Rebuild the item-id lint (`tests/looks-lint.test.ts`) from `ITEMS.all` instead of the original 8 ids.
  - Make glob-based lints assert a minimum number of files found.
- [ ] **M0.7 Build and serve** (A/K6).
  - `build` runs `tsc --noEmit` first.
  - Emit external sourcemaps (not served publicly).
  - Strip GLSL `//` comments from shader strings at build time (~43 KB).
  - Keep the font licence comment.
  - `start` serves `dist/` with immutable cache headers and pre-compressed (gzip/br) assets, instead of re-bundling `src/index.html`.
- [ ] **M0.8 Dev server hardening** (A/K5).
  - `Bun.serve({ hostname: process.env.HOST ?? "127.0.0.1" })`.
  - Mount `/__bench` only when `SCRIM_BENCH=1`.
  - Set `maxRequestBodySize`; require `Content-Type: application/json` and same-origin `Sec-Fetch-Site`; cap `files` count and size.
  - Unit-test `safeFileName`.
- [ ] **M0.9 No hand-merged registries** (A/K8).
  - `tools/scenarios/index.ts` auto-discovers scenario modules with `Bun.Glob`.
  - Remaining shared lists get one entry per line.
  - A test asserts every exported scenario group is registered.
  - Plan to split `src/sim/events.ts` and `src/audio/cues.ts` per kit (done in M4).
- [ ] **M0.10 Portable shot harness** (A/K7, K16).
  - `CHROME_PATH`, falling back to Playwright's `channel: "chrome"`.
  - An exclusive lockfile so only one browser runs at a time.
  - A per-run `mkdtemp` output directory.
  - `holdUntil` fails instead of logging.
  - A strict first-frame time budget when the GPU isn't shared.
  - Document WSL, Linux and macOS.
  - Start moving string scenarios to typed `page.evaluate(() => window.__scrim!…)`.
- [ ] **M0.11 Agent and contributor docs** (A/K9, K10, K13).
  - Rewrite `CLAUDE.md` as a short index: read this plan, the current milestone, `docs/ARCHITECTURE.md` contracts; the commands; the Bun version; the rules in §7. Make Sonic Sense (the sister project, at a path on the owner's machine) optional via `SONIC_SENSE_DIR`.
  - Add `CONTRIBUTING.md` (setup, prerequisites, golden master, harness).
  - Label `PLAN.md`, `docs/plan-status.md` and finished `ROADMAP.md` phases as historical, "as of b8c285b".
  - Add a **docs-link test**: backticked `src/…` paths and symbols in docs must exist.
- [ ] **M0.12 Golden master policy** (A/K14).
  - `.gitattributes`: `tests/golden/recorded/*.log -diff merge=binary linguist-generated`.
  - Record the platform (Bun version, arch) in the log header.
  - Write failure output to `mkdtemp`.
  - Re-record only in a dedicated commit stating why (§7).
- [ ] **M0.13 Test tiers** (A/K15). Move long soak tests (~45 simulated minutes, 20–120 s timeouts) to `bun run test:soak`, run nightly in CI, and keep short smoke versions in the default suite.
- [ ] **M0.14 Debug API gating** (A/H7). Install `window.__scrim` (the debug API), the shader bench client and boot reporting only in dev builds or with `?debug`, using a build-time define. Keep the harness working on dev builds.
- [ ] **M0.15 Fix `.gitignore` gaps** (A/K19).

**Acceptance:**
- The project is named Scrim everywhere except the historical docs (M0.2's grep), and saved settings survived the rename.
- CI is required and green on `main`.
- `bun test` (single process) and `bun run test` both pass.
- Every shader and variant compiles in CI.
- The cycle and layer checks run (with allowlists).
- The dev server binds to localhost by default.
- The docs-link test passes.
- The production build has no `window.__scrim`.
