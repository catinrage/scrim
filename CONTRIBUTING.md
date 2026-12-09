# Contributing to Scrim

Thank you for your interest in contributing to Scrim! Please read [LICENSE](LICENSE), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and the **Contributor License Grant** below before opening a Pull Request.

> **Security issues:** Do **not** open a public issue or Pull Request for security vulnerabilities. Follow [SECURITY.md](SECURITY.md) to report them privately.

## Local setup

Scrim is built with **Bun**, **TypeScript**, hand-written **WebGL2**, and **WebAudio** with no external game engine.

1. **Install Bun `1.4.2` exactly** (pinned in `.bun-version` and enforced by `tests/toolchain.test.ts`).
2. **Fork and clone** the repository on GitHub (`https://github.com/catinrage/scrim`), in accordance with [LICENSE](LICENSE).
3. **Install dependencies and verify your environment:**

```bash
bun install
bun run dev          # Starts the local dev server (http://localhost:3000)
```

## Verification commands

Before opening a Pull Request, run the full verification checks:

```bash
bun run check                  # Full green check: typecheck + test suite + production bundle
bun run typecheck              # Type-check main app, desktop/, and examples/
bunx tsc --noEmit              # Quick root TypeScript check
bun run test                   # Full test suite (8 parallel workers)
bun test <file>                # Run a single test file
bun test --timeout 20000       # Run every test in one process (checks test isolation)
bun tools/build.ts             # Build production bundle into dist/
bun --cwd site run build       # Build the VitePress SDK docs site (https://catinrage.github.io/scrim/)
```

> **Building a custom game or addon instead of modifying the engine?** See the [Official Scrim SDK Documentation](https://catinrage.github.io/scrim/) and the 11 first-party scripted packages in [`games/`](games/README.md).

## Core engineering rules

Most architectural invariants are enforced by automated tests (`tests/conventions.test.ts`, `tests/smath-lint.test.ts`, `tests/third-party-notices.test.ts`, `tests/shipped-files.test.ts`). Keep these rules in mind:

- **Deterministic, pure simulation (`src/sim/`, `src/maps/`):**
  - Never use `Math.random`, `Date`, or `performance.now` inside the simulation or map builders. Use the seeded RNG streams in `src/sim/random.ts` (`gameplay`, `bots`, `cosmetic`) and simulation ticks (`state.tick`, `TICK_DT`).
  - Use `smath` (`src/core/smath.ts`) instead of transcendental `Math.*` functions, `Math.pow`, or `**` so simulation bits match identically across Bun (JavaScriptCore) and V8 (`tests/smath-lint.test.ts`).
  - `src/sim/state.ts`, `src/sim/events.ts`, and `src/sim/command.ts` are append-only.
  - Every new state field must declare its visibility group (`public`, `presence`, `owner`, or `server`) in `src/sim/field-groups.ts`, and every new event type must declare its per-client filter class.
- **Server-authoritative client/server boundary:**
  - Every match runs through `MatchServer` (`src/server/`), including single player. The client's `Sim` is a read-only replica that is never stepped or mutated directly; client code reads `ctx.sim` and dispatches commands via `ctx.dispatch`.
  - Never leak server-only or fog-of-war-hidden state to clients.
- **Data-first registries:**
  - Add new weapons, items, entity kinds, maps, or modes as definitions in their registries plus matching looks (`src/client/looks/`) — never special-case gameplay behavior by hardcoded id.
  - Register test-only definitions, entity kinds, and modes through `withTestDefs`, `withTestKind`, and `withTestMode` (`tests/test-defs.ts`, `tests/test-kinds.ts`) so the full suite passes cleanly in a single process.
- **Module size and logging:**
  - Keep modules small (aim for 200–400 lines; files under `src/`, `tools/`, and `tests/` must stay **under 800 lines**).
  - Never leave `console.log` calls in `src/` (tools may log).
- **Golden master replays (`tests/golden/`):**
  - Never re-record golden master logs inside a feature or bugfix commit. If an intentional simulation change requires updating golden logs, re-record them in a separate, dedicated commit explaining which scripts changed and why.
- **Visual quality & third-party notices:**
  - Never trade away visual quality. Verify visual, UI, or shader changes with screenshots and ensure shader budgets pass (`tests/shader-budget.test.ts`).
  - Any new bundled runtime dependency, font, or ported third-party code must be documented in `THIRD-PARTY-NOTICES.md` (`tests/third-party-notices.test.ts`).

## Pull Request workflow

1. Create a focused branch from `main` in your fork (`git checkout -b fix/short-description` or `feat/short-description`).
2. Keep commits small, clear, and green.
3. Add or update unit/integration tests for your changes (bug fixes should include a regression test).
4. Run `bun run check` and confirm there are no type errors, test failures, or build errors.
5. Open a Pull Request against `catinrage/scrim`, fill out the Pull Request template completely, and confirm the **License & Contributor Grant** checkbox.

For maintainers cutting a tagged release, follow [docs/VERSIONING.md](docs/VERSIONING.md) and [docs/RELEASE-CHECKLIST.md](docs/RELEASE-CHECKLIST.md).

---

## Contributor License Grant

Scrim is **Source-Available ("All Rights Reserved")** software owned by **catinrage** (see [LICENSE](LICENSE)).

By submitting a Pull Request, patch, bug fix, asset, documentation update, or any other contribution to `https://github.com/catinrage/scrim` (a **"Contribution"**), you agree to the following terms:

1. **License Grant:** You hereby grant **catinrage** a perpetual, worldwide, non-exclusive, irrevocable, no-charge, royalty-free copyright and patent license (with the right to sublicense through multiple tiers) to use, reproduce, modify, prepare derivative works of, publicly display, publicly perform, publish, distribute, and sublicense your Contribution, in whole or in part, as part of Scrim or any derivative or related project, under **any current or future license** (including proprietary, source-available, commercial, or open-source terms).
2. **Ownership & Authority:** You represent and warrant that:
   - Your Contribution is your original creation, or you have obtained all necessary rights, licenses, and permissions to submit it under these terms;
   - You have full legal authority to grant the license above (including any required employer or institutional approvals, if applicable); and
   - Submitting your Contribution does not infringe or violate any third-party intellectual property, confidentiality, or contractual rights.
3. **Retention of Your Copyright:** Except for the license granted above, you retain your copyright in your own original Contribution. Submitting a Contribution does not grant you any ownership interest in Scrim or any rights beyond those expressly stated in [LICENSE](LICENSE).
4. **No Obligation:** catinrage is under no obligation to accept, merge, maintain, or use any Contribution.
