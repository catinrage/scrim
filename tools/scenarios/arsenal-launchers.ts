/**
 * The launchers on display (Phase 5: the RPG-7 and the M32 MGL), on Dust
 * Yard's courtyard at noon, golden hour and night (LAUNCH_TIMES picks the
 * hours, LAUNCH_PARTS the parts: hand, floor, rpg, gl, backblast, reload,
 * close):
 *
 *   hand:      raiders holding each launcher; a close-up of each
 *   floor:     each lying on its side, as a dropped weapon lies
 *   rpg:       the RPG fired across the courtyard: the launch (the flash and the
 *              backblast), the rocket mid-flight with its trail, the blast, the
 *              smoke after it
 *   gl:        a volley of 40 mm rounds arcing onto the sand and bursting
 *   backblast: (once) fired with the back to a wall — the blast thrown back —,
 *              and a teammate standing behind the tube blown off his feet
 *   impact:    (once) fired at a wall 8 m off: it blows up on it; the tube empty
 *              after, the warhead back in it once reloaded
 *   give:      (once) the sandbox panel's Give group listing them, the RPG given
 *              from it in hand with the HUD
 *   reload:    (once) the RPG's rocket fetched and pushed into its mouth; the
 *              M32's cylinder loaded a round at a time
 *   close:     (once) the rocket and a 40 mm round close up in flight
 *
 * Stills `<time>-*`, the hand and floor contact sheets
 * `arsenal-launchers-<time>-{hand,floor}.png` in the shot directory.
 */
import type { Page } from "playwright-core";
import { fail, run, viewport, type Scenarios } from "./common";
import { FIRE, hold, js, pin, stats as fxStats, stepUntil } from "./effects-kit";
import { hud, look, show, studio, type Display } from "./looks-kit";
import { Sheet } from "./looks-sheet";
import { recruit, warmUp } from "./soldier-kit";

const GUNS = ["rpg7", "m32"] as const;
/** The in-hand row and the floor row on the courtyard's paving (as the families' scenario). */
const X0 = 27.6;
const DX = 2.1;
const HAND_Y = 19.9;
const FLOOR_Y = 21.4;
/** The RPG's shot: from the courtyard's west sand east to the low wall's corner at x 39 (14.5 m). */
const RPG_AT = { x: 24.5, y: 13.5, aimX: 39, aimY: 13.5 } as const;
/** The 40 mm volley: along the courtyard's south sand, east onto open sand by the sandbags ~14 m off. */
const GL_AT = { x: 19.5, y: 25.5, aimX: 33.5, aimY: 25.6 } as const;
/** Its back to the west building's wall (its face at x 12), the way east clear of the crates (the rocket goes off ~10 m out). */
const WALL_AT = { x: 12.36, y: 14.5 } as const;

const colX = (i: number): number => X0 + i * DX;
const parts = (): Set<string> => new Set((process.env.LAUNCH_PARTS ?? "hand,floor,rpg,gl,backblast,impact,give,reload,close").split(","));

/** The middle of a still, `wm` × `hm` metres of a view `view` metres tall (CSS px), for the contact sheets. */
function middle(view: number, wm: number, hm: number): { x: number; y: number; w: number; h: number } {
  const { w, h } = viewport();
  const k = h / view;
  const cw = Math.min(w, Math.round(wm * k));
  const ch = Math.min(h, Math.round(hm * k));
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}

/** `item` in soldier `id`'s hands, loaded, spares on it, at (x, y) aiming `aim`. */
async function wieldAt(page: Page, id: number, item: string, x: number, y: number, aim: number): Promise<void> {
  await run(page, `(() => { __scrim.arm(${js(item)}, { reserve: 12 }, ${id}); const s = __scrim.game.sim.soldier(${id}); s.aim = ${aim}; __scrim.teleport(${x}, ${y}, ${id}); })()`);
}

/** How many of an event the effects have seen. */
const events = async (page: Page, name: string): Promise<number> => (await fxStats(page)).events[name] ?? 0;

