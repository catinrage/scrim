# M1 — Known-defect burn-down *(size L; parallel tracks; after M0)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Not a burn-down of everything. Doing now: the high-severity items and their cheap
neighbours — sim (A1, A2, A3, A4, A10, A12: `track/sim-reds`), client (C1, C2, C3, D1, D2, F1, F2, G1:
`track/client-reds`), renderer guard (E1, E2, E3 and a context-loss screen: `track/render-guard`). Bots (B1–B5) follow
with M2.3. Everything else is fixed when someone is in that file anyway, or when a game needs it. Re-verify each defect
first: the audit is of `b8c285b`. The register is [../defects.md](../defects.md).

---

**Goal:** fix the confirmed high and medium defects that don't need architecture changes, each with a regression test. Details are in Appendix A.

- [ ] **M1.a Sim gameplay:**
  - A1 run-over every tick
  - A2 drone bomb over roofs (then unify roofs in M2.5)
  - A3 vehicles and drones moving during a freeze (also H8)
  - A4 grenades through hulls
  - A5 minimal round reset (leave seats on respawn; honour `roundScoped` in `nextMatch`)
  - A6 respawn delay bypass
  - A10 NaN damage guard
  - A12 drone falls through roofs
  - A13 exit fallbacks
  - A14 hulls ignore non-soldier bodies
  - A17 semi-auto rpm
  - A19 belt eviction
  - A20 melee `press` and reload
  - A22 LOS asymmetry
  - A23 shared default rules
  - A24 status-phase iteration
  - B4 dry chainsaw
  - B6 gear toggles mid-fight
- [ ] **M1.b Visual:**
  - D1 corpse frozen mid-fall
  - D2 vehicle spring explosion
  - D4 set-down pop
  - D5 phantom grenade
  - D6 hand reach (add a reach test per look)
  - D7 reload keys per sim stage
  - D8 falls vs hulls
  - D9 `pow(negative)` and a NaN guard before bloom
  - D10 trail spawning
  - D11 hits before the tracer
  - D13 afterimage on resize
  - D14 HDR clear
  - D15 time wrap
  - D16 column-blast shake
  - D17 drone-feed HUD overlap
  - D18 seeded randomness in client systems
  - D20 A/B tools
- [ ] **M1.c Renderer robustness:**
  - E1 probe draws and `getError()`; **fail-closed occlusion**
  - E2 optional programs non-fatal
  - E3 no blocking pre-warm without `KHR_parallel_shader_compile`
  - E4 WebGL context restore
  - E11 renderer teardown (`Renderer.dispose()`, owned quad buffers, a bounded body scratch), which E4 needs
  - E9 `MAX_TEXTURE_SIZE`
  - E10 texture-unit table
  - E12 portal blank texture
  - E6 a pass-state helper (start)
- [ ] **M1.d Budgets and audio:**
  - F1 particle budgets
  - F2 timed-light cap
  - F5 minigun body-hit cues
  - G1 audio while paused or hidden
  - G7 interrupted audio context
  - G8 tinnitus volume
- [ ] **M1.e Input and UI:**
  - G2 gamepad disconnect
  - G4 URL options
  - G6 trackpad wheel
  - G9 team colour escaping
  - G10 long names
- [ ] **M1.f Error isolation** (G3). In production, wrap each client system's `update`/`draw` and each entity renderer so a throw disables that system and reports it once. Keep sim and core-renderer errors fatal. Add global `error` and `unhandledrejection` hooks. Queue DOM-initiated sim actions into the frame (the full fix is in M3.1).
- [ ] **M1.g Test fixtures** (K12, K20):
  - a fake `AudioContext` (counts nodes; records param targets)
  - particle pools with budget < capacity
  - night and thermal fog tests
  - happy-dom (optional) for view tests

**Acceptance:**
- Every listed defect has a failing-then-passing regression test.
- Appendix A statuses are updated.
- No new runtime import cycles.
