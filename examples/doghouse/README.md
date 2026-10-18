# Doghouse

Two teams. New players start with a knife in one of 32 isolated cells, each holding a random weapon. Take it with
E or walk over it to teleport into the arena. Press E for melee draws: the knife already fills that slot.
Fighting starts once everyone is armed. The last team alive wins. Fog of war is off.

The eight-second round break stays in the game, without a results card or MVP screen. Survivors can move, collect
dropped weapons and exchange gear with E/G. Firing and damage stop until the next fight. Your loadout at the end
of the break, including ammunition, carries into the next round. Dead players return with a knife and a new draw.

Dead players spectate living players: mouse buttons cycle players, Space switches to free camera. No mid-round
respawns. Joining or changing teams during a fight puts you in the spectator view for your chosen team; you
enter the next round automatically. A lone side can explore while waiting for an opponent.

If you kept weapons, walk onto the yellow pad to enter with them, or press E nearby to swap for the cell's draw.
An idle survivor keeps their loadout. After 12 seconds, anyone still choosing enters the arena, receiving their
draw if they have no weapon. A fight lasting two minutes is a draw.

The pool has 26 weapons: classic guns plus the RPG, grenade launcher, minigun, laser rifle, flamethrower,
chainsaw, Bloodthirst Blade, Rift Dagger, Stormcaller Staff, Sunlance and Bonecaller. Bots seek better dropped
weapons within eight metres when safe, requiring at least a quarter magazine or its equivalent in reserve,
a clear route, and a real improvement in that inventory slot. Enemies and recent sightings, sounds or damage
interrupt the search. They also use this behaviour to choose cell draws and loot during the round break.

The detailed yard keeps its loading bays, crossing, well and palm courts in a 63 × 57 map: each dimension is 25%
smaller than the original. All 32 cells and both teams' arrival pads remain accessible.

```sh
bun run server --config=examples/doghouse/server.json
```

Join `ws://127.0.0.1:4478` in the desktop app, or run `bun run dev` and open
`?join=ws://127.0.0.1:4478&name=Ada`. Use the host's LAN address from another computer. Clients download missing or
changed maps and keep them in their profile cache. The script runs on the server. Engine changes require a
current client build. The preset has four bots per team; humans take their places. Use `--bots=0v0` for humans only.

Console: `dh.ready_time 20`, `dh.round_time 180`; `scripts` lists scripts and rules. Generic match rules
`joinInProgress`, `playAfterEnd`, `botsScavenge`, `spectate`, `freeCamera` and `fogOfWar` provide engine support.
Map: `src/maps/doghouse.ts`. Gameplay: `examples/scripts/doghouse.ts`. Preset: `examples/doghouse/server.json`.