/** Close-ups of each launcher in hand and lying on the floor at the hour already set, with contact sheets. */
async function handAndFloor(page: Page, snap: (n: string) => Promise<void>, row: readonly number[], time: string, out: string): Promise<void> {
  const want = parts();
  for (const [i, gun] of GUNS.entries()) await wieldAt(page, row[i]!, gun, colX(i), HAND_Y, 0);
  await run(page, `__scrim.setAim(${colX(GUNS.length) + 20}, ${HAND_Y})`);
  await run(page, `__scrim.debugStep(0.3)`);
  await look(page, colX(0.5), (HAND_Y + FLOOR_Y) / 2, 7);
  await snap(`${time}-row`);
  const hand = new Sheet(560, 336, 2);
  const floor = new Sheet(560, 336, 2);
  for (const [i, gun] of GUNS.entries()) {
    if (want.has("hand")) {
      const hv = 2.3;
      await look(page, colX(i) + 0.45, HAND_Y, hv);
      await snap(`${time}-hand-${gun}`);
      const c = middle(hv, hv * 1.4, hv);
      await hand.cut(page, c.x, c.y, c.w, c.h);
    }
    if (want.has("floor")) {
      const fv = 1.7;
      await look(page, colX(i) + 0.15, FLOOR_Y, fv);
      await snap(`${time}-floor-${gun}`);
      const c = middle(fv, fv * 1.4, fv);
      await floor.cut(page, c.x, c.y, c.w, c.h);
    }
  }
  if (want.has("hand")) await hand.write(`${out}/arsenal-launchers-${time}-hand.png`);
  if (want.has("floor")) await floor.write(`${out}/arsenal-launchers-${time}-floor.png`);
}

/** The player fires the RPG east across the courtyard: the launch, the rocket in flight, the blast, the smoke after. */
async function rpgShot(page: Page, snap: (n: string) => Promise<void>, me: number, time: string): Promise<void> {
  await wieldAt(page, me, "rpg7", RPG_AT.x, RPG_AT.y, 0);
  await run(page, `__scrim.setAim(${RPG_AT.aimX}, ${RPG_AT.aimY})`);
  await hold(page, 0.5);
  await pin(page, (RPG_AT.x + RPG_AT.aimX) / 2 - 1, RPG_AT.y + 0.5, 13);
  const booms = await events(page, "explode");
  const shots = await events(page, "shot");
  await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 1, { buttons: FIRE });
  await hold(page, 2 / 64);
  await snap(`${time}-rpg-launch`);
  await hold(page, 5 / 64);
  await snap(`${time}-rpg-flight`);
  await stepUntil(page, `(fx().events.explode || 0) > ${booms}`, 2);
  await hold(page, 2 / 64);
  await snap(`${time}-rpg-blast`);
  await hold(page, 0.35);
  await snap(`${time}-rpg-fireball`);
  await hold(page, 1.6);
  await snap(`${time}-rpg-after`);
  if ((await events(page, "explode")) <= booms) fail("the RPG's rocket should have gone off on the wall");
}

/** A volley of four 40 mm rounds lobbed onto the sand: the arcs mid-flight, the bursts. */
async function volley(page: Page, snap: (n: string) => Promise<void>, me: number, time: string): Promise<void> {
  await wieldAt(page, me, "m32", GL_AT.x, GL_AT.y, 0);
  await run(page, `__scrim.setAim(${GL_AT.aimX}, ${GL_AT.aimY})`);
  await hold(page, 0.4);
  await pin(page, (GL_AT.x + GL_AT.aimX) / 2, GL_AT.y - 1, 13);
  const booms = await events(page, "explode");
  // Four presses, a round each (its cycle is 0.375 s), aim nudged between them; the arcs caught after the third.
  for (let k = 0; k < 4; k++) {
    await run(page, `__scrim.setAim(${GL_AT.aimX + (k % 2) * 1.6 - 0.8}, ${GL_AT.aimY + (k - 1.5) * 1.2})`);
    const shots = await events(page, "shot");
    await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 1, { buttons: FIRE });
    if (k === 2) {
      await hold(page, 0.12);
      await snap(`${time}-gl-volley`);
      await hold(page, 0.24);
    } else await hold(page, k < 3 ? 0.36 : 0.3);
  }
  await stepUntil(page, `(fx().events.explode || 0) > ${booms + 1}`, 2);
  await hold(page, 2 / 64);
  await snap(`${time}-gl-bursts`);
  await stepUntil(page, `(fx().events.explode || 0) >= ${booms + 4}`, 2);
  await hold(page, 0.8);
  await snap(`${time}-gl-after`);
  if ((await events(page, "explode")) < booms + 4) fail("four 40 mm rounds should have burst");
}

