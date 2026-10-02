/**
 * The models of the atlas-pages scenario (looks-pages.ts): `show-pages`, a field of 150 parts — more than a row of
 * the atlas holds: every primitive, flat and solid, turned, patterned, animated, a rotary cluster at each page's
 * last and first part — and the same parts as three models of one page each (`show-pages-1` to `-3`), which draw by
 * the path every shipped model takes.
 *
 * Every one of the four has the same two corner parts — too small to draw, but they make its bounds the field's —
 * so every draw covers the same quad and meets each pixel with the same ray: a slice's own, smaller quad would give
 * its pixels rays a last bit different, and anti-aliased edges a level or two off.
 */
import { ball, box, cluster, disc, P, ring, tube } from "../../src/client/looks/model-parts";
import type { ModelDef, PartDef } from "../../src/client/looks/model-types";
import { modelBounds, PAGE_PARTS } from "../../src/render/model-atlas";

/** The parts of the whole: its two corners and the field's. */
export const PARTS = 150;
const CORNERS = 2;
/** The field's parts in one slice: a page, less the corners. */
const SLICE = PAGE_PARTS - CORNERS;
export const STEP = 0.09;
export const COLS = 15;
/** Rows a slice's parts take in the field, and the empty rows after them (two slices' outlines never meet). */
export const BLOCK = Math.ceil(SLICE / COLS) + 2;
const MATS = ["steel", "wood", "paint-red", "brass", "polymer", "glow-green", "glass", "paint-olive", "rubber", "gunmetal", "tan"] as const;

/** Part k of the field (the whole's part k + CORNERS): its slice's block, its place in it, a primitive and a material in turn. */
function fieldPart(k: number): PartDef {
  const x = ((k % SLICE) % COLS) * STEP;
  const y = (Math.floor(k / SLICE) * BLOCK + Math.floor((k % SLICE) / COLS)) * STEP;
  const mat = MATS[k % MATS.length]!;
  const span = (half: number): [number, number] => [x - half, x + half];
  // The last part of a page of the whole and the next page's first: clusters, a step of the loop a tube.
  const slot = (k + CORNERS) % PAGE_PARTS;
  if (slot === PAGE_PARTS - 1 || (slot === 0 && k > 0)) return cluster(...span(0.03), { mat: "gunmetal", count: 5, r: 0.0055, radius: 0.012, y, z: 0.018, solid: true, anim: "spin" });
  switch (k % 12) {
    case 0:
      return box(...span(0.026), { mat, w: 0.018, y, z: 0.002, bevel: 0.006, round: 0.004 });
    case 1:
      return box(...span(0.026), { mat, w: 0.018, h: 0.018, y, z: 0.018, bevel: 0.005, anim: "action", travel: 0.02 });
    case 2:
      return box(...span(0.028), { mat, w: 0.021, w1: 0.01, h: 0.02, h1: 0.01, y, z: 0.02, bevel: 0.004, detail: "serrate", n: 14 });
    case 3:
      return tube(...span(0.03), { mat, r: 0.012, y, z: 0.0, anim: "mag" });
    case 4:
      return tube(...span(0.03), { mat, r: 0.013, y, z: 0.013, solid: true, bevel: 0.003, detail: "ribs", n: 7 });
    case 5:
      return tube(...span(0.03), { mat, r: 0.017, r1: 0.007, y, z: 0.017, solid: true, bevel: 0.002, anim: "heat" });
    case 6:
      return ball(P(x, y, 0.0), { mat, r: 0.022, ry: 0.017, solid: false });
    case 7:
      return ball(P(x, y, 0.02), { mat, r: 0.024, ry: 0.018, rz: 0.02, detail: "grid", n: 6 });
    case 8:
      return disc(P(x, y, 0.002), { mat: "light", r: 0.019, bevel: 0.005, anim: "light" });
    case 9:
      return disc(P(x, y, 0.012), { mat, r: 0.019, h: 0.012, bevel: 0.003 });
    case 10:
      return ring(P(x, y, 0.005), { mat, r: 0.016, tube: 0.0045 });
    default:
      return tube(...span(0.012), { mat, r: 0.022, y, z: 0.022, solid: true, bevel: 0.003, turn: { yaw: Math.PI / 2, roll: 0.3 }, detail: "knurl", n: 10 });
  }
}

const FIELD: readonly PartDef[] = Array.from({ length: PARTS - CORNERS }, (_, k) => fieldPart(k));
/** The field's bounds' two far corners as parts too small to draw: a model with both has the field's bounds. */
const CORNER_PARTS: readonly PartDef[] = (() => {
  const b = modelBounds({ id: "field", parts: FIELD });
  const speck = (c: readonly [number, number, number]): PartDef => ball(P(c[0], c[1], c[2]), { mat: "steel", r: 1e-6 });
  return [speck(b.min), speck(b.max)];
})();
export const WHOLE: ModelDef = { id: "show-pages", parts: [...CORNER_PARTS, ...FIELD] };
export const SLICES: readonly ModelDef[] = [0, 1, 2].map((p) => ({ id: `show-pages-${p + 1}`, parts: [...CORNER_PARTS, ...FIELD.slice(p * SLICE, (p + 1) * SLICE)] }));
export const PAGES_MODELS: readonly ModelDef[] = [WHOLE, ...SLICES];
