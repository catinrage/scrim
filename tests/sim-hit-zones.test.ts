/**
 * Hit zones (the user: "hitting the centre of a character's model should do
 * more damage; hitting the side less — not that much, but impactful"): a
 * round's perpendicular offset from a body's centre (a share of its radius)
 * picks a band — centre ×1.25, body ×1, graze ×0.75 — on soldiers and
 * dummies; the hit says which, and the HUD's marker, the damage number and
 * the sound show a solid (centre) hit.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { BUTTON } from "../src/sim/command";
import { PROFILES } from "../src/sim/content";
import { BODY_ZONES } from "../src/sim/content/profiles";
import { applyDamage, falloffDamage } from "../src/sim/damage/damage";
import { hitZone, resist } from "../src/sim/damage/profiles";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { rayOffset } from "../src/sim/items/hitscan";
import { WEAPONS } from "../src/sim/weapons-data";
import { UiEvents, type Listener } from "../src/ui/ui-events";
import { blow } from "./damage-fixtures";
import { addAt, arm, cmd, DUMMY_RANGE, of, rangeSim, runTicks } from "./sim-fixtures";
import { dummies } from "./world-fixtures";

const soldier = PROFILES.get("soldier");

describe("the zones", () => {
  test("three equal bands of the body's width, centre out: centre, body, graze", () => {
    const at = (q: number) => hitZone(soldier, q)?.id;
    expect([0, 0.2, 1 / 3].map(at)).toEqual(["centre", "centre", "centre"]);
    expect([0.34, 0.5, 2 / 3].map(at)).toEqual(["body", "body", "body"]);
    expect([0.67, 0.9, 1, 1.2].map(at)).toEqual(["graze", "graze", "graze", "graze"]);
    expect(hitZone(soldier, undefined)).toBeNull();
    expect(hitZone(PROFILES.get("dummy"), 0.1)?.id).toBe("centre");
    expect(hitZone(PROFILES.get("tank"), 0.1)).toBeNull();
  });

  test("×1.25 through the centre, ×1 between, ×0.75 on a graze (whole points); the blow is marked with its zone", () => {
    expect(resist(soldier, blow({ damage: 34, offset: 0.1 }))).toMatchObject({ damage: 43, zone: "centre" });
    expect(resist(soldier, blow({ damage: 34, offset: 0.5 }))).toMatchObject({ damage: 34, zone: "body" });
    expect(resist(soldier, blow({ damage: 34, offset: 0.9 }))).toMatchObject({ damage: 26, zone: "graze" });
    // No line through the body (a blade, a blast): no zone, the blow as it was.
    const knife = blow({ damage: 45, type: "melee" });
    expect(resist(soldier, knife)).toBe(knife);
  });

  test("even over the body's width they leave a round's damage as it was, for every gun", () => {
    const mean = BODY_ZONES.reduce((m, z, i) => m + z.scale * (z.within - (BODY_ZONES[i - 1]?.within ?? 0)), 0);
    expect(mean).toBeCloseTo(1, 12);
    for (const gun of ["carbine", "scattergun", "longshot", "sidearm"] as const) {
      const damage = WEAPONS[gun].damage;
      let sum = 0;
      const n = 3000;
      for (let i = 0; i < n; i++) sum += resist(soldier, blow({ damage, offset: (i + 0.5) / n })).damage;
      expect({ gun, ratio: sum / n / damage }).toEqual({ gun, ratio: expect.closeTo(1, 1) });
      expect(Math.abs(sum / n / damage - 1)).toBeLessThan(0.02);
    }
  });

  test("a ray's offset: 0 through the centre, a share of the radius beside it, 1 at the edge and beyond", () => {
    const body = { x: 10, y: 5, r: 0.3 };
    expect(rayOffset(body, 0, 5, 0)).toBeCloseTo(0, 12);
    expect(rayOffset(body, 0, 5.15, 0)).toBeCloseTo(0.5, 12);
    expect(rayOffset(body, 0, 4.7, 0)).toBeCloseTo(1, 12);
    expect(rayOffset(body, 0, 5.6, 0)).toBe(1);
    // Along a diagonal, measured square to the ray.
    expect(rayOffset({ x: 3, y: 3, r: 0.3 }, 0, 0.15 * Math.SQRT2, Math.PI / 4)).toBeCloseTo(0.5, 9);
  });
});

describe("in the sim", () => {
  test("a round through a dummy's centre deals ×1.25 and says so; one at its edge ×0.75", () => {
    const shoot = (dy: number) => {
      const sim = rangeSim({ map: DUMMY_RANGE, rules: { infiniteAmmo: true } });
      const d = dummies(sim)[0]!;
      const me = addAt(sim, 2.5, d.y + dy, { name: "shooter" });
      arm(sim, me, "carbine");
      return of(runTicks(sim, 1, () => new Map([[me.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })]])), "hit")[0]!;
    };
    const centre = shoot(0);
    expect(centre.zone).toBe("centre");
    expect(centre.damage).toBe(Math.round(falloffDamage(WEAPONS.carbine, centre.distance!) * 1.25));
    const edge = shoot(0.27);
    expect(edge.zone).toBe("graze");
    expect(edge.damage).toBe(Math.round(falloffDamage(WEAPONS.carbine, edge.distance!) * 0.75));
  });

  test("a soldier too, before its kevlar takes its half; blades and blasts have no zone", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5, { team: 1 });
    s.armour = 100;
    applyDamage(sim, s.id, blow({ damage: 34, offset: 0 }));
    // 43 through the centre, the kevlar takes 21 of it.
    expect(sim.log.find((e) => e.type === "hit")).toMatchObject({ damage: 22, armourDamage: 21, zone: "centre" });
    applyDamage(sim, s.id, blow({ damage: 45, type: "melee" }));
    expect("zone" in sim.log.filter((e) => e.type === "hit")[1]!).toBe(false);
  });
});

describe("a solid hit shows and sounds", () => {
  const hit = (zone: string | undefined, hpLeft = 50): SimEventMap["hit"] => ({
    targetId: 2,
    targetKind: "soldier",
    attackerId: 1,
    source: "knife",
    damage: 43,
    armourDamage: 0,
    hpLeft,
    x: 5,
    y: 5,
    z: 1.2,
    angle: 0,
    headshot: false,
    ...(zone ? { zone } : {}),
  });

  test("the HUD: a solid marker and a solid number, merged hits solid if any was", () => {
    const sim = rangeSim();
    const me = addAt(sim, 5.5, 4.5, { name: "Player" });
    const viper = addAt(sim, 9.5, 4.5, { team: 1, name: "Viper" });
    const ear: Listener = { localId: me.id, soundPings: false, ear: () => ({ x: 5.5, y: 4.5 }), canSee: () => true, canSeeSoldier: () => true };
    const ui = new UiEvents(sim, ear);
    sim.events.emit("hit", { ...hit("body"), attackerId: me.id, targetId: viper.id });
    ui.update(0, 0.1);
    expect(ui.solid).toBe(false);
    expect(ui.takeMarker()).toBe(1);
    sim.events.emit("hit", { ...hit("centre"), attackerId: me.id, targetId: viper.id });
    ui.update(0, 0.1);
    expect(ui.solid).toBe(true);
    expect(ui.takeMarker()).toBe(1);
    expect(ui.solid).toBe(false);
    expect(ui.numbers.map((n) => n.solid)).toEqual([true]);
  });

  test("the sound: a solid slap and a solid tick for a centre hit, a kill still a kill", () => {
    const world: CueWorld = { localId: 1, floorSurface: () => "sand", soldierAt: (id) => ({ x: id, y: 5 }), dummyAt: () => null, random: () => 0 };
    const cues = (e: SimEventMap["hit"]): Cue[] => {
      const out: Cue[] = [];
      cuesFor({ type: "hit", ...e } as SimEvent, world, out);
      return out;
    };
    expect(cues(hit("centre")).map((c) => [c.name, c.variant])).toEqual([
      ["bodyHit", "solid"],
      ["hitMarker", "solid"],
    ]);
    expect(cues(hit("body")).map((c) => c.variant)).toEqual(["", "hit"]);
    expect(cues(hit("centre", 0)).find((c) => c.name === "hitMarker")!.variant).toBe("kill");
  });
});
