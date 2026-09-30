/**
 * The Phase 3 snipers (sim/content/arsenal/snipers.ts): the SSG 08, the AWP,
 * the G3SG1 and the SCAR-20 — their CS2 numbers, what one round does by zone
 * and distance with and without armour, the scope's two levels, the bolt and
 * the semi-automatic triggers, reproducible kick, and the bots' hints.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { AMMO, ITEMS } from "../src/sim/content";
import { SNIPERS } from "../src/sim/content/arsenal/snipers";
import { reloadOf } from "../src/sim/items/reload";
import { spreadCone } from "../src/sim/items/spread";
import { load } from "../src/sim/items/weight";
import { held } from "../src/sim/items/inventory";
import { heldItem } from "../src/sim/loadout";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { cycleTicks, fire, fireOfDef, LONG_RANGE, range, roundOn, roundsToKill, shotsToKill } from "./arsenal-long-kit";
import { addAt, arm, cmd, of, rangeSim, runTicks, seconds, tapping } from "./sim-fixtures";

const ID = ["ssg08", "awp", "g3sg1", "scar20"] as const;
const BOLT = ["ssg08", "awp"] as const;
const AUTO = ["g3sg1", "scar20"] as const;

describe("the snipers' numbers (CS2's, in this game's units)", () => {
  test("the family, in order, all primaries that scope twice", () => {
    expect(SNIPERS.map((d) => d.id)).toEqual([...ID]);
    for (const id of ID) {
      const d = ITEMS.get(id);
      expect({ id, category: d.category, alt: d.alt?.kind, levels: d.alt?.kind === "zoom" ? d.alt.levels : 0, tags: d.tags.includes("sniper") }).toEqual({ id, category: "primary", alt: "zoom", levels: 2, tags: true });
    }
  });

  test("damage, rate, magazine, reload, draw, speed, weight, calibre, falloff and range", () => {
    const row = (id: string) => {
      const d = ITEMS.get(id);
      const f = fireOfDef(id);
      const reload = reloadOf(d);
      return [f.damage, f.trigger.rpm, d.ammo!.magazine, d.ammo!.reserve, reload.kind === "mag" ? reload.time : 0, d.drawTime, d.runSpeed, d.weight, d.ammo!.types[0], f.falloff, f.range];
    };
    // Speeds and falloffs through the families' one conversion (content/arsenal/cs2.ts): CS2's 230, 200 and 215
    // units a second; its range modifiers 0.98 and 0.99 at ^1.34.
    expect(row("ssg08")).toEqual([88, 48, 10, 90, 3.7, 1.0, 4.76, 3.9, "308", 0.973, 140]);
    expect(row("awp")).toEqual([115, 41, 5, 30, 3.7, 1.3, 4.4, 6.5, "338", 0.987, 150]);
    expect(row("g3sg1")).toEqual([80, 240, 20, 90, 4.7, 1.2, 4.58, 5.5, "762x51", 0.973, 130]);
    expect(row("scar20")).toEqual([80, 240, 20, 90, 3.1, 1.1, 4.58, 5.2, "762x51", 0.973, 130]);
  });

  test("the calibres go through armour classes in order: the .338 Lapua most, then the .308, then the 7.62 NATO", () => {
    const pen = (id: string) => AMMO.get(ITEMS.get(id).ammo!.types[0]!).penetration;
    expect(pen("awp")).toBeGreaterThan(pen("ssg08"));
    expect(pen("ssg08")).toBeGreaterThan(pen("g3sg1"));
    expect(pen("g3sg1")).toBe(pen("scar20"));
    // All of them go through more than the Carbine's 5.56.
    for (const id of ID) expect(pen(id)).toBeGreaterThan(AMMO.get("556").penetration);
  });

  test("the SSG 08 is the light, quick one; the AWP the heavy, slow one", () => {
    const d = (id: string) => ITEMS.get(id);
    for (const id of ID) {
      expect(d("ssg08").runSpeed).toBeGreaterThanOrEqual(d(id).runSpeed);
      expect(d("awp").runSpeed).toBeLessThanOrEqual(d(id).runSpeed);
      expect(d("awp").drawTime).toBeGreaterThanOrEqual(d(id).drawTime);
    }
    // Moving and unscoped, the SSG 08 forgives far more than the AWP.
    expect(fireOfDef("ssg08").spread.moving).toBeLessThan(fireOfDef("awp").spread.moving / 2);
    expect(fireOfDef("ssg08").spread.base).toBeLessThan(fireOfDef("awp").spread.base);
    // A whole kit with the AWP is just past the 8 kg allowance (a touch slower); with the SSG 08, not at all.
    const kit = (primary: string) => {
      const sim = rangeSim();
      return load(addAt(sim, 5.5, 4.5, { primary }));
    };
    expect(kit("ssg08")).toBe(1);
    expect(kit("awp")).toBeLessThan(1);
    expect(kit("awp")).toBeGreaterThan(0.97);
  });
});

describe("what a round does (scoped, still)", () => {
  test("the AWP kills an unarmoured soldier through the centre at any range, through the body out to 110 m; a graze does not", () => {
    for (const d of [5, 30, 60, 100, 110]) {
      expect({ d, centre: roundsToKill("awp", d, "centre"), body: roundsToKill("awp", d, "body"), graze: roundsToKill("awp", d, "graze") }).toEqual({ d, centre: 1, body: 1, graze: 2 });
    }
    expect({ centre: roundsToKill("awp", 140, "centre"), body: roundsToKill("awp", 140, "body") }).toEqual({ centre: 1, body: 2 });
  });

  test("the SSG 08 kills through the centre out to 35 m, the body takes two", () => {
    for (const d of [5, 20, 35]) expect(roundsToKill("ssg08", d, "centre")).toBe(1);
    expect(roundsToKill("ssg08", 50, "centre")).toBe(2);
    for (const d of [5, 60]) expect({ d, body: roundsToKill("ssg08", d, "body"), graze: roundsToKill("ssg08", d, "graze") }).toEqual({ d, body: 2, graze: 2 });
  });

  test("the auto-snipers are a two-tap: 99 through the centre at 5 m, any two rounds within 60 m", () => {
    for (const id of AUTO) {
      expect(roundOn(id, 5, "centre").hp).toBe(99);
      // Point-blank the centre still kills (80 × 1.25 before any falloff).
      expect(roundOn(id, 1, "centre").hp).toBe(100);
      for (const zone of ["centre", "body", "graze"] as const) for (const d of [5, 30, 60]) expect({ id, zone, d, n: roundsToKill(id, d, zone) }).toEqual({ id, zone, d, n: 2 });
    }
  });

  test("against armour, CS2's armour penetration: the AWP still kills through the centre or the body, the others take two", () => {
    const A = 100;
    const zones = (id: string, d: number) => (["centre", "body", "graze"] as const).map((z) => roundsToKill(id, d, z, A));
    // 97.5 % of the AWP's round goes through the kevlar: armoured or not, one through the centre or the body (armoured,
    // the body out to 95 m).
    for (const d of [5, 30, 90]) expect({ d, awp: zones("awp", d) }).toEqual({ d, awp: [1, 1, 2] });
    expect(zones("awp", 100)).toEqual([1, 2, 2]);
    for (const d of [5, 30]) expect({ d, ssg08: zones("ssg08", d) }).toEqual({ d, ssg08: [2, 2, 2] });
    expect(zones("ssg08", 60)).toEqual([2, 2, 3]);
    for (const id of AUTO) for (const d of [5, 30, 100]) expect({ id, d, n: zones(id, d) }).toEqual({ id, d, n: [2, 2, 3] });
    // The share each lets through: CS2's.
    expect(SNIPERS.map((s) => [s.id, (s.fire as { armourPierce?: number }).armourPierce])).toEqual([["ssg08", 0.85], ["awp", 0.975], ["g3sg1", 0.825], ["scar20", 0.825]]);
    // The Longshot (today's) lets the kevlar take its half, as ever.
    expect(fireOfDef("longshot").armourPierce).toBeUndefined();
    expect(zones("longshot", 30)).toEqual([2, 2, 3]);
  });

  test("in the sim: a scoped AWP round through the body at 60 m kills, armoured or not; the SSG 08's at 30 m through the centre too, through the body not", () => {
    const awp = shotsToKill("awp", 60, { dy: 0.15 });
    expect(awp.shots).toBe(1);
    expect(awp.hits[0]).toMatchObject({ zone: "body" });
    const armoured = shotsToKill("awp", 60, { dy: 0.15, armour: 100 });
    expect(armoured.shots).toBe(1);
    expect(armoured.hits[0]).toMatchObject({ zone: "body" });
    const centre = shotsToKill("ssg08", 30);
    expect(centre.shots).toBe(1);
    expect(centre.hits[0]).toMatchObject({ zone: "centre" });
    const body = shotsToKill("ssg08", 30, { dy: 0.15 });
    expect(body.shots).toBe(2);
    expect(body.hits.map((h) => (h as { zone?: string }).zone)).toEqual(["body", "body"]);
  });

  test("in the sim: the auto-snipers, tapped, drop a soldier in two, armoured or not (82.5 % goes through)", () => {
    for (const id of AUTO) {
      // Half a second apart: each is a fresh first shot (the kick settled, the spread recovered).
      expect(shotsToKill(id, 15, { dy: 0.15, every: 32 }).shots).toBe(2);
      expect(shotsToKill(id, 15, { dy: 0.15, every: 32, armour: 100 }).shots).toBe(2);
    }
  });
});

describe("the scope", () => {
  test("Alt steps through levels 1 and 2 and off; a reload puts it down", () => {
    for (const id of ID) {
      const r = range(id, 20, { scope: false });
      const levels: number[] = [];
      for (let i = 0; i < 3; i++) {
        runTicks(r.sim, 2, (k) => new Map([[r.shooter.id, cmd({ buttons: k === 0 ? BUTTON.Alt : 0 })]]));
        levels.push(r.shooter.scope);
      }
      expect({ id, levels }).toEqual({ id, levels: [1, 2, 0] });
      runTicks(r.sim, 2, (k) => new Map([[r.shooter.id, cmd({ buttons: k === 0 ? BUTTON.Alt : 0 })]]));
      heldItem(r.shooter)!.mag = 1;
      runTicks(r.sim, 2, (k) => new Map([[r.shooter.id, cmd({ buttons: k === 0 ? BUTTON.Reload : 0 })]]));
      expect({ id, scope: r.shooter.scope }).toEqual({ id, scope: 0 });
    }
  });

  test("scoped and still, a bolt-action's every round flies dead on at its full rate; unscoped, never", () => {
    for (const id of BOLT) {
      const r = range(id, 30);
      const log = runTicks(r.sim, 64 * 5, tapping(r.shooter.id, BUTTON.Fire));
      const shots = of(log, "shot");
      expect(shots.length).toBeGreaterThanOrEqual(3);
      for (const e of shots) expect({ id, spread: e.spread, angle: e.angle }).toEqual({ id, spread: 0, angle: 0 });
      const loose = range(id, 30, { scope: false });
      for (const e of of(runTicks(loose.sim, 64 * 3, tapping(loose.shooter.id, BUTTON.Fire)), "shot")) expect(e.spread!).toBeGreaterThanOrEqual(fireOfDef(id).spread.base);
    }
  });

  test("scoped, an auto-sniper's first round is all but dead on; tapped at its full rate its cone opens", () => {
    for (const id of AUTO) {
      const r = range(id, 30);
      const shots = of(runTicks(r.sim, 64 * 2, tapping(r.shooter.id, BUTTON.Fire)), "shot");
      expect(shots.length).toBeGreaterThanOrEqual(6);
      expect(shots[0]!.spread!).toBeLessThanOrEqual(0.001 + 1e-9);
      expect(shots[5]!.spread!).toBeGreaterThan(0.05);
    }
  });
});

describe("a scope that slows", () => {
  /** Run east for a second at full tilt (or walking), scoped to `level`: the speed reached and the cone a round would leave with. */
  function run(id: string, level: number, walk = false): { speed: number; cone: number } {
    const r = range(id, 30, { scope: false });
    for (let i = 0; i < level; i++) runTicks(r.sim, 2, (k) => new Map([[r.shooter.id, cmd({ buttons: k === 0 ? BUTTON.Alt : 0 })]]));
    runTicks(r.sim, 64, () => new Map([[r.shooter.id, cmd({ moveX: 1, buttons: walk ? BUTTON.Walk : 0 })]]));
    return { speed: Math.hypot(r.shooter.vx, r.shooter.vy), cone: spreadCone(r.shooter) };
  }

  test("scoped, the AWP keeps half its speed and the auto-snipers 0.56 (CS2's 100 and 120); the SSG 08 all of it", () => {
    for (const [id, share] of [["awp", 0.5], ["g3sg1", 0.56], ["scar20", 0.56], ["ssg08", 1]] as const) {
      const free = run(id, 0).speed;
      expect({ id, free: free }).toEqual({ id, free: expect.closeTo(ITEMS.get(id).runSpeed * load(range(id, 30).shooter), 3) });
      for (const level of [1, 2]) expect({ id, level, share: run(id, level).speed / free }).toEqual({ id, level, share: expect.closeTo(share, 3) });
    }
  });

  test("running scoped still spoils the aim (measured against the scoped speed); walking scoped does not", () => {
    for (const id of ["awp", "g3sg1", "ssg08"]) {
      const f = fireOfDef(id);
      const scoped = f.spread.scoped ?? f.spread.base;
      // (A load past the allowance slows the soldier a little, so the AWP's run is a hair short of the full penalty.)
      expect({ id, running: run(id, 1).cone > scoped + 0.9 * f.spread.moving }).toEqual({ id, running: true });
      expect({ id, walking: run(id, 1, true).cone }).toEqual({ id, walking: expect.closeTo(scoped, 6) });
    }
  });
});

