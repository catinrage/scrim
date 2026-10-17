## SC1 decision (2026-10-17): QuickJS-ng in WebAssembly, one instance per script

**Recommendation: `quickjs-emscripten-core` 0.32.0 with `@jitl/quickjs-ng-wasmfile-release-sync` 0.32.0** (exact pins,
MIT). Each script gets its own wasm instance with a capped `WebAssembly.Memory`, and the interrupt handler gives it a
budget counted in interrupts, with a wall-clock backstop. The JSC `node:vm` context with a per-call `timeout` is the
measured runner-up. The host interface below is designed so that it can be swapped in later.

### What decides it
1. **Single player runs the `MatchServer` in the page** (`src/client/listen.ts`), so in V8 (Electron, browsers), and
   `node:vm` does not exist there. A native realm would mean two backends that behave differently. QuickJS-WASM is
   **one engine everywhere**: Bun on Linux, Bun on Windows (compiled exe), and V8 (Node 22) give the same digest bit
   for bit, and the same interrupt count too.
2. **Isolation that holds.** CPU, stack and memory are all stopped, and the next call works. No host object is
   reachable from the guest. In a `vm` context, any host function passed in leaks the host `Function`
   (`f.constructor`), and the context shares the server's heap: runaway memory grew **+400–670 MB in 300 ms** with
   no cap, and in the end that takes the server down.
3. **A deterministic budget is possible only with QuickJS.** The interrupt count was the same on every
   engine/OS/process (669 for this load; 719 with -ng). Wall-clock budgets are not deterministic, and the spike
   showed it: under load, 14 and 7 ticks overran in the Worker runs and **the digest changed**.
4. Speed is enough: about 0.6–1.3 M calls/s (the target is 100 k). The realistic 64-player load costs 0.5–1.1 ms per
   tick.

### Numbers
Medians of 5 runs, repeated in two invocations, shown as "run 1 / run 2". Load average was 4.0–6.6 on 16 cores
(another agent was building); the quiet figures were taken at load average 1.7. Calls/s are in millions.
Commands: `bun tools/script-spike/bench.ts --runs=5`, `determinism.ts`, `size.ts --windows`, `v8-check.ts`.

| | quickjs | **quickjs-ng** | vm-timeout | vm-direct (no budget) | shadowrealm | worker (spin) |
| --- | --- | --- | --- | --- | --- | --- |
| empty call | 1.35 / 0.82 (1.8 quiet) | 1.34 / 1.12 | 0.62 / 0.58 | 95 / 80 | 43 / 34 | 2.0 / 2.3 |
| call, 4 numbers | 0.82 / 0.61 (1.3 quiet) | 0.75 / 0.58 | 0.31 / 0.32 | 100 / 53 | 35 / 20 | 2.5 / 2.1 |
| call, small object (copied) | 0.29 / 0.19 | 0.33 / 0.24 | 0.51 / 0.49 | 39 / 32 | n/a (JSON) | 2.5 (packed) |
| call, JSON string | 0.31 / 0.26 | 0.33 / 0.31 | 0.47 / 0.37 | 4.5 / 3.4 | 4.6 / 2.9 | 0.9 |
| guest→host callback | 0.54 / 0.49 | 0.70 / 0.50 | 22 / 15 | 50 / 48 | 43 / 69 | 2.6 / 2.4 |
| guest compute (8 BFS, 64²) | 30 / 36 ms | 31 / 40 ms | 1.0 ms | 1.0 ms | 0.9–1.7 ms | 1.3–1.6 ms |
| **load**: 64 × 4 hooks + onTick, 3840 ticks: mean/tick | 0.97 / 1.12 ms (0.53 quiet) | 0.85 / 1.13 ms | 0.77 / 0.81 ms | 0.02–0.04 ms | 0.02 ms | 0.17–0.19 ms |
| load: share of a 15.6 ms tick; p99 | 6.2–7.2 % (3.4 quiet); 4.5–4.9 ms | 5.4–7.3 %; 3.9–5.3 ms | 4.9–5.2 %; 1.9–2.4 ms | 0.2 % | 0.1 % | 1.1 %; 0.6 ms |
| endless loop, 10 ms budget | stopped 10.5 ms | stopped 10.4–10.8 ms | stopped 10.7 ms (20 ms once under load) | stopped (timeout at load only) | **never** | stopped 10.2 ms, thread killed |
| deep recursion | stopped (InternalError) | stopped (RangeError) | stopped | stopped | stopped | stopped |
| runaway strings, 32 MB cap | **OOM at +32 MB**, 113–140 ms | **OOM at +32 MB**, 169–198 ms | no cap: +53–665 MB in 300 ms | same | never stops | no cap: +339–702 MB |
| startup: first / each script | 18–44 ms / 2.4–5.5 ms | 20 ms / 3.0–3.4 ms | 1–3 ms / 0.4–1.7 ms | same | 2–5 ms / 0.5 ms | 11–16 ms / 4–8 ms |
| same digest: twice, fresh process, Windows exe, V8 | yes (669 interrupts everywhere) | yes (719) | yes (not in V8: Bun only) | yes | yes | yes, unless the wall clock cuts a tick |
| added to `bun build --compile` | +0.53 MB | +0.53 MB (both together +1.06 MB on linux-x64 77.6→78.6 and windows-x64 82.1→83.2) | 0 | 0 | 0 | 0 |

