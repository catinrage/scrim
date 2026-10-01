/**
 * The effects' timed lights (client/systems/effects-core.ts `TimedLights`: ten at once). A blast's burning bits burn
 * for seconds: a mortar shell's nine, with its fire's glow, held every slot for some four seconds, and no muzzle
 * flash cast any light meanwhile.
 *
 * Now the lights that linger (a fire's glow, the burning bits) hold eight slots at most — decided as each is spawned:
 * the surplus bits never get a light — so two slots are always a flash's, and no light is put out before its time: a
 * flash that finds every slot taken takes another flash's, never a lingering light's. The burning bits rank under a
 * muzzle flash in the frame's light budget too.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder, LightList } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { GRAPHICS_QUALITIES, QUALITY } from "../src/client/quality";
import { MAX_FX_LIGHTS, MAX_LINGERING, PRIORITY, TimedLights } from "../src/client/systems/effects-core";
import type { LightView } from "../src/render/frame";
import { harness } from "./effects-fixtures";
import { YARD_DEF } from "./vehicle-fixtures";

/** Where the local player stands (the vehicle yard's open middle) and where the shell lands, 8 m east. */
const ME = { x: 40.5, y: 20.5 } as const;
const BLAST = { x: 48.5, y: 20.5 } as const;
/** A burning bit's light reaches this far (effects-blasts.ts BURNING.radius): how the test tells them. */
const EMBER_REACH = 3.2;
/** A mortar shell lights its fire's glow and this many of its nine burning bits: one lingering slot stays the next blast's glow's. */
const BITS_LIT = MAX_LINGERING - 2;

/** A mortar shell lands by the local player; a second later its bits burn round it. */
function mortar(lightBudget: number) {
  const h = harness({ map: YARD_DEF });
  const me = h.ctx.sim.soldier(h.ctx.localId)!;
  Object.assign(me, ME);
  h.ctx.camera.snap(44.5, 20.5);
  const builder = new FrameBuilder(createPost());
  builder.lightBudget = lightBudget;
  const lights = (): LightView[] => [...builder.build(h.ctx, h.frame(0), [h.fx]).lights];
  const shoot = () => h.emit("shot", { soldierId: me.id, weapon: "carbine", x: me.x + 0.5, y: me.y, z: 1.2, angle: 0, burst: 0, mag: 20 });
  const wait = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) h.tick(1 / 60);
  };
  h.emit("explode", { grenadeId: 1, ownerId: me.id, x: BLAST.x, y: BLAST.y, z: 0, radius: 9, def: "mortar-he" });
  wait(1);
  return { lights, shoot, wait };
}

const embers = (lights: readonly LightView[]): LightView[] => lights.filter((l) => l.radius === EMBER_REACH);
const atMuzzle = (lights: readonly LightView[]): LightView[] => lights.filter((l) => Math.hypot(l.x - ME.x, l.y - ME.y) < 1.5 && l.shadowRow >= 0);
/** The blast's lingering lights (its fire's glow over where it went off, its burning bits), as places: which are lit. */
const lingering = (lights: readonly LightView[]): string[] =>
  lights
    .filter((l) => l.radius === EMBER_REACH || (l.x === BLAST.x && l.y === BLAST.y))
    .map((l) => `${l.x.toFixed(3)},${l.y.toFixed(3)}`)
    .sort();

describe("a blast's lights and a muzzle flash", () => {
  test("a mortar shell alone: its fire's glow and the bits its share allows are lit, the other slots left to flashes", () => {
    const lit = mortar(QUALITY.high.lights).lights();
    expect(embers(lit)).toHaveLength(BITS_LIT);
    expect(lingering(lit)).toHaveLength(BITS_LIT + 1);
    expect(lit).toHaveLength(BITS_LIT + 1);
    expect(atMuzzle(lit)).toHaveLength(0);
  });

  test("a shot a second after it casts its muzzle flash's light, at every quality's light budget", () => {
    for (const q of GRAPHICS_QUALITIES) {
      const { lights, shoot } = mortar(QUALITY[q].lights);
      shoot();
      const after = lights();
      expect({ q, muzzle: atMuzzle(after).length }).toEqual({ q, muzzle: 1 });
      expect(after.length).toBeLessThanOrEqual(Math.min(QUALITY[q].lights, MAX_FX_LIGHTS));
    }
  });

  test("ten shots after it, at once and then one a frame: no lingering light goes out before its time", () => {
    const { lights, shoot, wait } = mortar(QUALITY.high.lights);
    const before = lingering(lights());
    expect(before).toHaveLength(BITS_LIT + 1);
    // Ten at once: the flashes take the free slots (the weakest of them giving way), the blast keeps its lights.
    for (let i = 0; i < 10; i++) shoot();
    const burst = lights();
    expect(lingering(burst)).toEqual(before);
    expect(burst).toHaveLength(MAX_FX_LIGHTS);
    expect(atMuzzle(burst)).toHaveLength(MAX_FX_LIGHTS - before.length);
    // Ten more, one a frame (automatic fire): the same, frame after frame.
    for (let i = 0; i < 10; i++) {
      shoot();
      const now = lights();
      expect(lingering(now)).toEqual(before);
      expect(atMuzzle(now).length).toBeGreaterThanOrEqual(1);
      wait(1 / 60);
    }
    // The flashes over, every one of them still burns; and the bits burn on to their own end (2.6 s at least after
    // they landed, about half a second after the blast), the fire's glow gone before them.
    wait(0.2);
    expect(lingering(lights())).toEqual(before);
    wait(1.4);
    expect(embers(lights())).toHaveLength(BITS_LIT);
  });
});

