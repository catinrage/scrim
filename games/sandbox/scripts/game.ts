/**
 * Scrim: Sandbox — first-party open sandbox built 100% on the public SDK ("scrim" + "scrim/std").
 */
import { match, on, rules } from "scrim";
import { scoreEnemyKill, useSandboxLoadout } from "scrim/std";

rules.set("building", true);
rules.set("tools", true);
match.setHud("default", { hide: ["matchbar"] });
match.setDropOnDeath(true);
match.setHurry(true);
match.setState({ title: "Sandbox", goal: "", scoreLimit: 0, timeLimit: 0 });

useSandboxLoadout();

on("death", (e) => {
  scoreEnemyKill(e, { teamScore: true });
});
