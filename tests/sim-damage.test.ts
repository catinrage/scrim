import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { absorbArmour, falloffDamage } from "../src/sim/damage/damage";
import { PICKUP_RADIUS, RACK_RESPAWN } from "../src/sim/drops";
import { cosmeticRandom } from "../src/sim/random";
import { MIN_DEAD_TIME } from "../src/sim/respawn";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { WEAPONS } from "./weapons-view";
import { addAt, arm, cmd, emptySlot, handSlot, hold, type Logged, of, rangeSim, runTicks, slotItem } from "./sim-fixtures";
import { DIAG } from "./sim-yards";
import { addPickup, loose, pickups, racks } from "./world-fixtures";
import { zoned } from "./damage-fixtures";

/** Tap the trigger every 20 ticks (each shot a first shot: on target). */
const taps = (sim: Sim, id: number, n: number, aimAngle = 0): Logged[] =>
  runTicks(sim, n * 20, (i) => new Map([[id, cmd({ aimAngle, buttons: i % 20 === 0 ? BUTTON.Fire : 0 })]]));

function duel(distance = 10, opts: { victimBot?: boolean; rules?: object } = {}) {
  const sim = rangeSim({ rules: opts.rules ?? {} });
  const killer = addAt(sim, 5.5, 4.5, { name: "killer" });
  const victim = addAt(sim, 5.5 + distance, 4.5, { name: "victim", team: 1, isBot: opts.victimBot ?? false, aim: Math.PI });
  return { sim, killer, victim };
}

/** Put a soldier down with one shot, on this very tick. */
function kill(sim: Sim, killer: Soldier, victim: Soldier): Logged[] {
  victim.hp = 1;
  const aim = Math.atan2(victim.y - killer.y, victim.x - killer.x);
  const log = runTicks(sim, 1, () => new Map([[killer.id, cmd({ aimAngle: aim, buttons: BUTTON.Fire })]]));
  runTicks(sim, 1);
  if (victim.alive) throw new Error("kill() missed");
  return log;
}

describe("damage", () => {
  test("falls off with distance, per weapon", () => {
    expect(falloffDamage(WEAPONS.carbine, 0)).toBe(34);
    expect(falloffDamage(WEAPONS.carbine, 10)).toBe(Math.round(34 * 0.96));
    expect(falloffDamage(WEAPONS.carbine, 30)).toBeLessThan(falloffDamage(WEAPONS.carbine, 10));
    expect(falloffDamage(WEAPONS.scattergun, 20) * 12).toBeLessThan(falloffDamage(WEAPONS.scattergun, 2) * 12 * 0.5);
    expect(falloffDamage(WEAPONS.longshot, 60)).toBeGreaterThanOrEqual(100);
    expect(falloffDamage(WEAPONS.sidearm, 500)).toBeGreaterThanOrEqual(1);
  });

  test("armour absorbs half the damage while it lasts", () => {
    expect(absorbArmour(34, 100)).toEqual({ hp: 17, armour: 17 });
    expect(absorbArmour(33, 100)).toEqual({ hp: 17, armour: 16 });
    expect(absorbArmour(34, 10)).toEqual({ hp: 24, armour: 10 });
    expect(absorbArmour(34, 0)).toEqual({ hp: 34, armour: 0 });
  });

  test("a bullet deals the falloff damage for the distance it flew", () => {
    const { sim, killer, victim } = duel(20);
    const hits = of(taps(sim, killer.id, 1), "hit");
    expect(hits).toHaveLength(1);
    const h = hits[0]!;
    expect(h).toMatchObject({ targetId: victim.id, targetKind: "soldier", attackerId: killer.id, source: "carbine", armourDamage: 0 });
    expect(h.distance!).toBeCloseTo(19.7, 1);
    // The falloff damage, in the body zone the round struck (×1.25 through the centre: sim/damage/profiles.ts).
    expect(h.damage).toBe(zoned(falloffDamage(WEAPONS.carbine, h.distance!), h.zone));
    expect(h.hpLeft).toBe(100 - h.damage);
    expect(victim.hp).toBe(h.hpLeft);
    expect(victim.lastHit).toMatchObject({ attackerId: killer.id, source: "carbine", damage: h.damage });
    expect(Math.abs(h.angle)).toBeLessThan(0.05);
    expect(h.x).toBeCloseTo(victim.x - 0.3, 1);
  });

  test("armour on a soldier takes half of each hit", () => {
    const { sim, killer, victim } = duel(10);
    victim.armour = 100;
    const h = of(taps(sim, killer.id, 1), "hit")[0]!;
    const raw = zoned(falloffDamage(WEAPONS.carbine, h.distance!), h.zone);
    expect(h.armourDamage).toBe(Math.floor(raw / 2));
    expect(h.damage).toBe(raw - Math.floor(raw / 2));
    expect(victim.armour).toBe(100 - h.armourDamage);
  });

  test("god mode spares human soldiers, not bots", () => {
    const human = duel(10, { rules: { godMode: true } });
    const h = of(taps(human.sim, human.killer.id, 2), "hit");
    expect(h).toHaveLength(2);
    expect(h.every((e) => e.damage === 0)).toBe(true);
    expect(human.victim.hp).toBe(100);
    const bot = duel(10, { victimBot: true, rules: { godMode: true } });
    taps(bot.sim, bot.killer.id, 1);
    expect(bot.victim.hp).toBeLessThan(100);
  });

  test("teammates: bullets pass through them unless friendly fire is on", () => {
    const off = rangeSim();
    const a = addAt(off, 5.5, 4.5);
    const mate = addAt(off, 10.5, 4.5);
    expect(of(taps(off, a.id, 1), "hit")).toHaveLength(0);
    expect(mate.hp).toBe(100);
    const on = rangeSim({ rules: { friendlyFire: true } });
    const b = addAt(on, 5.5, 4.5);
    const mate2 = addAt(on, 10.5, 4.5);
    expect(of(taps(on, b.id, 1), "hit")).toHaveLength(1);
    expect(mate2.hp).toBeLessThan(100);
  });
});

