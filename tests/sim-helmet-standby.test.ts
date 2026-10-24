/**
 * What a game of rounds stands on, in the sim itself (no mode needs to be Strike for any of it): a soldier's helmet —
 * armour as data (sim/damage/profiles.ts `resist`, content/profiles.ts HELMET_ZONES) —, the `standby` status that
 * holds a soldier where it was put and keeps its hands from attacking (content/statuses.ts; sim/soldier-step.ts), and
 * the fields a soldier's money is kept in, with whose they are to know (sim/field-groups.ts).
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { PROFILES, STATUSES } from "../src/sim/content";
import { BODY_ZONES, HELMET_ZONES } from "../src/sim/content/profiles";
import { applyDamage } from "../src/sim/damage/damage";
import { resist } from "../src/sim/damage/profiles";
import { applyStatus, isDisarmed, isHeld, statusAmount } from "../src/sim/damage/status";
import { SOLDIER_GROUPS } from "../src/sim/field-groups";
import { held } from "../src/sim/items/inventory";
import { respawn } from "../src/sim/respawn";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, arm, cmd, of, RANGE, rangeSim, runTicks } from "./sim-fixtures";
import { onAim } from "./grid-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

describe("a helmet", () => {
  test("is armour's data: under one, a round through the centre is scaled as the profile's armour says — a body hit", () => {
    const soldier = PROFILES.get("soldier");
    const centre = BODY_ZONES.find((z) => z.id === "centre")!;
    expect([soldier.armour?.helmet, HELMET_ZONES, centre.scale]).toEqual([HELMET_ZONES, { centre: 1 }, 1.25]);
    const through = blow({ damage: 40, offset: 0 });
    expect([resist(soldier, through).damage, resist(soldier, through, 0, true).damage]).toEqual([50, 40]);
    // The zone is still told (a centre hit is a centre hit: the feedback's to show), and the other zones are as they were.
    expect(resist(soldier, through, 0, true).zone).toBe("centre");
    for (const offset of [0.5, 0.9]) expect(resist(soldier, blow({ damage: 40, offset }), 0, true)).toEqual(resist(soldier, blow({ damage: 40, offset })));
    // A profile that says nothing of helmets is not changed by one.
    const dummy = PROFILES.get("dummy");
    expect(resist(dummy, through, 0, true).damage).toBe(resist(dummy, through).damage);
  });

  test("lowers a centre hit to a body hit while the armour under it lasts; with none left it is no helmet", () => {
    const hit = (armour: number, helmet: boolean, offset: number): number => {
      const sim = new Sim(RANGE);
      const s = addAt(sim, 5.5, 3.5);
      s.armour = armour;
      s.helmet = helmet;
      return applyDamage(sim, s.id, blow({ damage: 40, offset }));
    };
    // Bare: 40 through the centre is 50. Kevlar takes half of it; with a helmet the round counts as a body hit: half of 40.
    expect([hit(0, false, 0), hit(100, false, 0), hit(100, true, 0)]).toEqual([50, 25, 20]);
    expect([hit(0, true, 0), hit(100, true, 0.5), hit(100, false, 0.5), hit(100, true, 0.9)]).toEqual([50, 20, 20, 15]);
  });

  test("goes with the life it was worn in; a soldier starts with none, no money and nothing bought", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 3.5);
    expect([s.helmet, s.money, s.bought]).toEqual([false, 0, []]);
    s.helmet = true;
    s.armour = 100;
    applyDamage(sim, s.id, blow({ damage: 500 }));
    expect(s.alive).toBe(false);
    respawn(sim, s);
    expect([s.alive, s.helmet]).toEqual([true, false]);
  });

  test("whose they are to know: the helmet its side's, as its armour is; its money and what it bought its own", () => {
    const [T, O] = [SOLDIER_GROUPS.armour, SOLDIER_GROUPS.buttons];
    expect([SOLDIER_GROUPS.helmet, SOLDIER_GROUPS.money, SOLDIER_GROUPS.bought]).toEqual([T, O, O]);
    expect(T).not.toBe(O);
  });
});

describe("standing by", () => {
  test("the status as data: no speed at all, hands that attack nothing — and not held as a stun holds", () => {
    const def = STATUSES.get("standby");
    expect(def).toMatchObject({ stack: "refresh", maxAmount: 1, mods: { speed: 0 }, disarms: true, keepOnDeath: false });
    expect(def.holds).toBeUndefined();
    // Nothing else disarms but out cold (a sap's takedown, content/sap.ts), which holds too.
    expect(STATUSES.all.filter((d) => d.disarms).map((d) => d.id)).toEqual(["standby", "out"]);
  });

  test("a soldier standing by neither steps nor attacks; it turns, switches what it holds and reloads", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 3.5);
    arm(sim, s, "carbine");
    const gun = held(s)!;
    gun.mag = 3;
    applyStatus(sim, s, "standby", 1, { source: "world", by: -1, hold: 10 });
    expect([statusAmount(s, "standby"), isDisarmed(s), isHeld(s)]).toEqual([1, true, false]);
    const pressing = (i: number) => new Map([[s.id, cmd({ moveX: 1, aimAngle: 1.2, buttons: (i % 2 === 0 ? BUTTON.Fire : 0) | BUTTON.Alt | BUTTON.Gadget })]]);
    const log = runTicks(sim, ticks(1), pressing);
    expect([s.x, s.y, s.vx, s.vy]).toEqual([5.5, 3.5, 0, 0]);
    expect([of(log, "shot").length, of(log, "melee").length, of(log, "dryfire").length, of(log, "throw").length, gun.mag]).toEqual([0, 0, 0, 0, 3]);
    expect(s.aim).toBe(onAim(1.2));
    // Its hands are its own for everything else: it reloads, then draws its knife.
    const reload = runTicks(sim, ticks(4), (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Reload : 0 })]]));
    expect(of(reload, "reload").some((e) => e.stage === "start")).toBe(true);
    expect(gun.mag).toBeGreaterThan(3);
    runTicks(sim, ticks(1), (i) => new Map([[s.id, cmd({ slot: i === 0 ? 2 : -1 })]]));
    expect(held(s)?.def).not.toBe("carbine");
    expect([s.x, s.y]).toEqual([5.5, 3.5]);
  });

  test("it lasts its dose's hold and no longer: then the soldier steps, and a fresh press fires", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 3.5);
    arm(sim, s, "carbine");
    applyStatus(sim, s, "standby", 1, { source: "world", by: -1, hold: 0.5 });
    const held0 = runTicks(sim, ticks(0.5), () => new Map([[s.id, cmd({ moveX: 1 })]]));
    expect([s.x, of(held0, "shot").length, statusAmount(s, "standby")]).toEqual([5.5, 0, 1]);
    // (A status goes one tick after its hold is out: sim/damage/status-phase.ts.)
    runTicks(sim, 2, () => new Map([[s.id, cmd({ moveX: 1 })]]));
    expect(statusAmount(s, "standby")).toBe(0);
    const free = runTicks(sim, ticks(0.5), (i) => new Map([[s.id, cmd({ moveX: 1, buttons: i > 2 ? BUTTON.Fire : 0 })]]));
    expect(s.x).toBeGreaterThan(5.6);
    expect(of(free, "shot").length).toBeGreaterThan(0);
    expect(isDisarmed(s)).toBe(false);
  });

  test("it does not outlive a death", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 3.5);
    applyStatus(sim, s, "standby", 1, { source: "world", by: -1, hold: 10 });
    applyDamage(sim, s.id, blow({ damage: 500 }));
    expect([s.alive, statusAmount(s, "standby")]).toEqual([false, 0]);
  });
});
