/**
 * The Phase 3 shotguns (sim/content/arsenal/shotguns.ts): the Nova, the
 * XM1014, the Sawed-Off and the MAG-7 — their CS2 numbers, deadly close and
 * useless far (the kill distances the definitions' table promises), the
 * pellets' fan and falloff, the pump and the semi-automatic cycles, shell
 * reloads and the MAG-7's box, reproducible kick, and the bots' hints.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { SHOTGUNS } from "../src/sim/content/arsenal/shotguns";
import { falloffDamage } from "../src/sim/damage/damage";
import { held } from "../src/sim/items/inventory";
import { reloadOf } from "../src/sim/items/reload";
import { spreadCone } from "../src/sim/items/spread";
import { wrapAngle } from "../src/core/math";
import { heldItem } from "../src/sim/loadout";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { cycleTicks, fire, fireOfDef, range } from "./arsenal-long-kit";
import { addAt, cmd, of, runTicks, seconds } from "./sim-fixtures";
import { ARENA } from "./sim-yards";

const ID = ["nova", "xm1014", "sawedoff", "mag7"] as const;

/** Still shots, a cycle apart, at an unarmoured soldier `d` m away: the damage it took, and whether it fell. */
function blast(gun: string, d: number, shots = 1): { damage: number; pellets: number; dead: boolean } {
  const r = range(gun, d);
  const hits = of(fire(r, shots), "hit").filter((h) => h.targetId === r.target.id);
  return { damage: hits.reduce((s, h) => s + h.damage, 0), pellets: hits.length, dead: !r.target.alive };
}

/** How far each gun kills (the table in content/arsenal/shotguns.ts): one shot to `one`, two to `two`, ≤ 20 hp from `weak`. */
const REACH: Readonly<Record<(typeof ID)[number], { one: number; two: number; weak: number }>> = {
  nova: { one: 5, two: 8, weak: 12 },
  xm1014: { one: 3.5, two: 6, weak: 13 },
  sawedoff: { one: 3.5, two: 5, weak: 8 },
  mag7: { one: 5.5, two: 8, weak: 13 },
};

describe("the shotguns' numbers (CS2's, in the Scattergun's terms)", () => {
  test("the family, in order, all primaries firing pellets of 12 gauge", () => {
    expect(SHOTGUNS.map((d) => d.id)).toEqual([...ID]);
    for (const id of ID) {
      const d = ITEMS.get(id);
      const f = fireOfDef(id);
      expect({ id, category: d.category, ammo: d.ammo!.types, type: f.damageType, tag: d.tags.includes("shotgun") }).toEqual({ id, category: "primary", ammo: ["12g"], type: "pellet", tag: true });
    }
  });

  test("pellets × damage, rate, magazine, reload, draw, speed (CS2's units through content/arsenal/cs2.ts) and weight", () => {
    const row = (id: string) => {
      const d = ITEMS.get(id);
      const f = fireOfDef(id);
      const r = reloadOf(d);
      return [f.pellets, f.damage, f.trigger.rpm, f.trigger.press, d.ammo!.magazine, d.ammo!.reserve, r.kind, r.kind === "shell" ? r.perShell : r.kind === "mag" ? r.time : 0, d.drawTime, d.runSpeed, d.weight];
    };
    expect(row("nova")).toEqual([9, 13, 68, "hold", 8, 32, "shell", 0.5, 0.9, 4.64, 3.5]);
    expect(row("xm1014")).toEqual([6, 16, 171, "hold", 7, 32, "shell", 0.45, 1.0, 4.58, 3.8]);
    expect(row("sawedoff")).toEqual([8, 18, 71, "hold", 7, 32, "shell", 0.55, 0.8, 4.52, 2.8]);
    expect(row("mag7")).toEqual([8, 15, 71, "hold", 5, 32, "mag", 2.5, 0.95, 4.7, 4.0]);
  });

  test("full damage to the falloff start, then it falls away fast", () => {
    for (const id of ID) {
      const f = fireOfDef(id);
      expect(falloffDamage(f, 0)).toBe(f.damage);
      expect(falloffDamage(f, f.falloffStart)).toBe(f.damage);
      expect(falloffDamage(f, f.falloffStart + 10)).toBeLessThanOrEqual(Math.ceil(f.damage * 0.4));
    }
  });

  test("the Sawed-Off's cone is the widest by far, the MAG-7's the tightest; the Sawed-Off reaches least", () => {
    const base = (id: string) => fireOfDef(id).spread.base;
    for (const id of ID) {
      expect(base("sawedoff")).toBeGreaterThanOrEqual(base(id));
      expect(base("mag7")).toBeLessThanOrEqual(base(id));
      expect(fireOfDef("sawedoff").range).toBeLessThanOrEqual(fireOfDef(id).range);
    }
    expect(base("sawedoff")).toBeGreaterThan(base("nova") * 1.6);
  });
});

