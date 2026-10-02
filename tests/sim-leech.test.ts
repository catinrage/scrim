/**
 * A blade that drinks (sim/melee/leech.ts: `MeleeAction.leech`) through the Bloodthirst Blade
 * (content/arcana/nature.ts): each blow gives its wielder back half of the health it took — what the damage path
 * let through, no more than the body had —, through the heal path: never over full, and a hook may change it.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { BLOODTHIRST_BLADE, BLOODTHIRST_LEECH } from "../src/sim/content/arcana/nature";
import { statusAmount } from "../src/sim/damage/status";
import type { MeleeAction } from "../src/sim/items/types";
import { shieldOf } from "../src/sim/melee/shield-plate";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { addAt, arm, cmd, of, rangeSim, runTicks, setRules, DUMMY_RANGE, type Logged } from "./sim-fixtures";

const BLADE = BLOODTHIRST_BLADE.id;
const SLASH = BLOODTHIRST_BLADE.fire as MeleeAction;
const THRUST = BLOODTHIRST_BLADE.alt as MeleeAction;

/** A soldier at (10.5, 4.5) with `hp` left and `item` in hand, aiming east at an enemy a metre off. */
function duel(hp: number, item = BLADE, sim: Sim = rangeSim({ rules: { spawnProtection: 0 } })): { sim: Sim; s: Soldier; foe: Soldier } {
  const s = addAt(sim, 10.5, 4.5);
  arm(sim, s, item);
  s.drawTimer = 0;
  s.hp = hp;
  const foe = addAt(sim, 11.5, 4.5, { team: 1, aim: Math.PI });
  return { sim, s, foe };
}

/** One press of `buttons` by `s`. */
const blow = (sim: Sim, s: Soldier, buttons: number = BUTTON.Fire): Logged[] => runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons })]]));

