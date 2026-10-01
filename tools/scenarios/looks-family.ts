/**
 * A family of the Phase 3 arsenal on display (`arsenal-rifles`; another family is one line in looks.ts): its guns —
 * listed from the arsenal's items by the family's tag, so a gun added to it shows up without a line here — on Dust
 * Yard's courtyard at noon, golden hour and night:
 *
 *   hand:    a row of raiders aiming east, one gun each; a close-up per gun and a contact sheet
 *   floor:   the guns lying on their side, as a dropped weapon lies; a close-up per gun and a contact sheet
 *   fire:    the player fires each one: the muzzle flash, then a tick on its tracers and brass (a contact sheet each)
 *   scope:   each gun whose Alt is a zoom, scoped
 *   toggle:  each gun whose Alt is a toggle (a suppressor, a selector): the hands at work, the gun after, a shot
 *   give:    the sandbox panel's Give group (F1), and a gun given from it in hand
 *   detail:  (asked for by FAMILY_PARTS only) each gun lying at 2.5× life size, to judge its parts, at each hour
 *
 * Stills `<time>-play`, `<time>-hand-<gun>`, `<time>-floor-<gun>`, `<time>-fire-<gun>`, `scope-<gun>`, `give-*`, and
 * the sheets `arsenal-<family>-<time>-{hand,floor,fire}.png` in the shot directory. FAMILY_TIMES="noon,night" picks
 * the hours, FAMILY_PARTS="hand,floor" the parts (all by default).
 */
import type { Page } from "playwright-core";
import { ARSENAL_ITEMS } from "../../src/sim/content/arsenal";
import { fail, run, viewport, type Scenario } from "./common";
import { hold, fireShots, pin, stats as fxStats, stepUntil } from "./effects-kit";
import { drawn, hud, look, show, studio, type Display } from "./looks-kit";
import { Sheet } from "./looks-sheet";
import { js, recruit, stats, warmUp } from "./soldier-kit";

/**
 * Columns along the courtyard's paving; the in-hand row, and the floor row south of it (paving: the sand's
 * ripples would bury the lower side of a gun lying on it, as they do in play).
 */
const X0 = 27.3;
const DX = 1.35;
const HAND_Y = 19.9;
const FLOOR_Y = 21.35;
/** Where the player fires from, and at what (the courtyard's east side, a wall ahead). */
const RANGE = { x: 24.5, y: 13.5, aimX: 34, aimY: 13.5 } as const;
const BUTTON_ALT = 2;

const colX = (i: number): number => X0 + i * DX;

/** The middle of a still, `wm` × `hm` metres of a view `view` metres tall (CSS px), for the contact sheets. */
function middle(view: number, wm: number, hm: number): { x: number; y: number; w: number; h: number } {
  const { w, h } = viewport();
  const k = h / view;
  const cw = Math.min(w, Math.round(wm * k));
  const ch = Math.min(h, Math.round(hm * k));
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}

/** Put `item` in soldier `id`'s hands, drawn and loaded, at (x, y) aiming `aim`. */
async function wieldAt(page: Page, id: number, item: string, x: number, y: number, aim: number): Promise<void> {
  await run(page, `(() => { __scrim.arm(${js(item)}, { reserve: 90 }, ${id}); const s = __scrim.game.sim.soldier(${id}); s.aim = ${aim}; __scrim.teleport(${x}, ${y}, ${id}); })()`);
}

/** The family's raiders in a row, one gun each (the player first); returns their ids. */
async function lineUp(page: Page, ids: number[], guns: readonly string[]): Promise<number[]> {
  const row = [ids[0]!];
  while (row.length < guns.length) row.push(await recruit(page, 0, `R${row.length}`));
  await run(page, `__scrim.teleport(44, 6, ${ids[1]!})`);
  for (const [i, id] of row.entries()) {
    await wieldAt(page, id, guns[i]!, colX(i), HAND_Y, 0);
    await run(page, `(() => { const sim = __scrim.game.sim; if (sim.setSkin) sim.setSkin(${id}, 0); })()`);
  }
  return row;
}

const parts = (): Set<string> => new Set((process.env.FAMILY_PARTS ?? "hand,floor,fire,scope,toggle,give").split(","));

/** Close-ups in hand and on the floor at the hour already set, with their contact sheets. */
async function handAndFloor(page: Page, snap: (n: string) => Promise<void>, family: string, guns: readonly string[], time: string, out: string): Promise<void> {
  const want = parts();
  await look(page, colX((guns.length - 1) / 2), (HAND_Y + FLOOR_Y) / 2, 9);
  await snap(`${time}-play`);
  const hand = new Sheet(480, 336, 4);
  const floor = new Sheet(480, 336, 4);
  for (const [i, gun] of guns.entries()) {
    if (want.has("hand")) {
      const hv = 1.75;
      await look(page, colX(i) + 0.52, HAND_Y, hv);
      await snap(`${time}-hand-${gun}`);
      const c = middle(hv, hv * 1.18, hv);
      await hand.cut(page, c.x, c.y, c.w, c.h);
    }
    if (want.has("floor")) {
      const fv = 1.2;
      await look(page, colX(i) + 0.13, FLOOR_Y, fv);
      await snap(`${time}-floor-${gun}`);
      const c = middle(fv, fv * 1.18, fv);
      await floor.cut(page, c.x, c.y, c.w, c.h);
    }
  }
  if (want.has("hand")) await hand.write(`${out}/arsenal-${family}-${time}-hand.png`);
  if (want.has("floor")) await floor.write(`${out}/arsenal-${family}-${time}-floor.png`);
}