Ruled out:
- **ShadowRealm** cannot be interrupted at all.
- **Worker + Atomics:** sync calls need busy-spinning on both threads to reach 2 M/s. With the futex alone it does
  **33 k calls/s**, below target. Spinning cores are not acceptable in desktop hosting, where the client runs on the
  same machine. It has no memory cap (Bun's Worker has no `resourceLimits`), and under load it overran and changed
  outcomes.
- **Lua-WASM:** excluded, because the language is decided (D4).

Plain QuickJS vs -ng: same speed and size. -ng is maintained more actively, has current ES features, reports stack
overflow as `RangeError` (as JSC and V8 do), and starts faster.

### Findings SC3 must build on
- **Do not use QuickJS's `setMemoryLimit`.** This build has no `malloc_usable_size`, so it counts 8 bytes per
  allocation whatever the size: a 4 MB limit let 120 MB of strings through. Cap the instance's own linear memory
  instead: `newVariant(base, { wasmModule, wasmMemory: new WebAssembly.Memory({ initial: 256, maximum }) })`. Past
  the maximum, malloc fails and QuickJS throws "out of memory", which the guest cannot catch (`rt-quickjs.ts`).
  Linear memory never shrinks, so a script stopped for memory loses its instance.
- **Compile the wasm once per process** (`WebAssembly.compile`), then instantiate it per script: 3 ms each, and
  16 MB of reserved linear memory each.
- **Embedding:** import the `.wasm` `with { type: "file" }`, read it with `node:fs/promises`, and `bun build
  --compile` embeds it. This was checked: the compiled exe ran from another directory on Linux and on Windows.
- **Budget:** count interrupts per tick per script; this is deterministic, about 40 per ms of guest work. Keep a
  wall-clock backstop as well (for example 4× the budget). If the backstop ever fires, record "script disabled at
  tick N" in the replay as an input, so the replay stays exact.
- **Guest speed:** the guest runs about 30× slower than JIT (BFS: 31 ms vs 1 ms). Heavy work (paths, line of sight,
  nearest-k, area queries) must be **host natives**, the SourcePawn model. Bot brains written in scripts then decide
  and call natives; they do not search grids themselves.
- **GC pauses:** QuickJS's p99 was 4–5 ms under load. Try `rt.runGC()` between ticks, or a lower GC threshold, and
  measure before 64-player soaks.

### The boundary it implies (SC2/SC3: keep it runtime-neutral)
- **Sync calls host→guest only for interventions** (damage before armour, cancel use…). Arguments are numbers (ids,
  amounts) and the result is a number or a small fixed record. Each crossing costs about 1 µs, so 64 players × 4
  intervention hooks is about 0.3 ms.
- **Observers are batched:** events go to scripts once the tick is whole (already the rule for sim listeners). Pack
  them as one call per tick per script (a flat number array or a short JSON string), never one call per event.
- **Entities are handles (numbers), never live objects.** The guest-side library bundled into each script gives the
  `scrim.d.ts` classes, for example `Soldier` whose getters call natives (`__n.hp(id)`). Plain values are copied:
  vectors as two numbers, records only when they are small. Objects and JSON cost 3–4× a numeric call, so keep them
  for setup and UI descriptions (SC4).
- **Natives:** a flat table of `name → (numbers | string) => number | string | undefined`, registered by name.
  `smath` and the dice are bundled into the guest as plain JS. smath is + − × ÷ √, so it gives the same bits in
  every engine; the dice draw from a new stream of their own in `src/sim/random.ts`, seeded by the host.
- **One `ScriptEngine` interface:** `load(src, file)`, `call(fn, …nums)`, `native(name, fn)`, `budget(interrupts,
  wallMs)`, `memory()`, `dispose()`. `tools/script-spike/runner.ts` is a sketch of it: the six runtimes here sit
  behind it unchanged. That lets a `vm` backend (JIT speed, Bun only, no memory cap) be added later for dedicated
  servers if script compute ever dominates.
- **Script state must live in host storage** (the storage and per-player data API, SC3). A QuickJS heap cannot be
  serialized, so snapshots and replay hashes (SC2) see only host-side state. Guest globals survive only by replaying
  from tick 0.
- **The deterministic environment** is a prelude that bans `Math.random`, deletes `Date`, `WeakRef`,
  `FinalizationRegistry`, `SharedArrayBuffer`, `Atomics`, timers and `eval`, and freezes `Math` (`guest.ts`). It was
  checked in every runtime.

### Risks
- **Interpreter speed** is the real cost. Heavy scripts (bot brains for 32+ bots) need natives and budgets. The
  fallback is the vm backend behind the same interface.
- **One maintainer.** quickjs-emscripten is MIT, the wasm is prebuilt, the pin is exact, and the files are 0.5 MB.
  A custom build (smaller INITIAL_MEMORY, `malloc_usable_size`) is possible but not needed.
- **16 MB of reserved memory per script:** fine for tens of scripts, not for hundreds.
- **Interrupt granularity** is about 25 µs of guest work, so budgets are coarse but deterministic. The count depends
  on the QuickJS version, so the replay must record the runtime version with the scripts' hashes.
- **Number formatting and sorting:** the digest mixes `String(x)` of floats, and it matched across engines. Running
  one engine everywhere also removes engine-specific `sort` orders for inconsistent comparators.
