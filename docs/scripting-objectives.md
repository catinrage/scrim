# Bomb objectives and time of day

The public SDK supports placing the shipped bomb with `world.spawnItem("c4", x, y)`. It returns a real dropped-bomb
entity, using the same pickup, drop, plant, defuse, beep, blast and replication paths as Strike. Raiders (spawn group
0) may take and plant it; defenders (group 1) may defuse. Author a `site` region on the map for planting.

Team Deathmatch supports this objective without Strike's economy or round machine. Other native mode definitions
can opt in with `GameModeDef.bombs`. Their live match gates the fuse and interactions. Scripts decide when the
objective ends their game. The shared soldier bot plan carries bombs to sites and defuses planted bombs.

```ts
import { hook, match, on, world } from "scrim";

const bomb = world.spawnItem("c4", 10.5, 8.5);
world.entity(bomb)?.state; // "dropped", "planted", "defused"; "" for things without an objective state
on("bomb", event => { /* taken, dropped, planted, defused, exploded */ });

hook("beforeObjectiveComplete", event => {
  // Record the pending winner here; settle it in afterStep after the native outcome has completed.
  // For detonation this runs before blast damage, so simultaneous casualties cannot override the result.
});
```

A script can set the environment within its deterministic tick:

```ts
import { dice, match } from "scrim";
match.setTimeOfDay(dice.int(0, 95) / 4); // quarter-hour choices; wrapped into 0..24
match.setTimeOfDay(1, 0.25);            // optional moonlight, clamped to 0..1
match.hour;                           // current hour; undefined without an environment
```

These writes use the simulation's existing environment functions and participate in script rollback and replay.
Doghouse is a complete example in `examples/scripts/doghouse.ts`: isolated loot cells, persistent survivor gear,
random hours, elimination, and bomb results.