/** Each gun lying at 2.5× life size on the paving, one at a time, a still each and a contact sheet. */
async function details(page: Page, snap: (n: string) => Promise<void>, family: string, guns: readonly string[], time: string, out: string): Promise<void> {
  const sheet = new Sheet(640, 300, 2);
  const at = { x: colX(3), y: FLOOR_Y } as const;
  for (const gun of guns) {
    await show(page, [{ model: gun, x: at.x, y: at.y, yaw: 0, lying: true, scale: 2.5 }]);
    await look(page, at.x, at.y, 1.4);
    await snap(`${time}-detail-${gun}`);
    const c = middle(1.4, 2.6, 1.2);
    await sheet.cut(page, c.x, c.y, c.w, c.h);
  }
  await sheet.write(`${out}/arsenal-${family}-${time}-detail.png`);
  await show(page, guns.map((g, i): Display => ({ model: g, x: colX(i) + 0.1, y: FLOOR_Y, yaw: 0, lying: true })));
}

/** The player fires each gun at the courtyard's east wall: the flash, then a tick on (tracers, brass). */
async function firing(page: Page, snap: (n: string) => Promise<void>, family: string, guns: readonly string[], time: string, out: string): Promise<void> {
  const me = (await run(page, `__scrim.game.localId`)) as number;
  const sheet = new Sheet(480, 336, 4);
  await run(page, `__scrim.setAim(${RANGE.aimX}, ${RANGE.aimY})`);
  for (const gun of guns) {
    await wieldAt(page, me, gun, RANGE.x, RANGE.y, 0);
    await hold(page, 0.4);
    await pin(page, RANGE.x + 1.3, RANGE.y + 0.2, 3.4);
    await fireShots(page, 3);
    await snap(`${time}-fire-${gun}`);
    const c = middle(3.4, 3.4 * 1.18, 3.4);
    await sheet.cut(page, c.x, c.y, c.w, c.h);
    await hold(page, 1 / 64);
    await snap(`${time}-fire-${gun}-tracer`);
    // Let the shots' brass land and the smoke clear before the next gun.
    await hold(page, 1.2);
  }
  await sheet.write(`${out}/arsenal-${family}-${time}-fire.png`);
  const s = await fxStats(page);
  if ((s.events.shot ?? 0) < guns.length * 3) fail(`${family}: expected ${guns.length * 3}+ shots, saw ${s.events.shot ?? 0}`);
}

/** Each gun whose Alt is a zoom, scoped: the mask round the aim, the camera pushed along it. */
async function scoped(page: Page, snap: (n: string) => Promise<void>, guns: readonly string[]): Promise<void> {
  const me = (await run(page, `__scrim.game.localId`)) as number;
  await run(page, `__scrim.camera(null)`);
  for (const gun of guns) {
    if (ARSENAL_ITEMS.find((d) => d.id === gun)?.alt?.kind !== "zoom") continue;
    await wieldAt(page, me, gun, RANGE.x, RANGE.y, 0);
    await run(page, `__scrim.setAim(${RANGE.aimX + 4}, ${RANGE.aimY})`);
    await hold(page, 0.3);
    await hold(page, 0.1, { buttons: BUTTON_ALT });
    await hold(page, 0.8);
    const level = (await run(page, `__scrim.game.sim.soldier(${me}).scope`)) as number;
    if (level < 1) fail(`${gun}: Alt should scope it`);
    await snap(`scope-${gun}`);
    await fireShots(page, 1);
    await snap(`scope-${gun}-shot`);
    await hold(page, 0.1, { buttons: BUTTON_ALT });
    await hold(page, 0.4);
  }
}

