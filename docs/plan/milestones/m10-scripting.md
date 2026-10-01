# M10 — Scripting runtime and server script API v1 *(size L; after M4, M5, M3)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Later, after networked play. The language is decided by the owner: TypeScript/JavaScript
(D4). The spike in M10.1 only picks the runtime.

---

- [ ] **M10.1 Spike (decides D4):**
  - Compare QuickJS-WASM, Lua-WASM (wasmoon) and native-with-a-frozen-facade on: isolation (CPU, memory, interrupts), call overhead (target ≥ 100k handler calls/s), determinism, TypeScript authoring experience, startup, and package size.
  - Write up the decision.
- [ ] **M10.2 The F8 hook layer inside the sim:** pre/post step, damage, heal, spawn, death, item use, pickup, buy, chat, command, round phase. Ordered `HookList`s (`src/sim/hooks.ts` is the seed).
- [ ] **M10.3 `ScriptHost`:**
  - load, isolate and budget scripts
  - disable and report on throw or overrun
  - a deterministic environment (seeded RNG, tick time)
  - scripts run on the server only
- [ ] **M10.4 API v1** (§5.13): events, hooks, queries, actions, timers, storage, cvars and commands. A generated `.d.ts`; an API compatibility test suite; semver.
- [ ] **M10.5 Example scripts:** gun game, one in the chamber, knife arena, zombie infection (lite), low-gravity grenades, team balance.
- [ ] **M10.6 Docs:** a scripting guide and API reference.

**Acceptance:**
- The examples run on a dedicated server and in single player.
- An infinite loop or throwing script is stopped and reported while the match continues.
- The API compatibility suite passes.
