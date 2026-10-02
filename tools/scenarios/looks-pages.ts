/**
 * atlas-pages (the model atlas, M4.7): a model of more than PAGE_PARTS parts continues in pages of its own — rows
 * after the last model's, which the shader follows part by part. No shipped model is that large yet, so this scenario
 * brings one: `show-pages`, a field of 150 parts — every primitive, flat and solid, turned, patterned, animated, a
 * rotary cluster at each page's last and first part — and the same parts as three models of one page each
 * (`show-pages-1` to `-3`), which draw by the path every shipped model takes. Shown at the same place at the same
 * instant, the whole and its three slices must be the same picture, pixel for pixel: close up, at a middle zoom and
 * at play zoom, still and with its animation under way. The scenario compares them itself and fails on a difference.
 *
 * (Every one of the four models has the same two corner parts — too small to draw, but they make its bounds the
 * field's — so every draw covers the same quad and meets each pixel with the same ray: a slice's own, smaller quad
 * would give its pixels rays a last bit different, and anti-aliased edges a level or two off.)
 */
import type { Page } from "playwright-core";
import { ball, box, cluster, disc, P, ring, tube } from "../../src/client/looks/model-parts";
import type { ModelDef, PartDef } from "../../src/client/looks/model-types";
import { modelBounds, PAGE_PARTS } from "../../src/render/model-atlas";
import { decodePng, diffImages } from "../png";
import { fail, run, type Scenario } from "./common";
import { addModels, show, studio, type Display } from "./looks-kit";
import { js, place } from "./soldier-kit";

/** The parts of the whole: its two corners and the field's. */
const PARTS = 150;
const CORNERS = 2;
/** The field's parts in one slice: a page, less the corners. */
const SLICE = PAGE_PARTS - CORNERS;
const STEP = 0.09;
const COLS = 15;
/** Rows a slice's parts take in the field, and the empty rows after them (two slices' outlines never meet). */
const BLOCK = Math.ceil(SLICE / COLS) + 2;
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
const WHOLE: ModelDef = { id: "show-pages", parts: [...CORNER_PARTS, ...FIELD] };
const SLICES: readonly ModelDef[] = [0, 1, 2].map((p) => ({ id: `show-pages-${p + 1}`, parts: [...CORNER_PARTS, ...FIELD.slice(p * SLICE, (p + 1) * SLICE)] }));
export const PAGES_MODELS: readonly ModelDef[] = [WHOLE, ...SLICES];

/** Where the field's origin is put (Dust Yard's open sand, east of the L wall), and how it is turned. */
const AT = { x: 41.8, y: 13.2, yaw: 0.25 } as const;
/** Its animation under way: action, light, spin, heat; the magazine out. */
const MOVING = { anim: [0.6, 1, 0.9, 0.7], anim2: [2, 0, 0, 0] } as const;

/** The frame the camera sees now, drawn again at this instant, as an image. */
async function still(page: Page): Promise<ReturnType<typeof decodePng>> {
  await run(page, "__scrim.game.render()");
  return decodePng(new Uint8Array(await page.screenshot()));
}

export const atlasPages: Scenario = async (page, snap) => {
  const ids = await studio(page, "noon");
  await run(page, `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); })()`);
  await place(page, ids[0]!, AT.x - 3, AT.y + 4, 0);
  if (((await addModels(page, PAGES_MODELS)) as number) !== PAGES_MODELS.length) fail("the page should take the scenario's models into its atlas");
  await run(page, "__scrim.debugStep(0.3)");
  const rows = (await run(page, `JSON.stringify(__scrim.ext.looks.models().filter((m) => m.id.startsWith("show-pages")))`)) as string;
  console.log(`[atlas-pages] ${rows}`);
  const shown = (models: readonly ModelDef[], moving: boolean): Display[] =>
    models.map((m) => ({ model: m.id, x: AT.x, y: AT.y, z: 0, yaw: AT.yaw, scale: 1, ...(moving ? { anim: [...MOVING.anim], anim2: [...MOVING.anim2] } : {}) }) as Display);
  // The field's middle, as it is turned.
  const mid = [(COLS - 1) * STEP * 0.5, (2 * BLOCK + 2) * STEP * 0.5];
  const cx = AT.x + Math.cos(AT.yaw) * mid[0]! - Math.sin(AT.yaw) * mid[1]!;
  const cy = AT.y + Math.sin(AT.yaw) * mid[0]! + Math.cos(AT.yaw) * mid[1]!;
  let worst = 0;
  for (const moving of [false, true]) {
    for (const [zoom, view] of [["close", 2.2], ["mid", 5], ["play", 15]] as const) {
      await run(page, `__scrim.camera(${js({ x: cx, y: cy, viewHeight: view })})`);
      const label = `${moving ? "moving" : "still"}-${zoom}`;
      await show(page, shown([WHOLE], moving));
      const whole = await still(page);
      await snap(`${label}-whole`);
      // Drawn again, the same frame is the same picture: what a difference below is measured against.
      const again = diffImages(whole, await still(page), 0);
      await show(page, shown(SLICES, moving));
      const sliced = await still(page);
      await snap(`${label}-sliced`);
      await show(page, null);
      const empty = await still(page);
      const d = diffImages(whole, sliced, 0);
      const there = diffImages(whole, empty, 8);
      console.log(`[atlas-pages] ${label}: whole against its slices: max ${d.max}, ${(d.changed * 100).toFixed(4)} % of pixels differ (the same frame twice: max ${again.max}); the field covers ${(there.changed * 100).toFixed(2)} % of the view`);
      if (again.max !== 0) fail(`${label}: the same frame drawn twice differs (max ${again.max}): the comparison has no ground`);
      if (there.changed < 0.0005) fail(`${label}: the field is not in view`);
      if (d.max !== 0) fail(`${label}: the model of ${PARTS} parts and its three slices are not the same picture (max ${d.max})`);
      worst = Math.max(worst, d.max);
    }
  }
  console.log(`[atlas-pages] ${PARTS} parts in ${Math.ceil(PARTS / PAGE_PARTS)} pages against ${SLICES.length} models of a page: largest difference ${worst}`);
  await run(page, "__scrim.camera(null)");
};
