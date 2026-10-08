/**
 * The high-power torch (the owner: "a more powerful flash item"; sim/content/items-equipment.ts POWER_TORCH, its look
 * client/looks/equipment/flashlight.ts): a third lamp for the shoulder strap — three times the flashlight's strength
 * (the duty flashlight's is twice), a narrower beam that throws further with the same soft cone, a bigger head. Data
 * and a look: the dark rule and the drawn light read its LampDef as they read the other two.
 */
import { describe, expect, test } from "bun:test";
import { coneShare } from "../src/core/light-cone";
import { anchorsOf, iconOf, lookOf } from "../src/client/looks";
import { MODELS } from "../src/client/looks/models";
import { LAMP_LIGHT, lampLight0, lampLightOf } from "../src/client/rig/lamp-light";
import { restPose } from "../src/client/rig/body";
import { lampLens } from "../src/client/worn";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { DUTY_LAMP, FLASHLIGHT_LAMP, POWER_TORCH, POWER_TORCH_LAMP } from "../src/sim/content/items-equipment";
import { litNow } from "../src/sim/dark-sight";
import { wornIn } from "../src/sim/items/toggle";
import { lampBeam, lampBeam0, shiningLamp } from "../src/sim/lamp";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { KnownSoldier } from "../src/sim/known";
import { familyOf } from "../src/ui/give-picker";
import { addAt, cmd, runTicks } from "./sim-fixtures";

const SHOULDER = 3;
const DEG = Math.PI / 180;

/** An open yard, a dark night: nothing but a lamp lights anyone. */
const YARD = parseMap({
  id: "test-torch-yard",
  name: "Torch yard",
  map: Array.from({ length: 20 }, (_, y) => Array.from({ length: 40 }, (_, x) => (x === 0 || y === 0 || x === 39 || y === 19 ? "H" : x === 2 && y === 2 ? "A" : x === 37 && y === 17 ? "B" : ".")).join("")),
});

/** A holder at (4.5, 10.5) facing east with `item` on its shoulder, its light on, and a foe to light. */
function night(item: string) {
  const sim = new Sim(YARD, { seed: 3, rules: { godMode: true, botsAi: false, gloom: 1 } });
  const holder = addAt(sim, 4.5, 10.5, { aim: 0 });
  if (item !== "flashlight") sim.give(holder.id, item);
  runTicks(sim, 1, () => new Map([[holder.id, cmd({ aimAngle: 0, buttons: BUTTON.Flashlight })]]));
  const foe = addAt(sim, 20, 10.5, { team: 1 });
  /** Is the foe lit standing `d` m out, `deg` off the holder's facing? */
  const litAt = (d: number, deg: number): boolean => {
    foe.x = holder.x + d * Math.cos(deg * DEG);
    foe.y = holder.y + d * Math.sin(deg * DEG);
    return litNow(sim, foe);
  };
  return { sim, holder, litAt };
}