describe("the timed lights' slots", () => {
  const ember = (x: number, life = 3) => ({ x, y: 0, z: 0.3, color: [1.5, 0.58, 0.15] as const, radius: EMBER_REACH, shadows: true, priority: PRIORITY.embers, life, hold: 0.45 });
  const glow = (x: number, life = 2.4) => ({ x, y: 0, z: 1.3, color: [4.5, 1.4, 0.3] as const, radius: 11, shadows: true, priority: PRIORITY.explosion - 1, life, hold: 0.2 });
  const muzzle = (x: number) => ({ x, y: 0, z: 1.1, color: [2.7, 1.65, 0.72] as const, radius: 6, shadows: true, priority: PRIORITY.muzzle, life: 0.06, hold: 0.35 });
  const blast = (x: number) => ({ x, y: 0, z: 2.2, color: [10, 3.6, 0.85] as const, radius: 26, shadows: true, priority: PRIORITY.explosion, life: 0.52, hold: 0.06 });
  const drawn = (lights: TimedLights): number[] => {
    const out = new LightList();
    lights.draw(out);
    return out.requests.map((l) => l.x);
  };

  test("lingering lights hold eight slots at most, the burning bits one fewer: decided as each is spawned", () => {
    const lights = new TimedLights();
    lights.add(glow(0));
    for (let i = 1; i <= 9; i++) lights.add(ember(i));
    // A fire's glow and six of its nine bits: the three that landed last never get a light.
    expect(drawn(lights)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // Another blast right after: its flash and its glow are lit (the slot the bits left), its bits are not.
    lights.add(blast(20));
    lights.add(glow(21));
    lights.add(ember(22));
    expect(drawn(lights)).toEqual([0, 1, 2, 3, 4, 5, 6, 20, 21]);
    // A third fire's glow finds the lingering lights' share taken: it gets none (and no light is put out for it).
    lights.add(glow(30));
    expect(drawn(lights)).toEqual([0, 1, 2, 3, 4, 5, 6, 20, 21]);
    expect(drawn(lights).filter((x) => x !== 20)).toHaveLength(MAX_LINGERING);
  });

  test("with every slot taken a flash takes the weakest flash's, never a lingering light's; a bit never takes a flash's", () => {
    const lights = new TimedLights();
    lights.add(glow(0));
    for (let i = 1; i <= 6; i++) lights.add(ember(i));
    lights.add(glow(7));
    const kept = [0, 1, 2, 3, 4, 5, 6, 7];
    // Ten muzzle flashes at once: two slots between them, the latest two lit.
    for (let i = 0; i < 10; i++) lights.add(muzzle(100 + i));
    expect(lights.count).toBe(MAX_FX_LIGHTS);
    expect(drawn(lights).filter((x) => x < 100)).toEqual(kept);
    expect(drawn(lights).filter((x) => x >= 100).sort()).toEqual([108, 109]);
    // An explosion's flash takes a muzzle flash's slot; the next muzzle flash the other muzzle flash's, not the explosion's.
    lights.add(blast(200));
    lights.add(muzzle(300));
    expect(drawn(lights).filter((x) => x >= 100).sort()).toEqual([200, 300]);
    expect(drawn(lights).filter((x) => x < 100)).toEqual(kept);
    // Flashes in every slot: a burning bit landing now gets no light, and puts no flash out.
    const flashes = new TimedLights();
    for (let i = 0; i < MAX_FX_LIGHTS; i++) flashes.add(muzzle(i));
    flashes.add(ember(50));
    expect(drawn(flashes)).not.toContain(50);
    expect(flashes.count).toBe(MAX_FX_LIGHTS);
  });

  test("a lingering light lives its whole life, however many flashes come and go", () => {
    const lights = new TimedLights();
    const lives = new Map<number, number>([[0, 2.4]]);
    lights.add(glow(0, 2.4));
    for (let i = 1; i <= 6; i++) {
      lives.set(i, 2.6 + 0.25 * i);
      lights.add(ember(i, 2.6 + 0.25 * i));
    }
    const dt = 1 / 60;
    for (let frame = 1; frame * dt < 4.5; frame++) {
      // Three guns firing every frame, and a blast's flash now and then.
      for (let k = 0; k < 3; k++) lights.add(muzzle(1000 + frame * 10 + k));
      if (frame % 45 === 0) lights.add(blast(5000 + frame));
      lights.update(dt);
      const t = frame * dt;
      const lit = drawn(lights);
      for (const [x, life] of lives) {
        if (t < life - dt) expect({ x, t, lit: lit.includes(x) }).toEqual({ x, t, lit: true });
        if (t > life + dt) expect({ x, t, lit: lit.includes(x) }).toEqual({ x, t, lit: false });
      }
      expect(lights.count).toBeLessThanOrEqual(MAX_FX_LIGHTS);
    }
  });
});