describe("a blade that drinks (the Bloodthirst Blade)", () => {
  test("its definition: a blade's wound, 50 a slash and 80 a thrust, half of what each takes back to its wielder", () => {
    expect(BLOODTHIRST_BLADE).toMatchObject({ category: "melee", droppable: true });
    expect(SLASH).toMatchObject({ kind: "melee", damage: 50, damageType: "blade", heavy: false, leech: 0.5 });
    expect(THRUST).toMatchObject({ kind: "melee", damage: 80, damageType: "blade", heavy: true, leech: 0.5 });
    expect(BLOODTHIRST_LEECH).toBe(0.5);
    // No other blade drinks.
    for (const id of ["knife", "machete", "chainsaw"]) expect((ITEMS.get(id).fire as MeleeAction).leech).toBeUndefined();
  });

  test("a slash takes 50 and gives 25 back; a thrust takes 80 and gives 40 back", () => {
    const d = duel(40);
    const log = blow(d.sim, d.s);
    expect(of(log, "hit")[0]).toMatchObject({ targetId: d.foe.id, attackerId: d.s.id, source: BLADE, damage: 50, hpLeft: 50 });
    expect(of(log, "heal")).toEqual([expect.objectContaining({ targetId: d.s.id, targetKind: "soldier", amount: 25, hpLeft: 65, source: BLADE })]);
    expect(of(log, "leech")).toEqual([expect.objectContaining({ soldierId: d.s.id, targetId: d.foe.id, targetKind: "soldier", item: BLADE, taken: 50, healed: 25 })]);
    expect(d.s.hp).toBe(65);
    // Where the blow landed: on the foe's near edge, at the blade's height.
    const [l] = of(log, "leech");
    expect(l!.x).toBeCloseTo(11.5 - d.foe.radius, 6);
    expect(l!.y).toBeCloseTo(4.5, 6);
    expect(l!.z).toBeCloseTo(SLASH.height, 6);
    // And its wound bleeds, as a blade's does.
    expect(statusAmount(d.foe, "bleeding")).toBeGreaterThan(0);
    const t = duel(10);
    t.foe.hp = 100;
    const thrust = blow(t.sim, t.s, BUTTON.Alt);
    expect(of(thrust, "leech")[0]).toMatchObject({ taken: 80, healed: 40 });
    expect(t.s.hp).toBe(50);
  });

  test("never above full health: the heal stops there, and at full nothing is healed — the blow still says what it took", () => {
    const d = duel(90);
    const log = blow(d.sim, d.s);
    expect(d.s.hp).toBe(100);
    expect(of(log, "heal")[0]).toMatchObject({ amount: 10, hpLeft: 100 });
    expect(of(log, "leech")[0]).toMatchObject({ taken: 50, healed: 10 });
    const full = duel(100);
    const again = blow(full.sim, full.s);
    expect(full.s.hp).toBe(100);
    expect(of(again, "heal")).toEqual([]);
    expect(of(again, "leech")[0]).toMatchObject({ taken: 50, healed: 0 });
  });

  test("half of what the blow truly took: no more than the body had, and less through armour", () => {
    // A foe with 20 left: the slash kills it, and took 20.
    const weak = duel(40);
    weak.foe.hp = 20;
    const kill = blow(weak.sim, weak.s);
    expect(weak.foe.alive).toBe(false);
    expect(of(kill, "leech")[0]).toMatchObject({ taken: 20, healed: 10 });
    expect(weak.s.hp).toBe(50);
    expect(of(kill, "death")[0]).toMatchObject({ victimId: weak.foe.id, killerId: weak.s.id, source: BLADE });
    // Kevlar takes half of the blade's 50: 25 off the health, 13 back (the half point rounded up).
    const armoured = duel(40);
    armoured.foe.armour = 100;
    const log = blow(armoured.sim, armoured.s);
    expect(of(log, "hit")[0]).toMatchObject({ damage: 25, armourDamage: 25 });
    expect(of(log, "leech")[0]).toMatchObject({ taken: 25, healed: 13 });
    expect(armoured.s.hp).toBe(53);
  });

  test("a blow that takes nothing drinks nothing: god mode, a shield's plate, a swing at the air", () => {
    const god = duel(40);
    setRules(god.sim, { godMode: true });
    const spared = blow(god.sim, god.s);
    expect(of(spared, "hit")[0]).toMatchObject({ damage: 0 });
    expect(of(spared, "leech")).toEqual([]);
    expect(god.s.hp).toBe(40);
    // A riot shield up in front takes a blade whole.
    const shield = duel(40);
    arm(shield.sim, shield.foe, "p2000");
    shield.sim.give(shield.foe.id, "riot-shield");
    shield.foe.drawTimer = 0;
    shieldOf(shield.foe)!.mode = 0;
    const blocked = runTicks(shield.sim, 1, () => new Map([[shield.s.id, cmd({ buttons: BUTTON.Fire })], [shield.foe.id, cmd({ aimAngle: Math.PI })]]));
    expect(of(blocked, "block")).toHaveLength(1);
    expect(of(blocked, "leech")).toEqual([]);
    expect(shield.s.hp).toBe(40);
    // Nobody in reach.
    const alone = rangeSim();
    const s = addAt(alone, 10.5, 4.5);
    arm(alone, s, BLADE);
    s.drawTimer = 0;
    s.hp = 40;
    expect(of(blow(alone, s), "leech")).toEqual([]);
  });

  test("a training dummy bleeds no less: half the blow back, no more than it had", () => {
    const sim = rangeSim({ map: DUMMY_RANGE, rules: { spawnProtection: 0 } });
    const s = addAt(sim, 11.6, 4.5);
    arm(sim, s, BLADE);
    s.drawTimer = 0;
    s.hp = 30;
    const log = blow(sim, s);
    expect(of(log, "hit")[0]).toMatchObject({ targetKind: "dummy", damage: 50 });
    expect(of(log, "leech")[0]).toMatchObject({ targetKind: "dummy", taken: 50, healed: 25 });
    expect(s.hp).toBe(55);
  });

  test("through the hooks: a damage hook that halves the blow halves the drink; a heal hook can cancel it", () => {
    const d = duel(40);
    const off = d.sim.hooks.damage.add((_ctx, _id, info) => ({ ...info, damage: info.damage / 2 }));
    expect(of(blow(d.sim, d.s), "leech")[0]).toMatchObject({ taken: 25, healed: 13 });
    off();
    const c = duel(40);
    c.sim.hooks.heal.add(() => 0);
    const log = blow(c.sim, c.s);
    expect(of(log, "leech")[0]).toMatchObject({ taken: 50, healed: 0 });
    expect(of(log, "heal")).toEqual([]);
    expect(c.s.hp).toBe(40);
  });

  test("the same blows, the same fight", () => {
    const run = (): string => {
      const d = duel(35);
      d.foe.hp = 400;
      const log = runTicks(d.sim, 160, (i) => new Map([[d.s.id, cmd({ buttons: i % 80 < 40 ? BUTTON.Fire : BUTTON.Alt })]]));
      return JSON.stringify([of(log, "leech"), d.s.hp, d.sim.stateHash()]);
    };
    expect(run()).toBe(run());
  });
});
