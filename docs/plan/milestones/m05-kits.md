# M5 — Gameplay kits *(size XL; after M4)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Deferred and reshaped (D17): a kit is extracted from a working game, never designed
ahead of one. Rounds/phases, economy/shop and objectives come out of Strike; actors without hands, the detection meter
and guard brains out of Heist. Abilities, stats/modifiers, units and flow fields are for Lanes and stay unbuilt while
Lanes is parked (D19).

---

**Goal:** the building blocks that Strike, Heist, Lanes and battle royale need, each proven by a small test package.

- [ ] **M5.1 Actors and components** (§5.4); hooks typed on `Actor`; an actor without hands works (a test package with unarmed actors).
- [ ] **M5.2 Input action sets** (§5.5), `Command.target`, and a rebinding UI.
- [ ] **M5.3 Stats and modifiers** (§5.6); port `statusMod` uses.
- [ ] **M5.4 Abilities** (§5.7): an ability bar widget; bot hints.
- [ ] **M5.5 Economy and shop** (§5.8): a shop widget; `buy`/`sell` actions.
- [ ] **M5.6 Rounds and phases** (§5.9), building on `src/sim/teams/match.ts`; spectating; round history; completes A5.
- [ ] **M5.7 Objectives** (§5.10): carried items, plant/defuse channels, zones, structures, flags; radar and HUD markers as data.
- [ ] **M5.8 Units** (§5.4, §5.11): the `unit` entity kind, behaviours, flow-field group pathing.
  - Reuse A* buffers and cache static obstacles in grids. Fixes F8: today `findPath` allocates three map-sized typed arrays per call, and hazard replans happen every tick.
- [ ] **M5.9 Bot framework** (§5.11): a brains registry; `BotView`; think rate; CPU budget; the built-in soldier bot ported; difficulty as data.

**Acceptance:**
- Each kit has unit tests and a test package exercising it.
- The existing packages are unchanged (golden master).
- Perf budgets are met: 32 bots ≤ 1 ms per tick average on Dust Valley (measured today: 0.77 ms average, 9.4 ms worst).