describe("death", () => {
  test("a soldier dies with killer, weapon and direction; the score counts it", () => {
    const { sim, killer, victim } = duel(10);
    const log = taps(sim, killer.id, 6);
    const hits = of(log, "hit");
    // Three or four rounds, by the zones they strike (×1.25 through the centre).
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(hits.length).toBeLessThanOrEqual(4);
    expect(hits.reduce((s, h) => s + h.damage, 0)).toBeGreaterThanOrEqual(100);
    const deaths = of(log, "death");
    expect(deaths).toHaveLength(1);
    expect(deaths[0]).toMatchObject({ victimId: victim.id, victimKind: "soldier", killerId: killer.id, source: "carbine" });
    expect(Math.abs(deaths[0]!.angle)).toBeLessThan(0.05);
    expect(deaths[0]!.x).toBe(victim.x);
    expect(victim.alive).toBe(false);
    expect(victim.hp).toBe(0);
    expect([killer.kills, killer.deaths, victim.kills, victim.deaths]).toEqual([1, 0, 0, 1]);
    // The body no longer stops bullets.
    expect(of(log, "bullet").filter((e) => e.end === "body")).toHaveLength(hits.length);
  });

  test("the dead soldier's weapon falls along the killing shot and comes to rest as a pickup", () => {
    const { sim, killer, victim } = duel(10);
    arm(sim, victim, "longshot");
    slotItem(victim, 0)!.mag = 3;
    const fellAt = victim.x;
    const log = kill(sim, killer, victim);
    const drops = of(log, "drop");
    expect(drops).toHaveLength(1);
    expect(drops[0]).toMatchObject({ soldierId: victim.id, weapon: "longshot" });
    expect(drops[0]!.vx).toBeGreaterThan(0);
    runTicks(sim, 64 * 3);
    const d = pickups(sim).find((x) => x.id === drops[0]!.dropId)!;
    // The very instance it carried (foundation P3b: its magazine, reserve and uid go with it).
    expect(d.item).toMatchObject({ def: "longshot", mag: 3, reserve: WEAPONS.longshot.reserve });
    expect(d.rack).toBe(-1);
    expect([d.z, d.vx, d.vy, d.vz]).toEqual([0, 0, 0, 0]);
    expect(d.x).toBeGreaterThan(fellAt + 0.5);
  });

  test("the gun comes to rest clear of the fallen body: past its head or off to one side of the blow", () => {
    // Regression: it flew straight along the blow at 2.2 m/s and settled under the corpse's head (1.8 m).
    // The body lies along the blow from where it stood to ~1.9 m, about 0.35 m either side (rig/death.ts).
    const sides = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const { sim, killer, victim } = duel(10);
      for (let i = 0; i < seed; i++) cosmeticRandom(sim.state);
      arm(sim, victim, "longshot");
      const at = { x: victim.x, y: victim.y };
      kill(sim, killer, victim);
      runTicks(sim, 64 * 3);
      const d = loose(sim)[0]!;
      const along = d.x - at.x;
      const aside = d.y - at.y;
      expect(Math.abs(aside) > 0.6 || along > 2.3).toBe(true);
      expect(along).toBeGreaterThan(1);
      sides.add(Math.sign(aside));
    }
    // Either side, by the sim's own dice.
    expect(sides.size).toBe(2);
  });

  test("E picks up a floor weapon, swapping out the one in that slot", () => {
    const { sim, killer, victim } = duel(10);
    arm(sim, victim, "longshot");
    slotItem(victim, 0)!.mag = 3;
    kill(sim, killer, victim);
    runTicks(sim, 64 * 2);
    const drop = loose(sim)[0]!;
    killer.x = drop.x - PICKUP_RADIUS * 0.8;
    killer.y = drop.y;
    const log = runTicks(sim, 2, (i) => new Map([[killer.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(log, "pickup")).toEqual([expect.objectContaining({ soldierId: killer.id, dropId: drop.id, weapon: "longshot" })]);
    // The victim's own gun, uid and all, now in the killer's primary category.
    expect(slotItem(killer, 0)).toEqual({ ...drop.item, def: "longshot", mag: 3, reserve: WEAPONS.longshot.reserve });
    expect(handSlot(killer)).toBe(0);
    expect(of(log, "switch")[0]).toMatchObject({ to: "longshot", drawTime: WEAPONS.longshot.drawTime });
    const swapped = of(log, "drop");
    expect(swapped).toHaveLength(1);
    expect(swapped[0]).toMatchObject({ soldierId: killer.id, weapon: "carbine" });
    expect(pickups(sim).some((d) => d.id === drop.id)).toBe(false);
  });

  test("E out of reach does nothing", () => {
    const { sim, killer, victim } = duel(10);
    kill(sim, killer, victim);
    runTicks(sim, 64 * 2);
    const log = runTicks(sim, 1, () => new Map([[killer.id, cmd({ buttons: BUTTON.Use })]]));
    expect(of(log, "pickup")).toHaveLength(0);
  });

  test("E never reaches through the corner where two blocks touch into the next room", () => {
    // The diagonal room: blocks at (k, k) touch at their corners and seal the lower-left half from the rest.
    const sim = new Sim(DIAG, { seed: 1, rules: { botsAi: false } });
    const s = addAt(sim, 7.7, 8.3);
    const beyond = addPickup(sim, "longshot", 8.15, 7.85);
    expect(Math.hypot(beyond.x - s.x, beyond.y - s.y)).toBeLessThan(PICKUP_RADIUS);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(of(log, "pickup")).toHaveLength(0);
    // On the same side of the diagonal, as close, it is picked up.
    beyond.x = 7.15;
    beyond.y = 8.85;
    const again = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 1 ? BUTTON.Use : 0 })]]));
    expect(of(again, "pickup")).toHaveLength(1);
  });

  test("a rack hands out a fresh weapon and refills after a while", () => {
    const sim = rangeSim();
    expect(racks(sim)).toHaveLength(1);
    const rackDrop = pickups(sim).find((d) => d.rack >= 0)!;
    expect(rackDrop.item.def).toBe("longshot");
    const s = addAt(sim, rackDrop.x + 0.8, rackDrop.y);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(of(log, "pickup")[0]).toMatchObject({ weapon: "longshot", fromRack: true });
    expect(slotItem(s, 0)).toMatchObject({ def: "longshot", mag: WEAPONS.longshot.magazine, reserve: WEAPONS.longshot.reserve });
    expect(pickups(sim).some((d) => d.rack >= 0)).toBe(false);
    runTicks(sim, Math.ceil((RACK_RESPAWN * 64) / 1) + 2);
    expect(pickups(sim).filter((d) => d.rack >= 0)).toHaveLength(1);
  });

  test("a soldier can drop the gun in hand", () => {
    const { sim, killer } = duel(10);
    const log = runTicks(sim, 1, () => new Map([[killer.id, cmd({ buttons: BUTTON.Drop })]]));
    expect(of(log, "drop")[0]).toMatchObject({ soldierId: killer.id, weapon: "carbine" });
    expect(slotItem(killer, 0)).toBeNull();
    expect(of(log, "switch")[0]).toMatchObject({ to: "sidearm" });
  });
});

