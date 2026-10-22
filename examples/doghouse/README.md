# Doghouse

Two teams, on the Elimination base mode (rounds, last team standing, no respawn inside a round) with a half-second
freeze before the cells open. New players start with a knife and a sidearm (Raiders: Glock-18; Task Force: USP-S) in one of 96 isolated three-tile lanes: spawn → item → yellow teleport
pad. Take the middle tile's item with E or by walking over it, then step onto the last tile to enter the arena.
Picking up the item alone leaves you in the lane. Equipment draws grant only that equipment; there are no hidden weapon grants.
Fighting starts once everyone has deployed. The last team alive wins, or Raiders can win by detonating the bomb.
Each round chooses a new time of day, from daylight through dusk and night. Fog of war is off.

The marked C4 cell belongs to Raiders; one Raider receives it every round. Take the bomb, enter the arena, select
slot 8 and hold Fire for 3.2 seconds inside the yellow site A apron on the defenders' half. The fuse runs for 40
seconds. Task Force can win by holding E at the bomb for 10 seconds (5 with a defuse kit). A planted bomb keeps
running after the last Raider dies and overrides the normal round timeout. Detonation always awards Raiders the
round, including when the blast kills both teams. Bots use the same plant and defuse actions. Bombs reset each round.

The four-second round break stays in the game, with the winning team's name over the arena and a countdown,
without a results card or MVP screen. Survivors can move, collect
dropped weapons and exchange gear with E/G. Firing and damage stop until the next fight. Your loadout at the end
of the break, including ammunition, carries into the next round. Dead players return with a knife, sidearm and a new draw.

Dead players spectate living players: mouse buttons cycle players, Space switches to free camera, which has its own four-arrow navigation cursor. No mid-round
respawns. Joining while a round is played lets you watch your side, with no body, until the next round brings you in. A lone side can explore
while waiting for an opponent.

If you kept weapons, walk onto the yellow pad to enter with them, or press E nearby to swap for the cell's draw.
An idle survivor keeps their loadout. After 12 seconds, anyone still choosing enters the arena with exactly what
they carry. Teleporting never grants an uncollected item or a random gun. A fight lasting two minutes is a draw
unless a planted bomb is still running.

There are 95 weapon/equipment draws plus the C4 cell: grenades, armour, equipment, deployables,
consumables, heavy weapons, sidearms, melee weapons and primary weapons rotated each round. That includes
the piloted drone, five escort drone kits, eleven armour types, the RPG, laser rifle and Arcana gear. Construction tools are excluded. Each round's 96 draws are unique. Bots seek better dropped
weapons within eight metres when safe, requiring at least a quarter magazine or its equivalent in reserve,
a clear route, and a real improvement in that inventory slot. Enemies and recent sightings, sounds or damage
interrupt the search. They also use this behaviour to choose cell draws and loot during the round break.

The compact fighting yard keeps its size, with covered workshops, market stalls, storage containers, planted
courts, drum stores and staggered barricades breaking up the open lanes. Shared cell walls fit eight rows of
three-tile lanes into a 63 × 57 map; both teams' arrival pads remain clear. The preset plays 8v8, with 48 lanes on each side.

```sh
bun run server --config=examples/doghouse/server.json
```

Join `ws://127.0.0.1:4478` in the desktop app, or run `bun run dev` and open
`?join=ws://127.0.0.1:4478&name=Ada`. Use the host's LAN address from another computer. Clients download missing or
changed maps and keep them in their profile cache. The script runs on the server. Engine changes require a
current client build. The preset has eight bots per team; humans take their places, up to eight players on each side.
Use `--bots=0v0` for humans only.

Console: `dh.ready_time 20`, `dh.round_time 180`; `scripts` lists scripts and rules. Generic match rules
`botsScavenge`, `spectate`, `freeCamera` and `fogOfWar` provide engine support.
Map: `src/maps/doghouse.ts`. Gameplay: `examples/scripts/doghouse.ts`. Preset: `examples/doghouse/server.json`.

Bot console commands: `bot_add` chooses the smaller team; `bot_add 1` or `bot_add 2` chooses a side.
`bot_remove` removes the newest bot, `bot_remove "Name"` removes that bot, and `bot_remove all` clears bots.
`bot_kick` is another spelling. Locally hosted matches allow their host; dedicated servers require their
operator (set `SCRIM_ADMIN_TOKEN` on the server, then join with `&admin=TOKEN`).

Round results play a short signal and a bundled spoken announcement for the winning side (or a draw), including
while spectating. All result announcements use the ElevenLabs voice from the flow recorded by `announcer.json`.
The clips sound through a tactical radio, with narrow voice filtering, light static and short transmission clicks.
All clips respect effects and master volume and play without a network request
to a speech service.

Hover the pointer briefly over a visible ground item to inspect its name and remaining loaded/spare ammunition,
stack count or equipment battery. The small tooltip leaves the game controls live and hides when a menu opens.

Pickup/drop foley is bundled from ElevenLabs: soft material swishes for lifting and short clatters for dropping,
with shared weapon, gadget, light/heavy armour and magical families plus dedicated drone and Stormcaller sounds.
The original metallic handling clips now play for cuffing and uncuffing. The noise maker plays a recorded mechanical rattle;
sonic items and decoys keep their own positional sounds. See `assets/sounds/items/README.md` for provenance.
Self-recharging items show charges and an automatic recharge hint instead of a zero spare-ammo count.
Bouncing throws can be aimed up to 24 metres, with stronger horizontal launches that still bank off tall walls.
Ground pressure mines are concealed from enemies, even with fog off. Triggering reveals a bright warning and
plays a short sound for a quarter second before detonation.

Escort kits launch with Fire while you keep moving and fighting: Assault and Heavy shoot enemies with finite
ammunition; Medic heals nearby allies; Scout marks enemies it can see; Shield spends its own health to absorb
60% of nearby allies’ incoming weapon damage. Each player has one drone out at a time. Escorts follow for up
to 90 seconds, then land for E to collect. They stop supporting a dead owner. Console examples: `give medic-drone`
or `give shield-drone` on a server where you have access to the sandbox tools.

`kill` (or `suicide`) requests an ordinary death. Custom games can cancel it with `hook("beforeSuicide", () => null)`;
see `docs/custom-game-controls.md`. Satchels adhere to walls, floors, vehicles and bodies, including corpses.
The Void Pearl consumes loose items, thrown explosives and corpses at its core, without consuming players,
vehicles or flying drones. Swallowed explosives disappear without detonating.
