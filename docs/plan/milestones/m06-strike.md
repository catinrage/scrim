# M6 — Strike: the reference game *(size L; after M5 and M2; single player first)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Status (2026-10-06): A, B and C done; E's first piece (the bots play the bomb) done.** The bomb was reworked
after the owner played it: an item on key 8, planted by holding Fire in a site, the beep heard through walls and
drawn as nothing, keypad presses while planting; E defuses. A new round clears the map's marks and puts its pieces
back. Next: D (the buy menu), the rest of E (eco and force buys, roles, timings, balance: attackers win 60–80 % of
rounds today), F, G. Bots plant by `Command.slot` 8, the 0.6 s draw, then Fire held 3.2 s standing in a site, and
defuse by holding `BUTTON.Use` at the bomb.

**Status (2026-10-02, evening): started.** The owner said go ("can we start scrim strike now ?"). The three choices
below stand as the lead proposed them (the owner changed none): our own map in that family, CS2's rules as data with
a short match on offer, no sandbox tools outside practice. Under way: **A** with the buying's rules from **D**
(`track/strike-rules`: the round machine with a hook an objective plugs into, the money, the catalogue and the `buy`
action, the reset by `roundScoped`, a plain HUD, and the map's vocabulary in an early commit) and **C**
(`track/strike-map`: Dust Strike). **B** (the bomb) starts when the round machine is on `main`; then the buy menu,
the bots and the HUD together.

**Lead's notes (2026-10-02): the design note.** A first test of it by another agent
(`codex/dust2-defusal`) was discarded by the owner on 2026-10-01 ("it was just a test"); nothing of it is in the tree.
Strike is built on today's code (D17), single player against bots first; it becomes the competitive game for networked
play as M8 and M9 land, and rounds, economy and objectives are extracted from it as kits afterwards.

*What it stands on already:* 43 guns on CS2's numbers, hand grenades (HE, flash, smoke that bullets carve, molotov),
armour, walking and crouching in silence, dropped weapons picked up, hearing cut by walls, shared team sight, bots
that fight on what they saw and heard, Team Deathmatch's match clock and results, the menu and its setup screen, the
HUD kit, and Heist's channel actions (a lock picked over seconds is a bomb planted over seconds).

*What is new:* rounds, money, the buy menu, the bomb, a two-site map, bots that play the objective, the Strike HUD,
watching a teammate while dead.

*Three choices the owner can change:*
1. **The map is our own**, in the family everyone knows: a desert town, three lanes, two sites, a long flank, a mid
   with a door, a short way up and tunnels — scaled to the overhead camera. Not a tracing of de_dust2 and not its
   name: both are Valve's, harmless in a private test and a liability the day the game is public. Working name:
   Dust Strike.
2. **CS2's rules as data** (M6.1, M6.2 below): first to 13 with a swap at half, freeze 15 s, round 1:55, fuse 40 s,
   plant 3.2 s, defuse 10 s (5 s with a kit), start $800. The setup screen also offers a short match (first to 7).
3. **Competitive Strike has no sandbox tools** (D22); a practice mode keeps them.

*Pieces, as tracks:*
- **A. Rules** (`track/strike-rules`, first): the mode — sides, the round machine in the sim's state (freeze and buy →
  live → planted → over, and why a round ended), the swap at half, the match's end; money and its rewards as data;
  the round's reset (everyone back, survivors keep their weapons, the round's debris cleared); the dead watch until
  the next round. Hooks for the bomb.
- **B. The bomb** (`track/strike-bomb`, with A): carried by one attacker, dropped on death, picked up; planted only in
  a site; beeps that quicken; the defuse channel and the kit; the blast. Its model on the back and on the ground, its
  light, its sounds.
- **C. The map** (`track/strike-map`, beside A): built with the map builder in Dust Yard's materials; spawns, buy
  zones, sites, named places (the bots' plans and the HUD's place line read them). Five or six stills.
- **D. Buying** (`track/strike-buy`, after A): a catalogue as a registry (what is sold, its price, its side, its kill
  reward), buy zones and buy time, refunds, grenade limits, kevlar, helmet and kit; the buy menu in the shell's look.
- **E. Bots** (`track/strike-bots`, after A and B): eco, force and full buys; roles; default, rush and split;
  the carrier; plant and post-plant; holds, rotations on what was seen and heard, retake, defuse, save. By difficulty.
  The largest piece, and what makes single player good.
- **F. HUD and sound** (`track/strike-hud`, after A and B): money, the round's clock, rounds won, who is alive, the
  bomb's state, the scoreboard with money and K/A/D, round banners, the spectator's view; the stings and the beeps.
- **G. Practice against competitive** (small, with D or F).

*Order:* A and C first (they do not touch the network code); then B; then D, E and F together. A first playable
(rounds, the bomb, the map, bots that plant and defuse) is about a day of agent work at Heist's pace; the whole of
single-player Strike two to three days. Five against five over the network follows M8b and M9.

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
