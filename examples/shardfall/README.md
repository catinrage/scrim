# Shardfall

A five-against-five hero shooter in short rounds, written as a Scrim custom game. It plays like Valorant or Deadlock
rather than Dota: you aim the gun yourself, abilities are the edge. Choose **Play → Shardfall**, or open
`?mode=shardfall&map=meridian&bots=4v5`. The design and the reasons for it are in [DESIGN.md](DESIGN.md).

```sh
bun run server --config=examples/shardfall/server.json
```

## A round

1. **Pick** (first round, 25 s): one of ten heroes, no two alike on a team. Bots fill what is left by role.
2. **Prepare** (12 s): spend shards (◆) in the shop, **B**. Three columns, as Deadlock's: Weapon, Vitality, Spirit.
   Four slots; selling pays half back.
3. **Live** (100 s): one life. 20 s in the **shard** falls in the middle of Meridian (a ring warns 3 s before; the
   impact hurts). Stand in its circle to charge it; charging is faster with more of you in it, and stops while it is
   contested. Charge it or wipe out the other team to take the round. First to 7.

Money: 800 to start, 1000 for a win, 700 + 250 a loss in a row for a loss (to three), 200 a kill, 75 an assist, 300
for the shard. Charges of Q, E and F come back on cooldowns; the ultimate (**X**) fills a point at a time: a kill, a death, a new round, the shard.

In a game of your own (you and bots), **Start now** ends the pick once you have a hero. A hero may be on both teams,
never twice on one.

## The demo

**Play → Shardfall → Demo** (`?mode=shardfall-demo&bots=0v0`) is a practice ground, like Dota's demo hero. Pick a
hero and the round is live for good; the panel at the right changes your hero at any time, calls an ally or an enemy
(any hero, or one you choose) where you aim and sends them away, and switches **no cooldowns**, **infinite shards**
(the shop opens any time), **invincible** and **idle bots**; it refreshes your abilities and ultimate, heals everyone,
brings back the fallen (they return by themselves after 3 s) and drops the shard. Each button is a `!demo` command.

## The heroes

| Hero | Role | Innate | Q · E · F · X |
| --- | --- | --- | --- |
| Vex | Duelist | Afterimage | Rift Step · Shadow Veil · Changeling Bolt · Bloodthirst |
| Ignis | Duelist | Kindled | Firebrand · Flare Burst · Blaze Dash · Starfall |
| Volta | Duelist | Static | Surge · Arc Probe · Tide Orb · Stormcaller |
| Sable | Initiator | Mark of the Hunt | Wisp · Echo Pulse · Flashbang · Hunter's Moon |
| Rook | Initiator | Battering | Concussion Charge · Gale · Void Pearl · Banshee Wail |
| Nyx | Controller | Umbral | Dusk Lantern · Whisper Stone · Shade Step · Eclipse |
| Mara | Controller | Chill Touch | Mistwall · Rime Flask · Cold Snap · Whiteout |
| Thorne | Sentinel | Rooted | Thornseed · Briar Snare · Mending Grove · Overgrowth |
| Forge | Sentinel | Plating | Barricade · Overclock · Fortify · Bastion |
| Lumen | Sentinel | Radiance | Solar Flare · Mend · Sunlance · Dawn |

Each hero has its own gun, body and colour; the pick screen tells each kit whole, with how to play against it.

## The code

The data (heroes, shop, economy, times) is `src/sim/content/shardfall.ts`, shared by the script and the HUD. The
script is this folder: `game.ts` (rules, hooks, commands), `rounds.ts` (pick, prepare, the shard, pay), `kit.ts`
(casting, charges, buffs, the keys), `heroes-*.ts` (one file per role), `items.ts`, `bots.ts`. The HUD is
`src/ui/shardfall/` with `src/client/systems/shardfall/`; the map is `src/maps/meridian.ts`; the hero looks are
`src/client/looks/shardfall-heroes.ts`.

Operator commands (rcon, tests, the screenshot harness): `sf.hero <id> <hero>`, `sf.cast <id> <slot>`, `sf.go`,
`sf.abilities 0|1`.
