# M13 — Content packs and distribution *(size M; after M4, M8, M12)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Later, after networked play. Unchanged.

---

- [ ] **M13.1** Server packages send their data (definitions, maps, data-defined looks, sound recipes, HUD layouts) after the handshake. The client caches by content hash and enforces size limits.
- [ ] **M13.2** The client validates received data against schemas, and rejects anything that isn't plain data (D5).
- [ ] **M13.3** Make every presentation type expressible as data: parametric models (already data), materials, icons (sanitised SVG or parametric), sound recipes, VFX styles (the fire, flash, tracer and casing styles are data today), HUD widgets (declarative).

**Acceptance:** a custom weapon defined only in a server package (data plus a server script for special behaviour) looks, sounds and works on an unmodified client.
