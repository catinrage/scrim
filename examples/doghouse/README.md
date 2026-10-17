# Doghouse

Two teams. New players start with a knife in one of 32 isolated cells, each holding a random gun. Take your gun with
E or walk over it: you teleport into the arena. Fighting starts once everyone is armed. The last team alive wins;
the next round starts after five seconds, with new random guns in the cells and a clean arena. Survivors keep
their weapons and remaining ammo; players who died start again with a knife. No respawning during a round.

If you kept a gun, walk onto the yellow pad to enter the arena with it, or press E from nearby to swap for the
cell's random gun. An idle survivor keeps their guns when automatically deployed; nothing is replaced for them.

From the repository root:

```sh
bun run server --config=examples/doghouse/server.json
```

In another terminal, run `bun run dev` from this same checkout. Join `ws://127.0.0.1:4478` from the game's **Join a server** screen, or open
`?join=ws://127.0.0.1:4478&name=Ada` on the dev server. Use the host's LAN address from another computer.
Use a desktop client with map-download support (protocol 15 or newer). Missing maps and different map versions
download from the server automatically and stay in the client's profile cache. The script stays on the server.

The preset starts with four bots on each team; humans take their places. Override with `--bots=0v0` for humans only.
Late joiners during a fight wait in a protected cell for the next round. A lone side can take its guns and explore;
the round waits until both sides have a player. Bots step onto their guns automatically. After 12 seconds, anyone
still choosing is sent to the arena (given a gun if they have none), so an idle player cannot hold up a round.
A fight lasting two minutes is a draw. The yard has loading bays, a marked crossing, well/palm courts and wall lighting.

Server console: `dh.ready_time 20`, `dh.round_time 180`. `scripts` lists the loaded script and its rules.
The cells and arena entry regions are authored in `src/maps/doghouse.ts`; gameplay is `examples/scripts/doghouse.ts`.
The server's map definition is bundled for this first version; arbitrary map-file loading is separate work.
