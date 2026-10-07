/**
 * The launchers' looks (Phase 5): the RPG's warhead is part of its model only
 * while a rocket is loaded — the model's warhead parts are its magazine (anim
 * mag), and the look `showsLoad`: in the hands (the rig's weapon pose) and on
 * the floor (a dropped launcher) its mouth is empty with nothing in it, until
 * a reload seats the next; a launcher that does not show its load (the M32)
 * keeps its parts. What they fire has a look of its own, a model that resolves.
 */
import { describe, expect, test } from "bun:test";
import { lookOf, projectileLookOf } from "../src/client/looks";
import { MAG_OUT_ANIM2, NO_ANIM2 } from "../src/client/looks/model-draw";
import { MODELS } from "../src/client/looks/models";
import { lyingAnim2 } from "../src/client/renderers/pickup";
import { MAG_STATE, type RigInput } from "../src/client/rig/body";
import { SoldierRig } from "../src/client/rig/rig";
import { LAUNCHER_PROJECTILES } from "../src/sim/content/arsenal/launchers";
import { PROJECTILES } from "../src/sim/content";

const input = (inHand: string, empty: boolean, time: number): RigInput => ({ x: 10, y: 10, aim: 0, aimX: 20, aimY: 10, inHand, grenadeHold: 0, time, dt: 1 / 60, empty });

/** The weapon's magazine state after a second of frames holding `item`, loaded or not. */
function heldMag(item: string, empty: boolean): number {
  const rig = new SoldierRig(1, 10, 10, 0);
  let mag = -1;
  for (let i = 0; i < 60; i++) mag = rig.update(input(item, empty, i / 60)).weapon.mag;
  return mag;
}

describe("a launcher's load", () => {
  test("the RPG's warhead is its magazine: its parts forward of the mouth hide with it", () => {
    expect(lookOf("rpg7")?.showsLoad).toBe(true);
    const rpg = MODELS.get("rpg7");
    const mouth = rpg.anchors!.muzzle;
    const warhead = rpg.parts.filter((p) => p.at.x > mouth);
    expect(warhead.length).toBeGreaterThanOrEqual(3);
    for (const p of warhead) expect(p.anim).toBe("mag");
  });

  test("in the hands: fired (nothing loaded, no reload) its mouth is empty; loaded, the warhead shows", () => {
    expect(heldMag("rpg7", true)).toBe(MAG_STATE.Out);
    expect(heldMag("rpg7", false)).toBe(MAG_STATE.In);
    // A launcher that does not show its load keeps its parts, loaded or not; so does a gun.
    expect(heldMag("m32", true)).toBe(MAG_STATE.In);
    expect(heldMag("carbine", true)).toBe(MAG_STATE.In);
  });

  test("on the floor: a dropped RPG lies with its mouth empty when fired, with its warhead when loaded", () => {
    expect(lyingAnim2({ def: "rpg7", mag: 0 })).toBe(MAG_OUT_ANIM2);
    expect(lyingAnim2({ def: "rpg7", mag: 1 })).toBe(NO_ANIM2);
    expect(lyingAnim2({ def: "m32", mag: 0 })).toBe(NO_ANIM2);
    expect(MAG_OUT_ANIM2[0]).toBe(MAG_STATE.Out);
  });
});

describe("what they fire", () => {
  test("every launcher projectile has a look whose models resolve", () => {
    for (const d of LAUNCHER_PROJECTILES) {
      const look = projectileLookOf(d.id);
      expect({ id: d.id, look: look !== undefined }).toEqual({ id: d.id, look: true });
      expect(MODELS.has(look!.model)).toBe(true);
      if (look!.folded) expect(MODELS.has(look!.folded.model)).toBe(true);
      expect(look!.scale).toBeGreaterThan(0);
    }
    // The rocket's motor: a flame, a light, a wisp at the nozzle — its lingering trail is smoke in the sim (its
    // definition's `trail`, drawn as a smoke grenade's cloud), so the look's own smoke is gone in under a second.
    expect(PROJECTILES.get("rpg-rocket").trail?.life).toBeGreaterThan(4);
    expect(projectileLookOf("rpg-rocket")?.motor?.smoke.life).toBeLessThan(1);
  });
});
