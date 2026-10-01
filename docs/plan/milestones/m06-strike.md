# M6 — Strike: the reference game *(size L; after M5 and M2; single player first)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Later, after Heist. A first test of it by another agent (`codex/dust2-defusal`) was
discarded by the owner the same day ("it was just a test"); nothing of it is in the tree. Strike will be built on
today's code when its turn comes, as the competitive game for networked play; rounds, economy and objectives are then
extracted from it as kits (D17). Decided by the owner: competitive Strike has no sandbox tools; they exist only in
practice mode (D22, M6.8).

---

**Goal:** a complete Counter-Strike-style bomb defusal, played 5v5 against bots.

- [ ] **M6.1 Rules (data; tune later):**
  - Attackers (raiders) vs defenders (task force).
  - 24 rounds, first to 13; halftime swap; optional overtime.
  - Freeze/buy 15 s; round 1:55; bomb fuse 40 s; plant 3.2 s; defuse 10 s (5 s with a kit); round end 5 s.
- [ ] **M6.2 Economy:**
  - Start $800, cap $16,000.
  - Kill rewards by weapon class (start from CS2's values; e.g. $300 default, SMG $600, shotgun $900, AWP $100, knife $1,500).
  - Round win $3,250 (elimination or time) / $3,500 (bomb exploded or defused).
  - Loss bonus ladder $1,400 → $3,400.
  - Plant bonus for attackers.

  These are initial values; verify them against current CS2 and keep them as data.
- [ ] **M6.3 Buy menu:**
  - Buy zones and buy time; categories; grenade limits.
  - Kevlar, kevlar + helmet (the helmet reduces the centre-hit multiplier, since the game's "headshot" is a centre hit), defuse kit.
  - Refunds within buy time.
  - Gamepad support.
- [ ] **M6.4 The bomb:**
  - Carried by one attacker; dropped on death; picked up.
  - Plants only in sites.
  - Beeps that speed up; a defuse channel that is interrupted by moving or being hit; detonation as a big blast.
  - Radar and HUD markers.
- [ ] **M6.5 Map "Dust Strike":** two sites, spawns and buy zones, built with the map builder (or Dust Yard adapted). Placements typed by the package.
- [ ] **M6.6 Strike bots:**
  - buying logic (eco, force, full)
  - roles (entry, support, lurker)
  - plant, defuse, retake, rotate, save
  - default and rush timings
  - per difficulty
- [ ] **M6.7 HUD:** money, the buy menu, the round timer, bomb state, alive counts, a scoreboard with money and K/A/D, round history, MVP, spectate UI.
- [ ] **M6.8 Practice mode** (sandbox tools allowed) vs competitive (no Give, no panel).

**Acceptance:**
- A full 5v5 bot match plays to completion.
- A soak of 50 matches has no stuck bots and no invariant violations (money ≥ 0, one bomb, round state consistent).
- Shot-harness stills of buy, plant, defuse and round end.
- A balance note in the package README.