describe("deadly close, useless far (unarmoured, still)", () => {
  test("one shot kills out to each gun's reach", () => {
    for (const id of ID) for (const d of [1, 2, REACH[id].one]) expect({ id, d, dead: blast(id, d).dead }).toEqual({ id, d, dead: true });
  });

  test("a metre past it one shot does not, and two do out to their reach", () => {
    for (const id of ID) {
      expect({ id, dead: blast(id, REACH[id].one + 1).dead }).toEqual({ id, dead: false });
      for (const d of [REACH[id].one + 1, REACH[id].two]) expect({ id, d, dead: blast(id, d, 2).dead }).toEqual({ id, d, dead: true });
    }
  });

  test("far off a shot does next to nothing (a fifth of a life at most)", () => {
    for (const id of ID) for (const d of [REACH[id].weak, REACH[id].weak + 3]) expect(blast(id, d).damage).toBeLessThanOrEqual(20);
    // The Sawed-Off's pellets are gone past its 12 m.
    expect(blast("sawedoff", 14).pellets).toBe(0);
  });

  test("close in, the Sawed-Off is the most devastating: the most damage from a single shot at 3 m", () => {
    const at3 = (id: string) => blast(id, 3, 1).damage;
    for (const id of ID) expect(at3("sawedoff")).toBeGreaterThanOrEqual(at3(id) - 12);
    expect(fireOfDef("sawedoff").pellets * fireOfDef("sawedoff").damage).toBeGreaterThan(Math.max(...ID.filter((i) => i !== "sawedoff").map((i) => fireOfDef(i).pellets * fireOfDef(i).damage)));
  });

  test("against armour, CS2's armour penetration: the MAG-7 and the Sawed-Off still kill with one close in, the Nova and the XM1014 take two", () => {
    // Shots to kill a soldier with full kevlar, 2 m and 4 m away (the share of each pellet through the kevlar: CS2's).
    const ARMOURED: Readonly<Record<(typeof ID)[number], readonly [number, number]>> = { nova: [2, 2], xm1014: [2, 2], sawedoff: [1, 2], mag7: [1, 1] };
    for (const id of ID) {
      const shots = (d: number) => {
        const r = range(id, d, { armour: 100 });
        for (let n = 1; n <= 4; n++) {
          fire(r, 1);
          if (!r.target.alive) return n;
        }
        return Infinity;
      };
      expect({ id, shots: [shots(2), shots(4)] }).toEqual({ id, shots: [...ARMOURED[id]] });
    }
    expect(ID.map((id) => fireOfDef(id).armourPierce)).toEqual([0.5, 0.8, 0.75, 0.75]);
  });
});

describe("the pellets", () => {
  test("fan evenly across the cone, as many as the gun throws", () => {
    for (const id of ID) {
      const r = range(id, 30);
      const cone = spreadCone(r.shooter);
      const log = fire(r, 1);
      const shot = of(log, "shot")[0]!;
      const devs = of(log, "bullet").map((b) => wrapAngle(Math.atan2(b.y1 - b.y0, b.x1 - b.x0) - shot.angle));
      expect(devs).toHaveLength(fireOfDef(id).pellets);
      for (const dv of devs) expect(Math.abs(dv)).toBeLessThanOrEqual(cone + 1e-9);
      expect(Math.max(...devs) - Math.min(...devs)).toBeGreaterThan(cone);
    }
  });
});

