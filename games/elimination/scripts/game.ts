/**
 * Scrim: Elimination — first-party round-based game built 100% on the public SDK ("scrim" + "scrim/std").
 */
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