describe("the high-power torch", () => {
  test("a third shoulder lamp: worn, F its switch, offered with the equipment, never held", () => {
    expect(ITEMS.get("power-torch")).toBe(POWER_TORCH);
    expect([POWER_TORCH.name, POWER_TORCH.category, POWER_TORCH.worn?.slot, POWER_TORCH.worn?.fixed, POWER_TORCH.worn?.lamp]).toEqual(["High-power torch", "equipment", "shoulder", true, POWER_TORCH_LAMP]);
    expect(familyOf(POWER_TORCH)).toBe("Equipment");
    const { holder } = night("power-torch");
    // It takes the flashlight's place on the strap (one lamp a shoulder), and F lit it.
    expect(wornIn(holder, SHOULDER)?.def).toBe("power-torch");
    expect(holder.items.some((it) => it.def === "flashlight")).toBe(false);
    expect([holder.flashlight, shiningLamp(holder)]).toEqual([true, POWER_TORCH_LAMP]);
  });

  test("its numbers beside the other two: three times the flashlight's strength, a narrower cone, a longer throw", () => {
    expect([FLASHLIGHT_LAMP.power ?? 1, DUTY_LAMP.power, POWER_TORCH_LAMP.power]).toEqual([1, 2, 3]);
    expect(POWER_TORCH_LAMP.inner).toBeLessThan(DUTY_LAMP.inner);
    expect(POWER_TORCH_LAMP.outer).toBeLessThan(DUTY_LAMP.outer);
    expect(POWER_TORCH_LAMP.range).toBeGreaterThan(FLASHLIGHT_LAMP.range * 1.5);
    expect(POWER_TORCH_LAMP.falloff!).toBeLessThan(DUTY_LAMP.falloff!);
    // The same soft cone: full in its core, fading smoothly to a little spill at its edge.
    const share = (deg: number) => coneShare(Math.cos(deg * DEG), Math.cos(POWER_TORCH_LAMP.inner), Math.cos(POWER_TORCH_LAMP.outer));
    expect(share(3)).toBe(1);
    expect(share(14)).toBeGreaterThan(0.4);
    expect(share(14)).toBeLessThan(0.75);
    expect(share(24)).toBeCloseTo(0.045, 3);
  });

  test("the dark rule: it shows a body twenty metres out that a flashlight leaves dark — and none as far off its axis", () => {
    const torch = night("power-torch");
    const flashlight = night("flashlight");
    const duty = night("duty-flashlight");
    expect([torch.litAt(20, 0), duty.litAt(20, 0), flashlight.litAt(20, 0)]).toEqual([true, false, false]);
    expect(torch.litAt(23, 3)).toBe(true);
    expect(torch.litAt(26, 0)).toBe(false);
    // Narrower: 19.5° to the left of its facing at 12 m (on the lamp's side; its axis pitched 10° down) the flashlight
    // (out to some 24°) and the duty light (22°) show him, the torch (18°) does not; 15° off, it does.
    expect([torch.litAt(12, -19.5), duty.litAt(12, -19.5), flashlight.litAt(12, -19.5)]).toEqual([false, true, true]);
    expect(torch.litAt(12, -15)).toBe(true);
  });

  test("drawn as the rule has it: three times the flashlight's colour, its cone, its reach, its throw", () => {
    const { holder } = night("power-torch");
    const light = lampLight0();
    expect(lampLightOf(holder, null, light)).toBe(true);
    const beam = lampBeam(holder, POWER_TORCH_LAMP, lampBeam0());
    for (const [i, c] of light.color.entries()) expect(c / LAMP_LIGHT.color[i]!).toBeCloseTo(3, 12);
    expect([light.cone.inner, light.cone.outer, light.radius, light.falloff]).toEqual([beam.ci, beam.co, 24, 0.03]);
  });

  test("its look: a bigger head on the strap, its lens where its light leaves, an icon of its own", () => {
    const look = lookOf("power-torch")!;
    expect(look.worn).toMatchObject({ on: "shoulderL", light: true });
    expect(iconOf("power-torch")).toBe("power-torch");
    const radius = (model: string) => Math.max(...MODELS.get(model).parts.map((p) => (p.shape === "tube" ? Math.max(p.w0, p.w1) : 0)));
    expect(radius("power-torch")).toBeGreaterThan(radius("duty-flashlight") * 1.3);
    expect(radius("duty-flashlight")).toBeGreaterThan(radius("flashlight"));
    expect(anchorsOf("power-torch")!.muzzle).toBeGreaterThan(anchorsOf("flashlight")!.muzzle);
    // The lens the light leaves is drawn within a few centimetres of where the sim has the lamp.
    const pose = restPose(0, 0, 0);
    const wearer = { items: [{ uid: 1, def: "power-torch", on: true, mode: 0, heat: 0, spin: 0 }], flashlight: true, alive: true, x: 0, y: 0, aim: 0, crouch: 0, lift: 0 } as unknown as KnownSoldier;
    const lens = { x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 0 };
    expect(lampLens(wearer, pose, lens)).toBe(true);
    const sim = lampBeam(wearer, POWER_TORCH_LAMP, lampBeam0());
    expect(Math.hypot(lens.x - sim.x, lens.y - sim.y)).toBeLessThan(0.08);
  });
});