describe("the triggers", () => {
  test("the bolt-actions: a press a round, never faster than their bolt", () => {
    for (const id of BOLT) {
      const r = range(id, 30);
      // Held: one round.
      expect(of(runTicks(r.sim, 64 * 2, () => new Map([[r.shooter.id, cmd({ buttons: BUTTON.Fire })]])), "shot")).toHaveLength(1);
      const tapped = range(id, 30);
      const at = of(runTicks(tapped.sim, 64 * 6, tapping(tapped.shooter.id, BUTTON.Fire)), "shot").map((e) => e.at);
      for (let i = 1; i < at.length; i++) expect(seconds(at[i]! - at[i - 1]!)).toBeGreaterThanOrEqual(60 / fireOfDef(id).trigger.rpm - 1e-9);
      expect(fireOfDef(id).trigger).toMatchObject({ press: "press", settles: true });
    }
  });

  test("the auto-snipers: semi-automatic at 240 rpm, a round a press", () => {
    for (const id of AUTO) {
      const r = range(id, 30);
      expect(of(runTicks(r.sim, 64, () => new Map([[r.shooter.id, cmd({ buttons: BUTTON.Fire })]])), "shot")).toHaveLength(1);
      const tapped = range(id, 30);
      const at = of(runTicks(tapped.sim, 64 * 3, tapping(tapped.shooter.id, BUTTON.Fire)), "shot").map((e) => e.at);
      expect(at.length).toBeGreaterThanOrEqual(11);
      for (let i = 1; i < at.length; i++) expect(seconds(at[i]! - at[i - 1]!)).toBeGreaterThanOrEqual(0.25 - 1e-9);
      expect(fireOfDef(id).trigger.settles).toBeUndefined();
    }
  });

  test("a bolt-action reloads with the bolt last (the firing hand's), in its reload time", () => {
    for (const id of ["ssg08", "awp", "g3sg1", "scar20"]) {
      const r = range(id, 30, { scope: false });
      heldItem(r.shooter)!.mag = 0;
      const start = r.sim.state.tick + 1;
      const log = runTicks(r.sim, Math.ceil(6 / TICK_DT), (k) => new Map([[r.shooter.id, cmd({ buttons: k === 0 ? BUTTON.Reload : 0 })]]));
      const stages = of(log, "reload");
      expect(stages.map((e) => e.stage)).toEqual(["start", "magOut", "magIn", "bolt", "done"]);
      const time = (reloadOf(ITEMS.get(id)) as { time: number }).time;
      expect(Math.abs(seconds(stages[4]!.at - start) - time)).toBeLessThanOrEqual(TICK_DT + 1e-9);
      expect(heldItem(r.shooter)!.mag).toBe(ITEMS.get(id).ammo!.magazine);
    }
  });
});

