/**
 * Scrim: Team Deathmatch — first-party game built 100% on the public SDK ("scrim" + "scrim/std").
 */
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
