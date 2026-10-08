# Parked: Lanes, big worlds, battle royale, the tank

> **2026-10-08: big worlds (M16) and battle royale (M17) are un-parked by the owner (D29).** Their working plan and
> handoff is [battle-royale.md](battle-royale.md), which replaces the outlines below. Lanes and the tank stay parked.

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Parked by D19: no work, and no kits built for them, until the owner un-parks one. Lanes
was "just an idea" (D10); battle royale needs big worlds first; the tank is on hold by the owner ("ignore tanks for
now").

---

## M15 — Lanes: the top-down shooter-MOBA prototype *(size XL; after M5 and M8; gated)*

- [ ] **M15.1 3v3 prototype map:** 2 lanes plus a jungle camp; towers (structures that target with priority rules); a core.
- [ ] **M15.2 Creep waves:** units on the M5.8 framework, every 30 s, lane-following, aggro rules.
- [ ] **M15.3 Heroes:** 4 heroes, each with a weapon plus 3 abilities and an ultimate (M5.4). Stats (M5.3); levels 1–12; XP.
- [ ] **M15.4 Gold:** last hits and passive income; a shop with 6 item slots (M5.5); respawn timers that scale with level.
- [ ] **M15.5** Hero bots, a minimap, fog per team.
- [ ] **M15.6 Performance:** 6 heroes, 60 creeps and 8 towers at 64 Hz in ≤ 4 ms per tick on the server.
- [ ] **M15.7 Gate:** a playtest report, then a go/no-go decision on a full MOBA (5v5, 3 lanes, 10+ heroes), recorded in §4.

**Acceptance:** the prototype is playable against bots, the perf budget is met, and the decision is recorded.

## M16 — Big worlds *(size XL; after M4; needed for battle royale)*

- [ ] **M16.1** A chunked tile world (e.g. 64 × 64 m chunks) with a 1–2 km target size. Sim spatial structures sized for it.
- [ ] **M16.2** Chunked level textures (heights, wall distance, decals, melt) with streaming and an LRU cache. Respect `MAX_TEXTURE_SIZE`. Incremental uploads for changed tiles (fixes E8).
- [ ] **M16.3** Hierarchical pathfinding (HPA*); flow fields for groups; LOS and line queries that are cheap on big maps.
- [ ] **M16.4** Renderer chunk culling; minimap generation; memory budgets.
- [ ] **M16.5** `changeTile` bumps `map.version` only on shape changes, not hp-only changes, to avoid re-flooding every area (part of E8). Breakable walls become possible.

**Acceptance:**
- A 1 × 1 km test map runs 64 bots at 64 Hz within the server budget (≤ 8 ms per tick).
- Client frame time is no worse than on Dust Valley.
- Memory stays within budget.

## M17 — Battle royale *(size XL; after M16, M9, M5)*

- [ ] **M17.1** 64 players (then 100), solo and squads (teams of 1–4 with relations); bots to fill.
- [ ] **M17.2** Insertion: a plane path with a drop, or a vehicle start.
- [ ] **M17.3** Loot: weighted tables on item spawns; backpack and armour tiers (stats); inventory weight (it exists).
- [ ] **M17.4** A shrinking zone (the `zone` area kind exists in `src/sim/content/areas.ts`) with a schedule and damage; zone UI.
- [ ] **M17.5** Vehicles (they exist); a death cam and spectating; results screen.
- [ ] **M17.6** Interest management at scale; server tick and bot think budgets.

**Acceptance:** a 64-player match (bots plus a few humans) completes on a dedicated server within the tick and bandwidth budgets.
