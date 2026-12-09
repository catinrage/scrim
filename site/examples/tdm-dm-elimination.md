# Example: TDM, Deathmatch & Elimination

Scrim's core shipped modes live in `games/tdm`, `games/dm`, and `games/elimination` and run **100% on the public `"scrim"` and `"scrim/std"` SDKs** with zero privileged engine code.

## Team Deathmatch (`games/tdm`)

Launch with `?game=tdm` or `bun run server --game=tdm --bots=5v5`.

::: code-group

```ts [scripts/game.ts]
import { match, rules } from "scrim";
import { runScoreMatch, useSandboxLoadout } from "scrim/std";

rules.set("infiniteAmmo", false);
match.setHud("default");
match.setDropOnDeath(true);
match.setHurry(true);

useSandboxLoadout();

runScoreMatch({
  title: "Team Deathmatch",
  scoreLimit: 25,
  timeLimit: 600,
  intermission: 10,
  ffa: false,
});
```

```json [scrim.json]
{
  "id": "scrim-tdm",
  "title": "Team Deathmatch",
  "blurb": "Two squads, counted ammo, first team to 25 kills wins.",
  "version": "0.5.0",
  "author": "Scrim",
  "teams": ["raiders", "taskforce"],
  "relations": "versus",
  "map": "dust-yard",
  "bots": [5, 5],
  "rules": { "infiniteAmmo": false },
  "modeOptions": { "scoreLimit": 25, "timeLimit": 600, "intermission": 10 },
  "scripts": ["scripts/game.ts"],
  "ui": { "hud": "default" }
}
```

:::

## Deathmatch (`games/dm`)

Notice how Free-For-All requires only two extra things over TDM: setting every team pair hostile (`match.setRelation(a, b, "enemy")`) and calling `useDmSpawns()`!

::: code-group

```ts [scripts/game.ts]
import { match, rules } from "scrim";
import { runScoreMatch, useDmSpawns, useSandboxLoadout } from "scrim/std";

rules.set("infiniteAmmo", false);
rules.set("respawnDelay", 2);
rules.set("botRespawnDelay", 2);

for (const a of match.teams()) {
  for (const b of match.teams()) {
    match.setRelation(a.index, b.index, "enemy");
  }
}

match.setHud("default");
match.setDropOnDeath(true);
match.setHurry(true);

useSandboxLoadout();
useDmSpawns();

runScoreMatch({
  title: "Deathmatch",
  scoreLimit: 15,
  timeLimit: 600,
  intermission: 10,
  ffa: true,
});
```

```json [scrim.json]
{
  "id": "scrim-dm",
  "title": "Deathmatch",
  "blurb": "Every soldier for themselves. First to 15 kills wins.",
  "version": "0.5.0",
  "author": "Scrim",
  "teams": ["everyone"],
  "relations": "ffa",
  "map": "dust-yard",
  "bots": [6],
  "rules": { "infiniteAmmo": false },
  "modeOptions": { "scoreLimit": 15, "timeLimit": 600, "intermission": 10 },
  "scripts": ["scripts/game.ts"],
  "ui": { "hud": "default" }
}
```

:::

## Elimination (`games/elimination`)

Round-based tactical play with pre-round freeze standby, zero mid-round respawns, and best-of-15 scoring via `runRoundMatch`:

```ts
import { match, rules } from "scrim";
import { runRoundMatch, useSandboxLoadout } from "scrim/std";

rules.set("infiniteAmmo", false);
match.setHud("default");
match.setDropOnDeath(true);
match.setHurry(false);

useSandboxLoadout();

runRoundMatch({
  title: "Elimination",
  scoreLimit: 8,
  maxRounds: 15,
  freezeTime: 4,
  roundTime: 90,
  endDelay: 4,
  intermission: 10,
});
```
