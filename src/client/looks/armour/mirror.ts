/**
 * The left side's pieces of an armour: the right's, mirrored across their frame's xz plane (client/rig/armour-frames.ts
 * builds the left joints' frames by the same rules on the other side). A part's place has its y negated, and its turn
 * is reflected: its yaw and its roll go the other way, its pitch stays.
 */
import type { ModelDef, PartDef } from "../model-types";

/** Part `p` mirrored across its model's xz plane. */
export function mirrorPart(p: PartDef): PartDef {
  const out: PartDef = { ...p, at: { x: p.at.x, y: -p.at.y, z: p.at.z } };
  return p.turn ? { ...out, turn: { yaw: -p.turn.yaw, pitch: p.turn.pitch, roll: -p.turn.roll } } : out;
}

/** Model `m` mirrored (its left-hand twin), under id `id`. */
export const mirrorModel = (m: ModelDef, id: string): ModelDef => ({ ...m, id, parts: m.parts.map(mirrorPart) });