describe("respawn", () => {
  test("a player respawns at a team spawn after the delay, healed and re-armed", () => {
    const { sim, killer, victim } = duel(10);
    arm(sim, victim, "sidearm");
    emptySlot(victim, 0);
    victim.armour = 50;
    kill(sim, killer, victim);
    expect(victim.alive).toBe(false);
    runTicks(sim, Math.round((sim.rules.respawnDelay - 0.2) * 64));
    expect(victim.alive).toBe(false);
    const log = runTicks(sim, Math.round(0.4 * 64));
    expect(victim.alive).toBe(true);
    const spawn = of(log, "spawn")[0]!;
    expect(spawn.soldierId).toBe(victim.id);
    expect(sim.map.data.spawns.some((p) => p.x === victim.x && p.y === victim.y && p.team === victim.team)).toBe(true);
    expect(victim.hp).toBe(100);
    expect(victim.items.map((i) => i.def)).toEqual(["carbine", "sidearm", "knife", "he", "flash", "smoke", "flashlight"]);
    expect(slotItem(victim, 0)!.mag).toBe(WEAPONS.carbine.magazine);
    expect(handSlot(victim)).toBe(0);
  });

  test("the respawn comes exactly the delay after the death, whether the killer steps before or after the victim", () => {
    for (const killerFirst of [true, false]) {
      const sim = rangeSim();
      // Roster order is step order: the soldier added first acts first each tick.
      const first = addAt(sim, 5.5, 4.5, { name: "first" });
      const second = addAt(sim, 15.5, 4.5, { name: "second", team: 1, aim: Math.PI });
      const [killer, victim] = killerFirst ? [first, second] : [second, first];
      victim.hp = 1;
      const aim = Math.atan2(victim.y - killer.y, victim.x - killer.x);
      const log = runTicks(sim, 1, () => new Map([[killer.id, cmd({ aimAngle: aim, buttons: BUTTON.Fire })]]));
      log.push(...runTicks(sim, Math.round(sim.rules.respawnDelay * 64) + 4));
      const died = of(log, "death")[0]!.at;
      const back = of(log, "spawn").find((e) => e.soldierId === victim.id)!.at;
      expect({ killerFirst, ticks: back - died }).toEqual({ killerFirst, ticks: Math.round(sim.rules.respawnDelay * 64) });
    }
  });

  test("Space respawns at once, but not in the first moments after death", () => {
    const { sim, killer, victim } = duel(10);
    kill(sim, killer, victim);
    runTicks(sim, 2, (i) => new Map([[victim.id, cmd({ buttons: i === 0 ? BUTTON.Respawn : 0 })]]));
    expect(victim.alive).toBe(false);
    runTicks(sim, Math.round(MIN_DEAD_TIME * 64));
    runTicks(sim, 1, () => new Map([[victim.id, cmd({ buttons: BUTTON.Respawn })]]));
    expect(victim.alive).toBe(true);
  });

  test("bots respawn after their own delay", () => {
    const { sim, killer, victim } = duel(10, { victimBot: true });
    kill(sim, killer, victim);
    const delay = sim.rules.botRespawnDelay;
    expect(delay).toBeGreaterThan(sim.rules.respawnDelay);
    runTicks(sim, Math.round((delay - 0.1) * 64));
    expect(victim.alive).toBe(false);
    runTicks(sim, Math.round(0.2 * 64));
    expect(victim.alive).toBe(true);
  });

  test("dead soldiers do not move, shoot or pick things up", () => {
    const { sim, killer, victim } = duel(10);
    kill(sim, killer, victim);
    const x = victim.x;
    const log = hold(sim, victim.id, cmd({ moveX: 1, buttons: BUTTON.Fire | BUTTON.Use }), 1);
    expect(victim.x).toBe(x);
    expect(of(log, "shot")).toHaveLength(0);
    expect(of(log, "pickup")).toHaveLength(0);
  });
});
