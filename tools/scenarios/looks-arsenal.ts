/**
 * The arsenal (P7b.2): today's five weapons and three grenades, each drawn as
 * it is today (the hand-written GLSL, client/looks/model-legacy.ts) beside its
 * port to plain parts (model-guns.ts, model-grenades.ts), on Dust Yard's
 * courtyard at noon, golden hour and night.
 *
 *   in hand:   two rows of raiders in the same kit and pose, aiming east — the upper row holds the originals, the
 *              lower row the ports (__scrim.ext.looks.wield)
 *   on floor:  the upper row the originals as the game draws them today (a dropped weapon; a grenade at rest, the
 *              effects track's), the lower row the ports lying on their side (their rest pose)
 *
 * Stills: `<time>-play` (play zoom, everything), `<time>-hand-<item>` and `<time>-floor-<item>` (close up, the
 * original above the port), and a contact sheet per time of day of each (`arsenal-<time>-hand.png`,
 * `arsenal-<time>-floor.png`, in the shot directory). ARSENAL_TIMES="noon,night" picks the hours.
 */
import type { Page } from "playwright-core";
import { fail, run, viewport, type Scenario } from "./common";
import { drawn, look, show, studio, type Display } from "./looks-kit";
import { Sheet } from "./looks-sheet";
import { js, place, recruit, stats, warmUp, type Weapon } from "./soldier-kit";

const ITEMS: readonly Weapon[] = ["carbine", "scattergun", "longshot", "sidearm", "knife", "he", "flash", "smoke"];
const GRENADE = new Set<Weapon>(["he", "flash", "smoke"]);
/** Columns along the courtyard, the in-hand rows (originals, ports), the floor rows. */
const X0 = 27.3;
const DX = 1.5;
const HAND = [19.6, 20.6] as const;
const FLOOR = [22.5, 23.2] as const;
/** The effects track draws a grenade at rest this much larger than life; its port is shown at the same size. */
const NADE_SCALE = 1.62;

const colX = (i: number) => X0 + i * DX;

function floorDisplays(): Display[] {
  const list: Display[] = [];
  ITEMS.forEach((item, i) => {
    const x = colX(i) + (GRENADE.has(item) ? 0.0 : 0.1);
    if (GRENADE.has(item)) {
      list.push({ grenade: item as "he" | "flash" | "smoke", x, y: FLOOR[0], yaw: 0.0 });
      list.push({ model: item, x, y: FLOOR[1], yaw: 0.0, lying: true, scale: NADE_SCALE });
    } else {
      list.push({ model: `legacy-${item}`, x, y: FLOOR[0], yaw: 0.0, lying: true });
      list.push({ model: item, x, y: FLOOR[1], yaw: 0.0, lying: true });
    }
  });
  return list;
}

/** Sixteen raiders in the classic kit: the originals' row, then the ports' row; returns their ids. */
async function lineUp(page: Page, ids: number[]): Promise<number[][]> {
  const raiders = [ids[0]!];
  while (raiders.length < ITEMS.length * 2) raiders.push(await recruit(page, 0, `A${raiders.length}`));
  await place(page, ids[1]!, 44, 6, 0);
  const rows = [raiders.slice(0, ITEMS.length), raiders.slice(ITEMS.length)];
  for (const [r, row] of rows.entries()) {
    for (const [i, id] of row.entries()) {
      await place(page, id, colX(i), HAND[r]!, 0, ITEMS[i]);
      await run(page, `(() => { const sim = __scrim.game.sim; if (sim.setSkin) sim.setSkin(${id}, 0); })()`);
      await run(page, `__scrim.ext.looks.wield(${id}, ${js(r === 0 ? `legacy-${ITEMS[i]}` : ITEMS[i])})`);
    }
  }
  return rows;
}

/** The middle of a still, `wm` × `hm` metres of a view `view` metres tall (CSS px), for the contact sheets. */
function middle(view: number, wm: number, hm: number): { x: number; y: number; w: number; h: number } {
  const { w, h } = viewport();
  const k = h / view;
  const cw = Math.min(w, Math.round(wm * k));
  const ch = Math.min(h, Math.round(hm * k));
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}

export const arsenal: Scenario = async (page, snap) => {
  const ids = await studio(page, "noon");
  await lineUp(page, ids);
  await show(page, floorDisplays());
  await run(page, `__scrim.setAim(${colX(ITEMS.length) + 20}, ${(HAND[0] + HAND[1]) / 2})`);
  await run(page, `__scrim.debugStep(0.8)`);
  await warmUp(page);
  const out = process.argv[3] ?? "/tmp/scrim-shots";
  const times = (process.env.ARSENAL_TIMES ?? "noon,golden,night").split(",");
  for (const time of times) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    await look(page, colX(3.5), 21.2, 15);
    await snap(`${time}-play`);
    const hand = new Sheet(480, 336, 4);
    const floor = new Sheet(480, 336, 4);
    for (const [i, item] of ITEMS.entries()) {
      const nade = GRENADE.has(item);
      const hv = nade ? 1.8 : item === "sidearm" || item === "knife" ? 1.6 : 1.75;
      await look(page, colX(i) + (nade ? 0.3 : item === "sidearm" || item === "knife" ? 0.4 : 0.52), (HAND[0] + HAND[1]) / 2 + (nade ? 0.2 : 0), hv);
      await snap(`${time}-hand-${item}`);
      const hc = middle(hv, hv * 1.18, hv);
      await hand.cut(page, hc.x, hc.y, hc.w, hc.h);
      const fv = nade ? 1.0 : item === "sidearm" || item === "knife" ? 0.95 : 1.25;
      await look(page, colX(i) + (nade ? 0.0 : 0.13), (FLOOR[0] + FLOOR[1]) / 2, fv);
      await snap(`${time}-floor-${item}`);
      const fc = middle(fv, fv * 1.18, fv);
      await floor.cut(page, fc.x, fc.y, fc.w, fc.h);
    }
    await hand.write(`${out}/arsenal-${time}-hand.png`);
    await floor.write(`${out}/arsenal-${time}-floor.png`);
  }
  if ((await drawn(page, "floor")) !== ITEMS.length * 2) fail("every weapon on the floor should be drawn");
  await stats(page, "arsenal", ITEMS.length * 2);
  await run(page, `__scrim.camera(null)`);
};
