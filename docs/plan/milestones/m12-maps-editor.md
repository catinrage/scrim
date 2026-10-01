# M12 — Map format v2 and editor *(size L; after M4)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Later, after networked play. Unchanged.

---

- [ ] **M12.1** JSON map schema v2 (§5.14), with versioning and migrations. The builder emits v2. Convert dust-yard, dust-valley and test-yard.
- [ ] **M12.2** Validation in CI for every map: spawns, reachability, objectives, bounds, texture limits.
- [ ] **M12.3** In-browser editor (`?editor`):
  - paint tiles, heights and materials
  - place props, lights and placements (a palette per package)
  - undo and redo
  - test-play through the local server
  - save and load files
  - export into a server package
- [ ] **M12.4** Navigation hints and bot waypoints; minimap generation.

**Acceptance:** "Dust Strike" (M6) can be edited and re-validated in the editor, and every map passes validation in CI.