/** Fired with the back to a wall (the blast thrown back at the shooter); a teammate behind the tube blown back. */
async function backblast(page: Page, snap: (n: string) => Promise<void>, me: number, mate: number): Promise<void> {
  await run(page, `(() => { Object.assign(__scrim.game.settings, { godMode: true }); __scrim.game.applySettings(); })()`);
  await wieldAt(page, me, "rpg7", WALL_AT.x, WALL_AT.y, 0);
  await run(page, `__scrim.setAim(${WALL_AT.x + 20}, ${WALL_AT.y})`);
  await hold(page, 0.5);
  await pin(page, WALL_AT.x + 2.5, WALL_AT.y, 7);
  const shots = await events(page, "shot");
  await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 1, { buttons: FIRE });
  await snap("backblast-wall-0");
  await hold(page, 4 / 64);
  await snap("backblast-wall-1");
  await hold(page, 0.4);
  await snap("backblast-wall-2");
  await hold(page, 2);
  // In the open, a teammate a step behind the tube.
  await wieldAt(page, me, "rpg7", RPG_AT.x + 1, RPG_AT.y + 4, 0);
  await run(page, `__scrim.teleport(${RPG_AT.x - 1}, ${RPG_AT.y + 4.1}, ${mate})`);
  await run(page, `__scrim.setAim(${RPG_AT.aimX + 5}, ${RPG_AT.y + 4})`);
  await hold(page, 0.5);
  await pin(page, RPG_AT.x + 0.5, RPG_AT.y + 4, 7);
  const again = await events(page, "shot");
  await stepUntil(page, `(fx().events.shot || 0) > ${again}`, 1, { buttons: FIRE });
  await snap("backblast-mate-0");
  await hold(page, 6 / 64);
  await snap("backblast-mate-1");
  await hold(page, 0.5);
  await snap("backblast-mate-2");
  await hold(page, 2);
}

/** The RPG fired at a wall 8 m off: it blows up on it; the tube empty after, the warhead back once reloaded. */
async function impact(page: Page, snap: (n: string) => Promise<void>, me: number): Promise<void> {
  // The low walls' corner at x 39, 8 m east.
  await wieldAt(page, me, "rpg7", 31, 13.5, 0);
  await run(page, `__scrim.setAim(39, 13.5)`);
  await hold(page, 0.4);
  await pin(page, 35, 13.5, 9);
  const booms = await events(page, "explode");
  const shots = await events(page, "shot");
  await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 1, { buttons: FIRE });
  await stepUntil(page, `(fx().events.explode || 0) > ${booms}`, 1);
  if ((await events(page, "explode")) <= booms) fail("the rocket should blow up on the wall 8 m off");
  await hold(page, 2 / 64);
  await snap("impact-8m-blast");
  await hold(page, 0.4);
  await snap("impact-8m-fire");
  await pin(page, 31.3, 13.5, 2.4);
  await run(page, `__scrim.debugStep(0.05)`);
  await snap("impact-empty-tube");
  await hold(page, 1 / 64, { buttons: 4 });
  await hold(page, 3.3);
  await snap("impact-reloaded");
}

/** The sandbox panel's Give group lists them (the Heavy family); the RPG given from it, in hand, on the HUD. */
async function givePanel(page: Page, snap: (n: string) => Promise<void>, me: number): Promise<void> {
  await hud(page, true);
  await run(page, `__scrim.camera(null)`);
  await wieldAt(page, me, "carbine", RPG_AT.x, RPG_AT.y, 0);
  await page.keyboard.press("F1");
  await run(page, `__scrim.debugStep(0.3)`);
  await run(page, `document.querySelector('[data-control="give-rpg7"]')?.scrollIntoView({ block: "center" })`);
  await run(page, `document.getAnimations().forEach((a) => { try { if (a.effect?.getTiming().iterations !== Infinity) a.finish(); } catch {} })`);
  await run(page, `__scrim.debugStep(0.05)`);
  await snap("give-panel");
  await page.click(`[data-control="give-rpg7"]`);
  await stepUntil(page, `__scrim.held()?.item === "rpg7" && __scrim.game.sim.soldier(${me}).drawTimer <= 0`, 3);
  if ((await run(page, `__scrim.held()?.item`)) !== "rpg7") fail("Give: the RPG-7 should be in hand");
  await page.keyboard.press("F1");
  await run(page, `__scrim.debugStep(0.3)`);
  await snap("give-rpg7-hud");
  await hud(page, false);
}

/** The RPG's reload (a third, two thirds, the end) and the M32's (the cylinder open, a round going in, shut). */
async function reloads(page: Page, snap: (n: string) => Promise<void>, me: number): Promise<void> {
  await wieldAt(page, me, "rpg7", RPG_AT.x, RPG_AT.y, 0);
  await run(page, `__scrim.game.sim.soldier(${me}).items.find((i) => i.def === "rpg7").mag = 0`);
  await run(page, `__scrim.setAim(${RPG_AT.aimX}, ${RPG_AT.aimY})`);
  await pin(page, RPG_AT.x + 0.3, RPG_AT.y, 2.6);
  await hold(page, 0.3);
  await snap("reload-rpg-empty");
  await hold(page, 1 / 64, { buttons: 4 });
  for (const [k, t] of [[1, 0.8], [2, 0.9], [3, 0.6], [4, 0.6]] as const) {
    await hold(page, t);
    await snap(`reload-rpg-${k}`);
  }
  await wieldAt(page, me, "m32", RPG_AT.x, RPG_AT.y, 0);
  await run(page, `__scrim.game.sim.soldier(${me}).items.find((i) => i.def === "m32").mag = 0`);
  await hold(page, 0.3);
  await hold(page, 1 / 64, { buttons: 4 });
  for (const [k, t] of [[1, 0.5], [2, 0.8], [3, 2.6]] as const) {
    await hold(page, t);
    await snap(`reload-m32-${k}`);
  }
}