describe("the kick", () => {
  test("is reproducible: the same presses from the same soldier fly the same lines", () => {
    for (const id of ID) {
      const lines = () => {
        const r = range(id, 30, { scope: false });
        return of(runTicks(r.sim, 64 * 3, tapping(r.shooter.id, BUTTON.Fire)), "bullet").map((b) => Math.atan2(b.y1 - b.y0, b.x1 - b.x0));
      };
      const a = lines();
      expect(a.length).toBeGreaterThan(1);
      expect(lines()).toEqual(a);
    }
  });

  test("the auto-snipers' kick climbs round by round when rushed, and starts over after a rest", () => {
    for (const id of AUTO) {
      const r = range(id, 30);
      const rushed = of(runTicks(r.sim, 64 * 2, tapping(r.shooter.id, BUTTON.Fire)), "shot").map((e) => e.angle);
      expect(Math.abs(rushed[4]!)).toBeGreaterThan(Math.abs(rushed[0]!) + 0.012);
      runTicks(r.sim, 64);
      const fresh = of(fire(r, 1), "shot")[0]!.angle;
      expect(Math.abs(fresh)).toBeLessThanOrEqual(fireOfDef(id).recoilJitter + 1e-9);
    }
  });

  test("the bolt-actions do not kick the aim at all (the bolt's the pause)", () => {
    for (const id of BOLT) expect({ id, recoil: fireOfDef(id).recoil, jitter: fireOfDef(id).recoilJitter }).toEqual({ id, recoil: [0], jitter: 0 });
  });
});

