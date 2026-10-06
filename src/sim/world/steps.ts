/**
 * A box whose top steps along its length (`BodyShape.steps`: a pickup's low bonnet and bed, its cab full height —
 * sim/vehicles/types.ts `HullDef.sections`), as the lines that meet a body ask it. The one 2.5D line rule holds for
 * each stretch as for a tile: a line meets it only where it passes below its top.
 *
 * - a round (sim/hitscan.ts `traceRay`, sim/shot-line.ts): a level round at a standing chest crosses the low bonnet
 *   and strikes the cab; a crouched soldier's chest behind the bonnet is aimed at, and the round coming down to it
 *   meets the bonnet — as a low wall; the bonnet alone is no chest to aim at (`aimedStep`);
 * - what flies (sim/world/bodies.ts `segmentEnters`: a rocket, a grenade striking a body), a grenade bouncing off it
 *   (sim/projectiles/hull-posts.ts) and a blast on it (sim/projectiles/blast.ts): each stretch to its own top.
 *
 * Bodies, walking and driving into it are the whole box (sim/world/blockers.ts): a car is solid to walk into.
 */
import * as smath from "../../core/smath";
import type { Target } from "../hitscan";
import type { BodyShape, BodyStep } from "./entity";

/** A stretch of a hull along its length: how long, how tall (m). */
interface Section {
  readonly length: number;
  readonly height: number;
}

/**
 * The steps of a box `length` long and `height` tall whose `sections` run nose to tail (what they leave at its tail:
 * `height`), each `scale` × its height (a wreck's sagged roof): back to front, as `BodyShape.steps`. None: no sections.
 */
export function stepsOf(length: number, height: number, sections: readonly Section[] | undefined, scale = 1): readonly BodyStep[] | undefined {
  if (!sections || sections.length === 0) return undefined;
  const half = length / 2;
  const out: BodyStep[] = [];
  let front = half;
  for (const s of sections) {
    const back = Math.max(-half, front - s.length);
    if (back < front) out.push({ u0: back, u1: front, z1: Math.min(height, s.height) * scale });
    front = back;
  }
  if (front > -half) out.push({ u0: -half, u1: front, z1: height * scale });
  return out.reverse();
}

/** How tall box `shape` is `u` m along its heading from its middle: the step there (its own `z1` where it has none). */
export function topAlong(shape: Pick<BodyShape, "z1" | "steps">, u: number): number {
  const steps = shape.steps;
  if (!steps) return shape.z1;
  for (const s of steps) if (u <= s.u1) return s.z1;
  return steps[steps.length - 1]!.z1;
}

/** A step as a box target of its own (reused: one at a time). */
const one = { kind: "", id: -1, x: 0, y: 0, r: 0, box: { angle: 0, hw: 0 }, top: 0 };

/** Step `s` of box target `b` as a box of its own (reused: read it before asking for the next): its middle, half its length, its top. */
export function stepTarget(b: Target, s: BodyStep): Target {
  const mid = (s.u0 + s.u1) / 2;
  const angle = b.box!.angle;
  one.kind = b.kind;
  one.id = b.id;
  one.x = b.x + smath.cos(angle) * mid;
  one.y = b.y + smath.sin(angle) * mid;
  one.r = (s.u1 - s.u0) / 2;
  one.box.angle = angle;
  one.box.hw = b.box!.hw;
  one.top = s.z1;
  return one;
}
