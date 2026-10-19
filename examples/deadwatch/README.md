# Deadwatch

A solo endless survival game for Scrim. Choose **Play → Deadwatch → Start**, or open `?mode=deadwatch&map=quarantine&bots=0v0`. Its sandboxed SDK script is bundled with the client and dedicated server; no addon installation is required.

For a dedicated solo server:

```sh
bun run server --config=examples/deadwatch/server.json
```

Join `127.0.0.1:4479`. The preset listens locally; set `host` to your desired interface when hosting elsewhere. It allows one human; the script owns the infected roster. Doghouse uses its separate map, script and server.

## The run

You receive a random starter primary, a pistol, knife, flashlight, bandage and 300 salvage. The first breach starts after 20 seconds. **B** opens the quartermaster during preparation; its timer keeps running while you shop. The on-screen **Start next wave** button skips the remaining preparation time. Kills earn salvage, with an extra 10 for headshots. Wave completion awards a bonus, restores 15 health and refreshes supply caches. Subsequent preparation periods last 24 seconds.

Medical, Munitions, Workshop and Checkpoint caches have different loot pools. Every break also guarantees an ammo box and medkit at the depot. Weapons, grenades, protective equipment and follower drones are available, plus five levels each of Vitality, Quick hands and Stopping power. Purchases show their unlock wave, inventory and affordability restrictions. New primary weapons replace the previous primary, which drops onto the ground. Drones deploy with their normal item controls.

Infected grow stronger and more numerous. Runners join from wave 2, brutes from 3, plated infected from 4, and a Reaper leads every tenth wave. Waves continue indefinitely, with at most 28 active infected, 160 spawns per wave and bounded stat growth. Corpses and loose loot are pruned; distant stranded enemies can return at a breach after 20 seconds without progress. Approaching enemies never teleport. There is no automatic respawn or suicide escape. After death the summary offers **Start a new run**, resetting salvage, upgrades, equipment, traps and drones. Your highest cleared wave is saved locally (or in the dedicated server's script store).

## Authoring

- `game.ts`: the run director, economy, hooks, loot, purchase validation and HUD. All persistent run state lives in the SDK store. No client decides awards or prices.
- `balance.ts` and `catalogue.ts`: tunable plain data and pure balance functions.
- `../../src/maps/quarantine*.ts`: arena geometry, regions, materials and fixtures. Six team-1 spawn markers are breach gates; team 0 is the survivor depot. `Loot:<pool>` callout regions place caches.
- `../../src/script/guest/screen.ts`: reusable owner-scoped HUD/shop/marker protocol. Buttons use registered chat commands with the real server-supplied caller. Scripts must validate permissions, phase, price and inventory; a UI lock is only a convenience.
- `players.spawn/remove`: bounded, script-owned NPCs using the shared join/leave lifecycle. Another script's bots and human players cannot be removed.
- `match.cleanArena`: shared round cleanup, preserving players and script data, for a fresh run.
- `../../assets/sounds/deadwatch/manifest.json`: ElevenLabs clip provenance and radio mastering recipe. All playback uses bundled local files and follows master/effects volume.

After editing the game script, run `bun tools/custom-games.ts`. After editing the SDK, run `bun tools/script-api.ts` as well. `tests/deadwatch.test.ts` checks generated source, progression, spending, deaths, retries, actor cleanup, deterministic snapshot continuation and embedded-script replay.

Salvage is run-local, separate from Strike money. This version saves the best wave rather than checkpointing a live run across a server process shutdown. A player's connection loss follows Scrim's reconnect policy. A dead survivor must choose retry; the infected are held still around the summary.