describe("the bots' hints", () => {
  test("every sniper is a bot's weapon, reaching far, fired a round (or two or three) at a time", () => {
    for (const id of ID) {
      const b = ITEMS.get(id).bot!;
      expect(b.role).toBe("fight");
      expect(b.fireRange).toBeGreaterThanOrEqual(75);
      expect(b.range).toBeGreaterThanOrEqual(30);
      expect(b.fireRange).toBeLessThanOrEqual(fireOfDef(id).range);
    }
    expect(ITEMS.get("awp").bot!.burst).toEqual([1, 1]);
    expect(ITEMS.get("ssg08").bot!.burst).toEqual([1, 1]);
    for (const id of AUTO) expect(ITEMS.get(id).bot!.burst).toEqual([2, 3]);
  });

  test("a bot with the AWP scopes in and shoots a target 45 m down the range with it, not its sidearm", () => {
    const sim = new Sim(LONG_RANGE, { seed: 3, rules: { godMode: true, botViewHalfWidth: 60, botViewHalfHeight: 10, botsCrouch: false, infiniteAmmo: true } });
    const bot = addAt(sim, 2.5, 4.5, { team: 1, isBot: true, name: "bot", primary: "awp", aim: 0 });
    const foe = addAt(sim, 47.5, 4.5, { team: 0, name: "target", aim: Math.PI });
    const log = runTicks(sim, Math.round(4 / TICK_DT), () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
    expect(held(bot)!.def).toBe("awp");
    expect(of(log, "scope").some((e) => e.soldierId === bot.id && e.level > 0)).toBe(true);
    expect(of(log, "shot").filter((e) => e.soldierId === bot.id).every((e) => e.weapon === "awp")).toBe(true);
    expect(of(log, "shot").filter((e) => e.soldierId === bot.id).length).toBeGreaterThan(0);
    arm(sim, bot, "g3sg1");
    expect(held(bot)!.def).toBe("g3sg1");
    expect(cycleTicks(ITEMS.get("g3sg1"))).toBeLessThan(cycleTicks(ITEMS.get("awp")));
  });
});