/** Each gun whose Alt is a toggle: the hands working it (a third and two thirds through), the gun after it, a shot. */
async function toggles(page: Page, snap: (n: string) => Promise<void>, guns: readonly string[]): Promise<void> {
  const me = (await run(page, `__scrim.game.localId`)) as number;
  for (const gun of guns) {
    const alt = ARSENAL_ITEMS.find((d) => d.id === gun)?.alt;
    if (alt?.kind !== "toggle") continue;
    await wieldAt(page, me, gun, RANGE.x, RANGE.y, 0);
    await run(page, `__scrim.setAim(${RANGE.aimX}, ${RANGE.aimY})`);
    await hold(page, 0.3);
    await pin(page, RANGE.x + 0.45, RANGE.y + 0.05, 1.7);
    await snap(`toggle-${gun}-0`);
    await hold(page, 1 / 64, { buttons: BUTTON_ALT });
    const time = alt.time;
    if (time > 0) {
      await hold(page, time / 3);
      await snap(`toggle-${gun}-1`);
      await hold(page, time / 3);
      await snap(`toggle-${gun}-2`);
      await hold(page, time / 3 + 0.1);
    } else await hold(page, 0.1);
    const mode = (await run(page, `__scrim.held().instance.mode`)) as number;
    if (mode !== 1) fail(`${gun}: Alt should have toggled it (mode ${mode})`);
    await snap(`toggle-${gun}-3`);
    // The HUD names the mode it is in now.
    await hud(page, true);
    await run(page, `__scrim.debugStep(0.05)`);
    const label = (await run(page, `document.querySelector('[data-ui="weapon-mode"]')?.textContent ?? ""`)) as string;
    if (!label) fail(`${gun}: the HUD should name its mode`);
    await snap(`toggle-${gun}-hud`);
    await hud(page, false);
    await fireShots(page, 1);
    await snap(`toggle-${gun}-shot`);
    await hold(page, 0.5);
  }
  await run(page, `__scrim.camera(null)`);
}

/** The sandbox panel's Give group: open it, give the family's first gun, see it in hand. */
async function givePanel(page: Page, snap: (n: string) => Promise<void>, guns: readonly string[]): Promise<void> {
  const me = (await run(page, `__scrim.game.localId`)) as number;
  await hud(page, true);
  await run(page, `__scrim.camera(null)`);
  await wieldAt(page, me, "carbine", RANGE.x, RANGE.y, 0);
  await page.keyboard.press("F1");
  await run(page, `__scrim.debugStep(0.3)`);
  await run(page, `document.querySelector('[data-ui="give"]')?.scrollIntoView({ block: "start" })`);
  await run(page, `document.getAnimations().forEach((a) => { try { if (a.effect?.getTiming().iterations !== Infinity) a.finish(); } catch {} })`);
  await run(page, `__scrim.debugStep(0.05)`);
  await snap("give-panel");
  const gun = guns[Math.min(2, guns.length - 1)]!;
  await page.click(`[data-ui="give"] [data-control="give-${gun}"]`);
  await stepUntil(page, `__scrim.held()?.item === ${js(gun)} && __scrim.game.sim.soldier(${me}).drawTimer <= 0`, 2);
  await run(page, `__scrim.debugStep(0.3)`);
  if ((await run(page, `__scrim.held()?.item`)) !== gun) fail(`Give: the ${gun} should be in hand`);
  await snap(`give-${gun}`);
  await page.keyboard.press("F1");
  await run(page, `__scrim.debugStep(0.2)`);
  await hud(page, false);
}

/** The scenario for the arsenal family whose guns carry `tag` ("rifle", "pistol", …), named `family` in its files. */
export function familyArsenal(family: string, tag: string): Scenario {
  return async (page, snap) => {
    const guns = ARSENAL_ITEMS.filter((d) => d.tags.includes(tag)).map((d) => d.id);
    if (guns.length === 0) fail(`no ${tag} in the arsenal yet`);
    const out = process.argv[3] ?? "/tmp/scrim-shots";
    const want = parts();
    const ids = await studio(page, "noon");
    await run(page, `(() => { Object.assign(__scrim.game.settings, { godMode: true }); __scrim.game.applySettings(); })()`);
    await lineUp(page, ids, guns);
    await show(page, guns.map((gun, i): Display => ({ model: gun, x: colX(i) + 0.1, y: FLOOR_Y, yaw: 0, lying: true })));
    await run(page, `__scrim.setAim(${colX(guns.length) + 20}, ${HAND_Y})`);
    await run(page, `__scrim.debugStep(0.8)`);
    await warmUp(page);
    for (const time of (process.env.FAMILY_TIMES ?? "noon,golden,night").split(",")) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      if (want.has("hand") || want.has("floor")) {
        // The player back in the row (the firing and the Give panel move it).
        await wieldAt(page, ids[0]!, guns[0]!, colX(0), HAND_Y, 0);
        await run(page, `__scrim.setAim(${colX(guns.length) + 20}, ${HAND_Y})`);
        await run(page, `__scrim.debugStep(0.3)`);
        await handAndFloor(page, snap, family, guns, time, out);
      }
      if (want.has("detail")) await details(page, snap, family, guns, time, out);
      if (want.has("fire")) await firing(page, snap, family, guns, time, out);
    }
    if (want.has("scope")) await scoped(page, snap, guns);
    if (want.has("toggle")) await toggles(page, snap, guns);
    if (want.has("give")) await givePanel(page, snap, guns);
    if ((await drawn(page, "floor")) !== guns.length) fail("every gun on the floor should be drawn");
    await stats(page, `arsenal-${family}`, guns.length);
    await run(page, `__scrim.camera(null)`);
  };
}
