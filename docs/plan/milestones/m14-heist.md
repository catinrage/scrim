# M14 — Heist: the no-weapon game *(size L; after M5 and M2; co-op after M8)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** The next game after Strike, and the proof that Scrim is not only a shooter. Built on
today's code, single player first (D17); co-op once networked play exists. A short design note goes to the owner before
any building.

---

**Concept:** 1–4 thieves with **no weapons** against guard bots, at night. Light, darkness and noise are the mechanics.

- [ ] **M14.1 Thief actor:** no hands for guns. Tools:
  - lockpick (a channel)
  - noise maker (a throwable that emits a sound event)
  - light switches (map-interactive lamps)
  - smoke
  - flashlight on or off
- [ ] **M14.2 Guards:**
  - a brain on the M5.9 framework; patrol routes from the map
  - a detection meter from perception (partial visibility over time)
  - investigate sounds
  - alarm phase (converge, search)
  - flashlights
- [ ] **M14.3 Objectives:** safes and loot; extraction; fail if caught or the alarm runs out; a score (time, stealth).
- [ ] **M14.4 Map:** a night compound with lamps, switches, doors, cameras (optional).
- [ ] **M14.5 HUD:** the detection meter, noise rings (sound made visible), objectives.

**Acceptance:**
- A single-player level is playable start to finish.
- Guards never act on information they couldn't perceive (perception tests).
- Co-op works over the network once M8 is done.
