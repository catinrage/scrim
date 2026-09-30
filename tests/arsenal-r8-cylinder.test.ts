/**
 * The R8's cylinder (the Arsenal polish): it turns a chamber a shot — with the hammer as it comes back, or, fanned,
 * right after the shot (client/barrels.ts: the spin value, which its flutes turn by) — and in a reload it swings out
 * on its crane to the left of the frame, where the off hand empties and loads it, instead of vanishing (the model's
 * `crane` parts, the rig's cylinder keys).
 */
import { describe, expect, test } from "bun:test";
import { Barrels, CYLINDER_RATE } from "../src/client/barrels";
import { lookOf } from "../src/client/looks";
import { MODELS } from "../src/client/looks/models";
import { magReload } from "../src/client/rig/reloads";
import { modelBounds, partExtent } from "../src/render/model-atlas";
import type { SimEventMap } from "../src/sim/events";
import { addAt, arm, rangeSim } from "./sim-fixtures";

const STEP = (Math.PI * 2) / 8;
const R8 = MODELS.get("r8-revolver");

/** A shot of the R8 from soldier `id`. */
const shot = (id: number): SimEventMap["shot"] => ({ soldierId: id, weapon: "r8-revolver", x: 5, y: 4, z: 1.2, angle: 0, burst: 0, mag: 7 });

function r8InHand() {
  const sim = rangeSim({ rules: { infiniteAmmo: true } });
  const s = addAt(sim, 5.5, 4.5);
  arm(sim, s, "r8-revolver");
  const barrels = new Barrels();
  barrels.update([s], 1 / 60);
  return { s, barrels, angle: () => barrels.of(s.id)!.angle };
}

describe("the R8's cylinder turns a chamber a shot", () => {
  test("drawn, it sits on a chamber; each shot turns it an eighth of a turn (eight chambers)", () => {
    const { s, barrels, angle } = r8InHand();
    expect(angle()).toBe(0);
    for (let n = 1; n <= 3; n++) {
      barrels.onShot(shot(s.id), s);
      for (let i = 0; i < 30; i++) barrels.update([s], 1 / 60);
      expect(angle()).toBeCloseTo(n * STEP, 9);
    }
  });

  test("it turns with the hammer as the trigger draws it back (the charge), and is on the next chamber as it falls", () => {
    const { s, barrels, angle } = r8InHand();
    s.charge = 0.2;
    for (let i = 0; i < 10; i++) barrels.update([s], 1 / 60);
    expect(angle()).toBeCloseTo(0.5 * STEP, 9);
    s.charge = 0.4;
    for (let i = 0; i < 10; i++) barrels.update([s], 1 / 60);
    expect(angle()).toBeCloseTo(STEP, 9);
    // The hammer falls: the round goes, the charge is spent, the cylinder stays on that chamber.
    s.charge = 0;
    barrels.onShot(shot(s.id), s);
    barrels.update([s], 1 / 60);
    expect(angle()).toBeCloseTo(STEP, 9);
  });

  test("fanned, it catches up with each shot over a few frames, never backwards", () => {
    const { s, barrels, angle } = r8InHand();
    barrels.onShot(shot(s.id), s);
    barrels.update([s], 1 / 60);
    expect(angle()).toBeCloseTo(CYLINDER_RATE / 60, 9);
    expect(angle()).toBeLessThan(STEP);
    const seen: number[] = [];
    for (let i = 0; i < 8; i++) {
      barrels.update([s], 1 / 60);
      seen.push(angle());
    }
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]!);
    expect(seen.at(-1)).toBeCloseTo(STEP, 9);
    // A hammer let down early does not turn it back.
    s.charge = 0.3;
    for (let i = 0; i < 20; i++) barrels.update([s], 1 / 60);
    s.charge = 0;
    barrels.update([s], 1 / 60);
    expect(angle()).toBeGreaterThan(STEP * 1.5);
  });

  test("only a revolver's: a pistol's barrels do not turn with its shots", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "deagle");
    const barrels = new Barrels();
    barrels.onShot({ ...shot(s.id), weapon: "deagle" }, s);
    barrels.update([s], 1 / 60);
    expect(barrels.of(s.id)!.angle).toBe(0);
  });
});

describe("the R8's cylinder swings out in a reload", () => {
  test("its cylinder and flutes ride the crane, swung a quarter turn", () => {
    const crane = R8.parts.filter((p) => p.anim === "crane");
    expect(crane.map((p) => p.shape)).toEqual(["tube", "cluster"]);
    expect(R8.parts.some((p) => p.anim === "mag")).toBe(false);
  });

  test("swung out, the cylinder sits left of the frame, where the off hand works it (the magazine well), clear of the frame", () => {
    const cyl = R8.parts.find((p) => p.anim === "crane" && p.shape === "tube")!;
    const h = R8.crane!;
    const a = cyl.travel!;
    const dy = cyl.at.y - h.y;
    const dz = cyl.at.z - h.z;
    const out = { y: h.y + dy * Math.cos(a) - dz * Math.sin(a), z: h.z + dy * Math.sin(a) + dz * Math.cos(a) };
    const well = R8.anchors!.magWell;
    expect(Math.hypot(out.y - well.y, out.z - well.z)).toBeLessThan(0.01);
    // Its right side clears the frame's left face beside it (the widest part of the frame along the cylinder).
    const beside = R8.parts.filter((p) => p.shape === "box" && p.at.y === 0 && Math.abs(p.at.x - cyl.at.x) < p.len + cyl.len);
    const frame = Math.max(...beside.map((p) => p.w0));
    expect(beside.length).toBeGreaterThan(0);
    expect(out.y + cyl.w0).toBeLessThan(-frame);
    // The model's bounds hold it there (the loop culls by them).
    const b = modelBounds(R8);
    const [, ey, ez] = partExtent(cyl);
    expect(b.min[1]).toBeLessThanOrEqual(out.y - ey);
    expect(b.min[2]).toBeLessThanOrEqual(out.z - ez);
  });

  test("the rig swings it out as the thumb pushes it and flicks it shut at the end; loaded, it is shut", () => {
    const look = lookOf("r8-revolver")!;
    const crane = (u: number) => magReload(look, u)!.crane ?? 0;
    expect([crane(0), crane(0.02)]).toEqual([0, 0]);
    // Out while the empties fall, the speedloader comes and the rounds go in.
    for (const u of [0.15, 0.3, 0.5, 0.62, 0.7]) expect({ u, out: crane(u) }).toEqual({ u, out: 1 });
    expect(crane(0.08)).toBeGreaterThan(0);
    expect(crane(0.08)).toBeLessThan(1);
    expect([crane(0.85), crane(1)]).toEqual([0, 0]);
    // A pistol's magazine reload swings nothing.
    expect(magReload(lookOf("deagle")!, 0.3)!.crane).toBe(0);
  });
});