describe("the cycles", () => {
  test("the pumps fire while held at their rate; the XM1014 as fast as 171 rpm", () => {
    for (const id of ID) {
      const r = range(id, 30);
      const at = of(runTicks(r.sim, 64 * 2, () => new Map([[r.shooter.id, cmd({ buttons: BUTTON.Fire })]])), "shot").map((e) => e.at);
      const rpm = fireOfDef(id).trigger.rpm;
      expect(at.length).toBe(Math.min(ITEMS.get(id).ammo!.magazine, Math.floor((2 * rpm) / 60) + 1));
      for (let i = 1; i < at.length; i++) expect(seconds(at[i]! - at[i - 1]!)).toBeCloseTo(60 / rpm, 1);
    }
  });

  test("the Nova, the XM1014 and the Sawed-Off load shell by shell, and a press cuts it short", () => {
    for (const id of ["nova", "xm1014", "sawedoff"]) {
      const r = range(id, 30);
      heldItem(r.shooter)!.mag = 3;
      const log = runTicks(r.sim, Math.ceil(5 / TICK_DT), (k) => new Map([[r.shooter.id, cmd({ buttons: k === 0 ? BUTTON.Reload : 0 })]]));
      const shells = of(log, "reload").filter((e) => e.stage === "shell");
      const per = (reloadOf(ITEMS.get(id)) as { perShell: number }).perShell;
      expect(shells).toHaveLength(ITEMS.get(id).ammo!.magazine - 3);
      for (let i = 1; i < shells.length; i++) expect(seconds(shells[i]!.at - shells[i - 1]!.at)).toBeCloseTo(per, 1);
      expect(of(log, "reload").at(-1)!.stage).toBe("done");
      // A second reload, cut short by a press after the first shell: it fires with what is loaded.
      heldItem(r.shooter)!.mag = 1;
      const cut = Math.ceil((0.3 + per + 0.05) / TICK_DT);
      const log2 = runTicks(r.sim, cut + 3, (k) => new Map([[r.shooter.id, cmd({ buttons: k === 0 ? BUTTON.Reload : k === cut ? BUTTON.Fire : 0 })]]));
      expect({ id, cancelled: of(log2, "reload").at(-1)!.stage, shot: of(log2, "shot").length }).toEqual({ id, cancelled: "cancel", shot: 1 });
    }
  });

  test("the MAG-7 swaps its whole box in 2.5 s, the pump racked last", () => {
    const r = range("mag7", 30);
    heldItem(r.shooter)!.mag = 0;
    const start = r.sim.state.tick + 1;
    const log = runTicks(r.sim, Math.ceil(3 / TICK_DT), (k) => new Map([[r.shooter.id, cmd({ buttons: k === 0 ? BUTTON.Reload : 0 })]]));
    const stages = of(log, "reload");
    expect(stages.map((e) => e.stage)).toEqual(["start", "magOut", "magIn", "bolt", "done"]);
    expect(seconds(stages.at(-1)!.at - start)).toBeCloseTo(2.5, 1);
    expect(heldItem(r.shooter)!.mag).toBe(5);
  });

  test("the XM1014's kick climbs as it is held, and is the same every time", () => {
    const angles = () => {
      const r = range("xm1014", 30);
      return of(runTicks(r.sim, 64, () => new Map([[r.shooter.id, cmd({ buttons: BUTTON.Fire })]])), "shot").map((e) => e.angle);
    };
    const a = angles();
    expect(a.length).toBeGreaterThanOrEqual(3);
    expect(Math.abs(a[2]!)).toBeGreaterThan(Math.abs(a[0]!));
    expect(angles()).toEqual(a);
  });
});

describe("the bots' hints", () => {
  test("every shotgun is a bot's close-in weapon: it likes a few metres and opens fire only inside its reach", () => {
    for (const id of ID) {
      const b = ITEMS.get(id).bot!;
      expect({ id, role: b.role }).toEqual({ id, role: "fight" });
      expect(b.range).toBeLessThanOrEqual(5);
      expect(b.fireRange).toBeLessThanOrEqual(REACH[id].weak + 1.5);
      expect(b.fireRange).toBeGreaterThan(REACH[id].two);
    }
    expect(ITEMS.get("xm1014").bot!.burst[1]).toBeGreaterThan(1);
  });

  test("a bot with a shotgun draws its sidearm at 20 m, and takes the shotgun back up close", () => {
    for (const id of ID) {
      const sim = new Sim(ARENA, { seed: 5, rules: { godMode: true, botViewHalfWidth: 30, botViewHalfHeight: 12, botsCrouch: false } });
      const bot = addAt(sim, 2.5, 2.5, { team: 1, isBot: true, name: "bot", primary: id, aim: 0 });
      const foe = addAt(sim, 22.5, 2.5, { team: 0, name: "target", aim: Math.PI });
      const inHand: string[] = [];
      for (let i = 0; i < Math.round(1.5 / TICK_DT); i++) {
        runTicks(sim, 1, () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
        inHand.push(held(bot)?.def ?? "");
      }
      expect({ id, far: inHand.at(-1) }).toEqual({ id, far: "sidearm" });
      foe.x = bot.x + 3;
      for (let i = 0; i < Math.round(1.5 / TICK_DT); i++) runTicks(sim, 1, () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
      expect({ id, near: held(bot)?.def }).toEqual({ id, near: id });
      expect(cycleTicks(ITEMS.get(id))).toBeGreaterThan(0);
    }
  });
});