/** The rocket and a 40 mm round close up in flight (the camera following them). */
async function closeUps(page: Page, snap: (n: string) => Promise<void>, me: number): Promise<void> {
  await wieldAt(page, me, "rpg7", RPG_AT.x, RPG_AT.y, 0);
  await run(page, `__scrim.setAim(${RPG_AT.aimX}, ${RPG_AT.aimY})`);
  await hold(page, 0.5);
  await pin(page, RPG_AT.x + 1.2, RPG_AT.y, 3);
  const shots = await events(page, "shot");
  await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 1, { buttons: FIRE });
  await hold(page, 1 / 64);
  const at = (await run(page, `(() => { const p = __scrim.ext.projectiles.flying()[0]; return p ? [p.x, p.y] : null; })()`)) as [number, number] | null;
  if (at) await pin(page, at[0] + 0.3, at[1], 2.6);
  await run(page, `__scrim.game.render()`);
  await snap("close-rocket-folded");
  await hold(page, 3 / 64);
  const at2 = (await run(page, `(() => { const p = __scrim.ext.projectiles.flying()[0]; return p ? [p.x, p.y] : null; })()`)) as [number, number] | null;
  if (at2) await pin(page, at2[0] - 0.4, at2[1], 3.2);
  await run(page, `__scrim.game.render()`);
  await snap("close-rocket");
  await hold(page, 2);
  await wieldAt(page, me, "m32", GL_AT.x, GL_AT.y, 0);
  await run(page, `__scrim.setAim(${GL_AT.aimX}, ${GL_AT.aimY})`);
  await hold(page, 0.4);
  const gl = await events(page, "shot");
  await stepUntil(page, `(fx().events.shot || 0) > ${gl}`, 1, { buttons: FIRE });
  await hold(page, 0.2);
  const r = (await run(page, `(() => { const p = __scrim.ext.projectiles.flying()[0]; return p ? [p.x, p.y] : null; })()`)) as [number, number] | null;
  if (r) await pin(page, r[0], r[1], 1.6);
  await run(page, `__scrim.game.render()`);
  await snap("close-40mm");
  await hold(page, 2);
}

export const LAUNCHERS_SCENARIOS: Scenarios = {
  async "arsenal-launchers"(page, snap) {
    const out = process.argv[3] ?? "/tmp/scrim-shots";
    const want = parts();
    const ids = await studio(page, "noon");
    await run(page, `(() => { Object.assign(__scrim.game.settings, { godMode: true, friendlyFire: false }); __scrim.game.applySettings(); })()`);
    const me = ids[0]!;
    // The player and a raider hold the two; a raider stands by as the teammate behind the tube.
    const row = [me, await recruit(page, 0, "Loader")];
    const mate = await recruit(page, 0, "Mate");
    await run(page, `__scrim.teleport(44, 6, ${ids[1]!})`);
    await run(page, `__scrim.teleport(46, 6, ${mate})`);
    await show(page, GUNS.map((gun, i): Display => ({ model: gun, x: colX(i) + 0.15, y: FLOOR_Y, yaw: 0, lying: true })));
    await run(page, `__scrim.debugStep(0.5)`);
    await warmUp(page);
    for (const time of (process.env.LAUNCH_TIMES ?? "noon,golden,night").split(",")) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      if (want.has("hand") || want.has("floor")) await handAndFloor(page, snap, row, time, out);
      if (want.has("rpg")) await rpgShot(page, snap, me, time);
      if (want.has("gl")) await volley(page, snap, me, time);
      await run(page, `__scrim.teleport(46, 7, ${row[1]!})`);
    }
    await run(page, `__scrim.timeOfDay("golden")`);
    if (want.has("backblast")) await backblast(page, snap, me, mate);
    if (want.has("impact")) await impact(page, snap, me);
    if (want.has("give")) await givePanel(page, snap, me);
    if (want.has("reload")) await reloads(page, snap, me);
    if (want.has("close")) await closeUps(page, snap, me);
    await hud(page, true);
    await show(page, null);
    await run(page, `__scrim.camera(null)`);
  },
};
