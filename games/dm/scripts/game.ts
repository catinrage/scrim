/**
 * Scrim: Deathmatch — first-party FFA game built 100% on the public SDK ("scrim" + "scrim/std").
 */
import { match, rules } from "scrim";
import { runScoreMatch, useDmSpawns, useSandboxLoadout } from "scrim/std";

rules.set("infiniteAmmo", false);
rules.set("respawnDelay", 2);
rules.set("botRespawnDelay", 2);
// Free-for-all: every team is hostile to itself and all others.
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
