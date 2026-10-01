/**
 * The effects' timed lights (client/systems/effects-core.ts `TimedLights`: ten at once). A blast's burning bits burn
 * for seconds: a mortar shell's nine, with its fire's glow, held every slot for some four seconds, and no muzzle
 * flash cast any light meanwhile. Now a flash always gets its slot — the weakest light gives way: the lowest
 * priority, then the dimmest — and the burning bits rank under a muzzle flash, in the slots and in the frame's light
 * budget; a blast with nothing else going on keeps every light it had.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder, LightList } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { GRAPHICS_QUALITIES, QUALITY } from "../src/client/quality";
import { MAX_FX_LIGHTS, PRIORITY, TimedLights } from "../src/client/systems/effects-core";
import type { LightView } from "../src/render/frame";
import { harness } from "./effects-fixtures";
import { YARD_DEF } from "./vehicle-fixtures";

/** Where the local player stands (the vehicle yard's open middle) and where the shell lands, 8 m east. */
const ME = { x: 40.5, y: 20.5 } as const;
const BLAST = { x: 48.5, y: 20.5 } as const;
/** A burning bit's light reaches this far (effects-blasts.ts BURNING.radius): how the test tells them. */
const EMBER_REACH = 3.2;

/** A mortar shell lands; a second later — its nine bits burning round it — the local player fires a shot. */
function mortarThenShot(lightBudget: number): { before: LightView[]; after: LightView[] } {
  const h = harness({ map: YARD_DEF });
  const me = h.ctx.sim.soldier(h.ctx.localId)!;
  Object.assign(me, ME);
  h.ctx.camera.snap(44.5, 20.5);
  const builder = new FrameBuilder(createPost());
  builder.lightBudget = lightBudget;
  const lights = () => [...builder.build(h.ctx, h.frame(0), [h.fx]).lights];
  h.emit("explode", { grenadeId: 1, ownerId: me.id, x: BLAST.x, y: BLAST.y, z: 0, radius: 9, def: "mortar-he" });
  for (let i = 0; i < 60; i++) h.tick(1 / 60);
  const before = lights();
  h.emit("shot", { soldierId: me.id, weapon: "carbine", x: me.x + 0.5, y: me.y, z: 1.2, angle: 0, burst: 0, mag: 20 });
  return { before, after: lights() };
}

const embers = (lights: readonly LightView[]): LightView[] => lights.filter((l) => l.radius === EMBER_REACH);
const atMuzzle = (lights: readonly LightView[]): LightView[] => lights.filter((l) => Math.hypot(l.x - ME.x, l.y - ME.y) < 1.5 && l.shadowRow >= 0);

describe("a blast's lights and a muzzle flash", () => {
  test("a mortar shell alone keeps all its lights: its fire's glow and its nine burning bits", () => {
    const { before } = mortarThenShot(QUALITY.high.lights);
    expect(embers(before)).toHaveLength(9);
    expect(before).toHaveLength(MAX_FX_LIGHTS);
    expect(atMuzzle(before)).toHaveLength(0);
  });

  test("a shot a second after it still casts its muzzle flash's light, at every quality's light budget", () => {
    for (const q of GRAPHICS_QUALITIES) {
      const { after } = mortarThenShot(QUALITY[q].lights);
      expect({ q, muzzle: atMuzzle(after).length }).toEqual({ q, muzzle: 1 });
      expect(after.length).toBeLessThanOrEqual(Math.min(QUALITY[q].lights, MAX_FX_LIGHTS));
    }
    // With room in the frame's budget, one burning bit gave its slot up — the dimmest — and the others burn on.
    expect(embers(mortarThenShot(QUALITY.high.lights).after)).toHaveLength(8);
  });
});

describe("the timed lights' slots", () => {
  const ember = (x: number, life = 3) => ({ x, y: 0, z: 0.3, color: [1.5, 0.58, 0.15] as const, radius: EMBER_REACH, shadows: true, priority: PRIORITY.embers, life, hold: 0.45 });
  const muzzle = (x: number) => ({ x, y: 0, z: 1.1, color: [2.7, 1.65, 0.72] as const, radius: 6, shadows: true, priority: PRIORITY.muzzle, life: 0.06, hold: 0.35 });
  const drawn = (lights: TimedLights): number[] => {
    const out = new LightList();
    lights.draw(out);
    return out.requests.map((l) => l.x);
  };

  test("full of burning bits, a flash takes the dimmest one's slot; a new bit only that of one dimmer than itself", () => {
    const lights = new TimedLights();
    // Ten bits, the one at x = 3 nearly burnt out.
    for (let i = 0; i < MAX_FX_LIGHTS; i++) lights.add(ember(i, i === 3 ? 1.2 : 3));
    lights.update(1);
    expect(lights.count).toBe(MAX_FX_LIGHTS);
    lights.add(muzzle(100));
    expect(lights.count).toBe(MAX_FX_LIGHTS);
    expect(drawn(lights)).toContain(100);
    expect(drawn(lights)).not.toContain(3);
    // A fresh bit landing: every bit left is as bright as it is (none has begun to fade), so it gets no slot…
    lights.add(ember(200));
    expect(drawn(lights)).not.toContain(200);
    // …but once the others have burnt down a while (the flash is over: its slot is free again), one does: the first
    // the free slot, the next the slot of a bit dimmer than itself.
    lights.update(1);
    lights.add(ember(300));
    expect(lights.count).toBe(MAX_FX_LIGHTS);
    const older = drawn(lights).filter((x) => x < 100);
    lights.add(ember(400));
    expect(lights.count).toBe(MAX_FX_LIGHTS);
    expect(drawn(lights)).toContain(300);
    expect(drawn(lights)).toContain(400);
    expect(drawn(lights).filter((x) => x < 100)).toHaveLength(older.length - 1);
  });

  test("a burning bit never takes a flash's slot, and a flash always finds one", () => {
    const lights = new TimedLights();
    for (let i = 0; i < MAX_FX_LIGHTS; i++) lights.add(muzzle(i));
    lights.add(ember(50));
    expect(drawn(lights)).not.toContain(50);
    lights.add({ ...muzzle(60), priority: PRIORITY.explosion, color: [5.5, 1.9, 0.45], life: 0.4 });
    lights.add(muzzle(70));
    expect(drawn(lights)).toContain(60);
    expect(drawn(lights)).toContain(70);
    expect(lights.count).toBe(MAX_FX_LIGHTS);
  });
});
