# Players, Teams & Loadouts

Every participant in a Scrim match — human or bot — is accessed through the `Player` handle returned by `player(id)` and `players.*`.

## Querying Players

```ts
import { player, players } from "scrim";

const all = players.all();                              // Every player in roster order
const livingRed = players.all({ team: 0, alive: true });
const bots = players.all({ bots: true });
const nearby = players.near(24, 18, 8, { alive: true }); // Nearest first within 8 m
const p = player(12);                                   // Player | null
const ada = players.named("Ada");                       // Case-insensitive lookup
```

## Dynamic Team Relations (Allied, Hostile, Neutral, FFA)

Scrim never hardcodes "team 0 vs team 1". Teams have an explicit relation matrix (`"ally"`, `"enemy"`, `"neutral"`) that you can mutate live at any time:

```ts
import { match } from "scrim";

// Free-For-All: make every team hostile to itself and every other team
for (const a of match.teams()) {
  for (const b of match.teams()) {
    match.setRelation(a.index, b.index, "enemy");
  }
}

// Temporary truce between team 0 and team 1:
match.setRelation(0, 1, "ally");
match.setRelation(1, 0, "ally");

// Always test hostility via match.enemies(a, b) instead of comparing team indices directly:
if (match.enemies(killer.team, victim.team)) {
  // Hostile elimination
}
```

## Per-Player Tuning (`player.tune`)

Customize movement speed, weapon handling, damage scaling, max HP, and stealth **declaratively** so client prediction stays 100% smooth over the network:

```ts
p.tune({
  speed: 1.35,      // +35% movement speed
  hpMax: 250,       // Juggernaut health pool
  dealt: 1.25,      // +25% outgoing damage
  taken: 0.75,      // -25% incoming damage
  reload: 1.5,      // 50% faster reloads
  accuracy: 0.8,    // 20% tighter spread
  stealth: 0.6,     // 60% see-through to enemies
  hide: 8,          // Invisible to enemies beyond 8 metres
});

// Reset individual fields back to game defaults with null:
p.tune({ speed: null, hide: null, stealth: null });
```

## Loadouts, Inventory & Custom Spawns

Hook `"spawn"` (or `"beforeSpawnFinalize"`) to override spawn positions, facing angles, spawn protection, or starting kits:

```ts
import { hook, match, player, world } from "scrim";

hook("beforeSpawnFinalize", (p) => {
  const s = player(p.soldierId);
  if (!s) return;

  // Give team 0 snipers and team 1 shotguns:
  const kit = s.team === 0 ? ["longshot", "sidearm", "knife", "smoke"] : ["scattergun", "sidearm", "knife", "flash"];

  // Optionally relocate to a safe DM spawn:
  const spot = world.findDmSpawn(s.id);
  return {
    ...(spot ? { x: spot.x, y: spot.y, angle: spot.angle } : {}),
    protection: 2.0,
    kit,
  };
});
```

## Respawns, Standby & Custom Actors

```ts
import { actors, hook, player, players } from "scrim";

// Keep dead players down until your script respawns them (e.g. wave or round-based modes):
hook("beforeRespawnDelay", () => ({ delay: -1 }));

// Respawn everyone manually:
for (const p of players.all({ alive: false })) {
  p.respawn();
}

// Spawn a script-owned NPC bot in a custom actor body:
const brute = actors.define("brute", {
  extends: "soldier",
  name: "Armored Brute",
  hp: 300,
  speed: 0.82,
  radius: 0.48,
});
const npc = players.spawn(1, brute, "Brute", 24, 16);
if (npc) npc.give("scattergun");
```

## Per-Player Replicated Data (`player.data` & `show`)

Attach custom JSON state directly onto players (mana, stamina, class id, killstreak) and control who sees it:

```ts
import { show } from "scrim";

show("mana", "owner");      // Only this player's client receives it
show("role", "team");       // Visible to teammates only
show("bounty", "public");   // Everyone sees it
show("shield", "presence"); // Only clients currently seeing this soldier receive it

p.data.set("mana", 100);
p.data.set("bounty", 500);
```
