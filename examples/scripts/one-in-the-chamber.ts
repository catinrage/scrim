/**
 * @title One in the Chamber
 * @blurb One Deagle round, one knife, three lives — every bullet kills and earns a round back.
 * @mode dm
 * @map dust-yard
 *
 * One in the chamber: a Desert Eagle with one round and a knife. Any round kills; a kill gives you a round back. Each
 * player has three lives — the last one standing wins.
 *
 * Play it in a deathmatch: `scrim-server --mode=dm --script=examples/scripts/one-in-the-chamber.ts`.
 * Rules: `oitc.lives` (lives each), `oitc.rounds` (most rounds a gun holds).
 */
import { defineRule, hook, match, on, player, players, rules, say, show, store, type Player } from "scrim";

const GUN = "deagle";
const lives = defineRule("oitc.lives", { value: 3, min: 1, max: 20, help: "Lives each player has in one in the chamber." });
const most = defineRule("oitc.rounds", { value: 3, min: 1, max: 7, help: "The most rounds a gun holds in one in the chamber." });

// Every round counts: no endless ammunition, no free reloads.
rules.set("infiniteAmmo", false);
rules.set("noReloads", false);

const livesOf = (p: Player): number => (p.data.get("lives") as number | undefined) ?? lives.value;
show("lives", "public");

/** One round in the gun, nothing to reload it with. */
function load(p: Player, rounds: number): void {
  p.ammo(GUN, Math.min(most.value, rounds), 0);
}

for (const p of players.all()) {
  p.data.set("lives", lives.value);
  p.strip();
  p.give(GUN);
  p.give("knife");
  load(p, 1);
}

hook("beforeSpawnFinalize", () => ({ kit: [GUN, "knife"] }));
hook("beforePickup", () => null);
hook("beforeDrop", () => null);
// Any round of the gun kills.
hook("beforeDamage", (b) => (b.source === GUN ? { damage: 1000 } : undefined));
// One whose last life this was stays down. (Asked as it dies — inside the tick —, before its death is told: the life
// it loses is not counted off yet.)
hook("beforeRespawnDelay", (r) => {
  const p = player(r.soldierId);
  return p && livesOf(p) - 1 <= 0 ? { delay: -1 } : undefined;
});
// The mode's own end waits for the last one standing.
hook("beforeMatchEnd", () => (store.get("winner") === undefined ? null : undefined));

// A spawn gets its one round (the gun comes full: it is emptied to one as the tick it spawned in ends).
on("spawn", (e) => {
  const p = player(e.soldierId);
  if (p) load(p, 1);
});

on("death", (e) => {
  const victim = player(e.victimId);
  if (!victim || e.summon !== undefined || store.get("winner") !== undefined) return;
  victim.data.set("lives", livesOf(victim) - 1);
  const killer = player(e.killerId);
  if (killer && !killer.is(victim) && killer.alive) {
    const now = killer.items().find((i) => i.item === GUN);
    load(killer, (now?.mag ?? 0) + 1);
  }
  if (livesOf(victim) <= 0) say(`${victim.name} is out.`);
  const standing = players.all().filter((p) => livesOf(p) > 0);
  if (standing.length === 1) {
    const last = standing[0]!;
    store.set("winner", last.id);
    say(`${last.name} is the last one standing!`);
    match.end(last.team);
  }
});
