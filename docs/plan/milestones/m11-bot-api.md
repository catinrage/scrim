# M11 — Bot scripting API *(size M; after M10 and M2)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Later, after networked play. Unchanged.

---

- [ ] **M11.1** `registerBrain(id, { think(view: BotView, memory): Command })`, where `BotView` is perception-filtered. Helpers: paths, cover finder, line of sight to a point, objectives. Think rate and CPU budget per bot.
- [ ] **M11.2** Port the built-in soldier bot (or most of it) onto the API, to prove it is sufficient.
- [ ] **M11.3** Script brains through the M10 runtime, with the same isolation and budgets.
- [ ] **M11.4** Tools: a bot debug overlay (what it sees and hears, its path and intent); a headless bot-vs-bot arena runner with stats.

**Acceptance:** a sample custom brain plays Strike; the fairness tests (M2) pass for script brains too.
