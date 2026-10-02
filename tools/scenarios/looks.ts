/**
 * The looks scenarios (foundation F7; the model atlas, P7b):
 *
 *  - models: every primitive, flat and solid, in every material (a row per material, in the registry's order:
 *            client/looks/models.ts MATERIALS; columns: flat box, solid box, tapered box, flat tube, solid tube, cone,
 *            flat ball, solid ball, flat disc, solid disc, ring, rotary cluster, a tube turned across), the surface
 *            patterns (ribs, serrations, frag grid, vents, knurling, slots, a bore), and a small armoured car built of
 *            the same parts (its turret turned, its gun raised), on open sand at noon, golden hour and night (the
 *            player's flashlight on the grid by night), whole, strip by strip close up (ten rows a still: a material
 *            added today is in the last) and at play zoom. The showcase is the scenario's own (looks-showcase.ts).
 *  - arsenal: today's weapons and grenades beside their ports to parts, in hand and on the floor (looks-arsenal.ts).
 *  - arsenal-perf: the atlas's cost to the entities pass, six armed soldiers and twelve weapons on the floor
 *            (looks-perf.ts).
 *  - renderers, renderers-perf: what the entity renderers draw (P7c) — dummies, racks, weapons on the floor,
 *            grenades in flight and at rest — at three hours, and their cost to the entities pass (looks-renderers.ts).
 *  - arsenal-long: the Phase 3 snipers and shotguns in hand, on the floor, firing, scoped and reloading
 *            (looks-arsenal-long.ts).
 *  - arsenal-rifles: the Phase 3 rifles in hand, on the floor, firing, scoped, and the Give panel (looks-family.ts);
 *            arsenal-rifles-perf: their cost to the entities pass against the Carbine's port (looks-family-perf.ts).
 *  - arsenal-snipers, arsenal-shotguns: the same for the snipers and the shotguns (the legacy Longshot and
 *            Scattergun, which carry those tags, among them).
 *  - arsenal-smgs: the Phase 3 SMGs in both teams' hands, on the floor, reloading and firing (arsenal-smgs.ts).
 *  - arsenal-heavy: the M249, the Negev and the M134 in hand, on the floor, firing, the minigun spinning, hot and
 *            overheated, their belt reloads, the Give panel (arsenal-heavy.ts).
 *  - atlas-spread: every shipped model in a still world, to compare an atlas change before and after, pixel for
 *            pixel (looks-atlas.ts).
 *  - atlas-pages: a model of 150 parts — more than a row of the atlas holds — against the same parts as three
 *            models: the same picture (looks-pages.ts).
 */
import { MATERIALS } from "../../src/client/looks/models";
import { SHOW_STEP, SHOWCASE_MODELS } from "./looks-showcase";
import { fail, run, type Scenarios } from "./common";
import { arsenalHeavy } from "./arsenal-heavy";
import { arsenalSmgs } from "./arsenal-smgs";
import { arsenal } from "./looks-arsenal";
import { atlasSpread } from "./looks-atlas";
import { atlasPages } from "./looks-pages";
import { arsenalLong } from "./looks-arsenal-long";
import { familyArsenal } from "./looks-family";
import { familyPerf } from "./looks-family-perf";
import { arsenalPerf } from "./looks-perf";
import { renderers, renderersPerf } from "./looks-renderers";
import { addModels, drawn, look, show, studio, type Display } from "./looks-kit";
import { js, place, warmUp } from "./soldier-kit";

/** The grid's corner on Dust Yard's open sand (east of the L wall), and its rows' spacing. */
const GRID = { x: 40.4, y: 12.9, row: 0.1 } as const;
const ROWS = MATERIALS.size + 1;
/** The rows' close views: this much of the gallery each (m). */
const STRIP = 1;
const CAR = { x: 44.6, y: 15.2 } as const;

function gallery(): Display[] {
  const list: Display[] = MATERIALS.all.map((m, i) => ({ model: `show-${m.id}`, x: GRID.x, y: GRID.y + i * GRID.row, scale: 1 }));
  list.push({ model: "show-details", x: GRID.x, y: GRID.y + MATERIALS.size * GRID.row, scale: 1 });
  list.push({ model: "show-turret", x: CAR.x, y: CAR.y, yaw: -0.5, scale: 1, shadow: 0.5, anim2: [0, 0.7, 0.18, 0] });
  return list;
}

const WIDTH = 12 * SHOW_STEP;

export const LOOKS_SCENARIOS: Scenarios = {
  arsenal,
  "arsenal-perf": arsenalPerf,
  renderers,
  "renderers-perf": renderersPerf,
  "arsenal-long": arsenalLong,
  "arsenal-rifles": familyArsenal("rifles", "rifle"),
  "arsenal-rifles-perf": familyPerf("rifle"),
  "arsenal-snipers": familyArsenal("snipers", "sniper"),
  "arsenal-shotguns": familyArsenal("shotguns", "shotgun"),
  "arsenal-smgs": arsenalSmgs,
  "arsenal-heavy": arsenalHeavy,
  "atlas-spread": atlasSpread,
  "atlas-pages": atlasPages,
  async models(page, snap) {
    const ids = await studio(page, "noon");
    // The player beside the grid, its flashlight toward it (on by night).
    await place(page, ids[0]!, GRID.x - 0.9, GRID.y + 1.2, 0);
    await run(page, `__scrim.setAim(${GRID.x + 3}, ${GRID.y + 1.2})`);
    await place(page, ids[1]!, 30, 6, 0);
    // The showcase is the scenario's own: the page's atlas takes it in after the game's models.
    await addModels(page, SHOWCASE_MODELS);
    await show(page, gallery());
    await run(page, `__scrim.debugStep(0.3)`);
    await warmUp(page);
    const cx = GRID.x + WIDTH / 2;
    // The gallery from end to end (it grows with the materials), and close strips over every row of it.
    const deep = ROWS * GRID.row;
    const strips = Array.from({ length: Math.ceil(deep / STRIP) }, (_, k) => GRID.y - GRID.row / 2 + Math.min((k + 0.5) * STRIP, deep - STRIP / 2));
    for (const time of ["noon", "golden", "night"]) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      if (time === "night") await run(page, `(() => { const s = __scrim.soldier(); if (!s.flashlight) __scrim.debugStep(0.05, 60, { buttons: __scrim.BUTTON.Flashlight }); })()`);
      await look(page, cx + 1.2, GRID.y + deep / 2, Math.max(5.5, deep + 0.6));
      await snap(`${time}-all`);
      for (const [k, y] of strips.entries()) {
        await look(page, cx, y, STRIP + 0.1);
        await snap(`${time}-rows${k + 1}`);
      }
      await look(page, CAR.x, CAR.y, 3.2);
      await snap(`${time}-car`);
      if (time === "noon") {
        await look(page, cx + 1.2, GRID.y + 1.2, 15);
        await snap(`${time}-play`);
      }
    }
    if ((await drawn(page, "gallery")) !== ROWS + 1) fail("every showcase model should be drawn");
    await show(page, null);
    await run(page, `__scrim.camera(null)`);
  },
};
