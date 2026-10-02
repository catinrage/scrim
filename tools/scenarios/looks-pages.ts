/**
 * atlas-pages (the model atlas, M4.7): a model of more than PAGE_PARTS parts continues in pages of its own — rows
 * after the last model's, which the `model-paged` program's loop follows part by part (the other model programs read
 * one page). No shipped model is that large yet, so this scenario brings one (looks-pages-models.ts): a field of 150
 * parts, drawn by `model-paged`, and the same parts as three models of one page each, drawn by `model`.
 * Shown at the same place at the same instant, the whole and its three slices must be the same picture, pixel for
 * pixel: close up, at a middle zoom and at play zoom, still and with its animation under way. The scenario compares
 * them itself and fails on a difference.
 */
import type { Page } from "playwright-core";
import type { ModelDef } from "../../src/client/looks/model-types";
import { PAGE_PARTS } from "../../src/render/model-atlas";
import { decodePng, diffImages } from "../png";
import { fail, run, type Scenario } from "./common";
import { addModels, show, studio, type Display } from "./looks-kit";
import { BLOCK, COLS, PAGES_MODELS, PARTS, SLICES, STEP, WHOLE } from "./looks-pages-models";
import { js, place } from "./soldier-kit";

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
