/**
 * The SMGs (Phase 3, docs/ROADMAP.md): the seven of sim/content/arsenal/smgs.ts
 * on Dust Yard's courtyard at noon, golden hour and night.
 *
 *   in hand:  two rows aiming east, each column one SMG — the raiders above, the task force below
 *   on floor: the seven lying on their side (their rest pose), a row under them on the paving (the sand's ripples
 *             and the noon shimmer would bend them)
 *   reload:   each with its magazine out, in the off hand (the well empty, the rest of the gun as it is)
 *   firing:   the player fires a burst of each across the courtyard (golden hour, night): the flash, the
 *             tracers, then the brass on the paving
 *
 * Stills: `<time>-play`, `<time>-hand-<id>`, `<time>-floor-<id>`, `reload-<id>`, `fire-<time>-<id>`,
 * `brass-<time>-<id>`, and contact sheets in the shot directory: `smgs-<time>-hand.png`, `smgs-<time>-floor.png`,
 * `smgs-reload.png`, `smgs-fire-<time>.png`. SMG_TIMES="noon,night" picks the hours of the lineup, SMG_FIRE="golden"
 * the hours of the firing ("" none), SMG_RELOAD=0 skips the reloads, SMG_FLOOR_VIEW (m, 0.95) frames the floor close-ups.
 */
import type { Page } from "playwright-core";
import { SMGS } from "../../src/sim/content/arsenal/smgs";
import { fail, run, viewport, type Scenario } from "./common";
import { FIRE, fireShots, hold, stats as fxStats } from "./effects-kit";
import { drawn, look, show, studio, type Display } from "./looks-kit";
import { Sheet } from "./looks-sheet";
import { js, recruit, stats, warmUp } from "./soldier-kit";

const GUNS = SMGS.map((d) => d.id);
/** Columns along the courtyard, the in-hand rows (raiders, task force), the floor row. */
const X0 = 27.3;
const DX = 1.5;
const HAND = [19.6, 20.6] as const;
const FLOOR = 21.45;
/** Where the player fires from (the courtyard's east side, a wall ahead; each gun a step along, so its brass lies on its own) and at. */
const SHOOT = { x: 24.2, y: 13.5, dx: 0.45, aimX: 34, aimY: 13.5 } as const;

const colX = (i: number): number => X0 + i * DX;

/** The middle of a still, `wm` × `hm` metres of a view `view` metres tall (CSS px), for the contact sheets. */
function middle(view: number, wm: number, hm: number): { x: number; y: number; w: number; h: number } {
  const { w, h } = viewport();
  const k = h / view;
  const cw = Math.min(w, Math.round(wm * k));
  const ch = Math.min(h, Math.round(hm * k));
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}

/** Soldier `id` at (x, y) facing east with a fresh `gun` in hand, drawn. */
async function hand(page: Page, id: number, x: number, y: number, gun: string): Promise<void> {
  await run(page, `(() => { __scrim.arm(${js(gun)}, { reserve: 90 }, ${id}); const s = __scrim.game.sim.soldier(${id}); s.drawTimer = 0; s.aim = 0; __scrim.teleport(${x}, ${y}, ${id}); })()`);
}

/** Seven raiders and seven of the task force, a column per gun; returns their ids by row. */
async function lineUp(page: Page, ids: number[]): Promise<number[][]> {
  const teams = new Map((await run(page, `__scrim.game.sim.state.soldiers.map((s) => [s.id, s.team])`)) as [number, number][]);
  const rows: number[][] = [[ids[0]!], ids.filter((id) => teams.get(id) === 1).slice(0, 1)];
  while (rows[0]!.length < GUNS.length) rows[0]!.push(await recruit(page, 0, `R${rows[0]!.length}`));
  while (rows[1]!.length < GUNS.length) rows[1]!.push(await recruit(page, 1, `T${rows[1]!.length}`));
  for (const [r, row] of rows.entries()) for (const [i, id] of row.entries()) await hand(page, id, colX(i), HAND[r]!, GUNS[i]!);
  return rows;
}

const floorDisplays = (): Display[] => GUNS.map((model, i) => ({ model, x: colX(i) + 0.05, y: FLOOR, yaw: 0, lying: true }));

async function lineupStills(page: Page, snap: (n: string) => Promise<void>, out: string, time: string): Promise<void> {
  await run(page, `__scrim.timeOfDay(${js(time)})`);
  await look(page, colX(3), 21.2, 15);
  await snap(`${time}-play`);
  const handSheet = new Sheet(330, 540, 7);
  const floorSheet = new Sheet(420, 300, 4);
  for (const [i, gun] of GUNS.entries()) {
    const hv = 1.9;
    await look(page, colX(i) + 0.3, (HAND[0] + HAND[1]) / 2, hv);
    await snap(`${time}-hand-${gun}`);
    const hc = middle(hv, hv * 0.6, hv);
    await handSheet.cut(page, hc.x, hc.y, hc.w, hc.h);
    const fv = Number(process.env.SMG_FLOOR_VIEW ?? 0.95);
    await look(page, colX(i) + 0.08, FLOOR, fv);
    await snap(`${time}-floor-${gun}`);
    const fc = middle(fv, fv * 1.4, fv);
    await floorSheet.cut(page, fc.x, fc.y, fc.w, fc.h);
  }
  await handSheet.write(`${out}/smgs-${time}-hand.png`);
  await floorSheet.write(`${out}/smgs-${time}-floor.png`);
}

/** Soldier `id` presses `button` for a tick (the player through its command, a bot as a puppet). */
async function press(page: Page, id: number, button: string): Promise<void> {
  await run(
    page,
    `(() => { const g = __scrim.game; const b = __scrim.BUTTON[${js(button)}]; const tick = 1.5 / 64;
      if (${id} === g.localId) { __scrim.debugStep(tick, 64, { buttons: b }); return; }
      g.puppets.set(${id}, { buttons: b }); __scrim.debugStep(tick); g.puppets.delete(${id}); })()`,
  );
}

/** Each gun's reload caught with its magazine out, the raiders' row. */
async function reloadStills(page: Page, snap: (n: string) => Promise<void>, out: string, row: number[]): Promise<void> {
  const sheet = new Sheet(420, 360, 4);
  for (const [i, gun] of GUNS.entries()) {
    const id = row[i]!;
    const reload = SMGS[i]!.ammo!.reload;
    const time = reload.kind === "mag" ? reload.time : 2;
    // Two rounds short, then R: the pose at 60 % of the reload (the old magazine gone, the new one going in).
    await run(page, `(() => { const it = __scrim.held(${id}).instance; it.mag = Math.max(0, it.mag - 2); })()`);
    await press(page, id, "Reload");
    await run(page, `__scrim.debugStep(${(time * 0.6).toFixed(3)})`);
    await look(page, colX(i) + 0.3, HAND[0], 1.9);
    await snap(`reload-${gun}`);
    const c = middle(1.9, 1.9, 1.9 * 0.86);
    await sheet.cut(page, c.x, c.y, c.w, c.h);
    await run(page, `__scrim.debugStep(${(time * 0.5).toFixed(3)})`);
  }
  await sheet.write(`${out}/smgs-reload.png`);
}

/** The player fires a burst of each gun across the courtyard: the flash and the tracers mid-burst, then the brass. */
async function firingStills(page: Page, snap: (n: string) => Promise<void>, out: string, time: string, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay(${js(time)})`);
  const sheet = new Sheet(480, 270, 4);
  for (const [i, gun] of GUNS.entries()) {
    const x = SHOOT.x + i * SHOOT.dx;
    await run(page, `(() => { __scrim.arm(${js(gun)}, { reserve: 90 }, ${me}); const s = __scrim.game.sim.soldier(${me}); s.drawTimer = 0; __scrim.teleport(${x}, ${SHOOT.y}, ${me}); })()`);
    await run(page, `__scrim.setAim(${SHOOT.aimX}, ${SHOOT.aimY})`);
    await hold(page, 0.4);
    await look(page, x + 1.9, SHOOT.y + 0.25, 4.2);
    await fireShots(page, 4);
    await hold(page, 1 / 64, { buttons: FIRE });
    await snap(`fire-${time}-${gun}`);
    await sheet.cut(page, 0, 0, viewport().w, viewport().h);
    await hold(page, 0.6);
    await look(page, x + 0.35, SHOOT.y + 0.75, 2.2);
    await snap(`brass-${time}-${gun}`);
  }
  await sheet.write(`${out}/smgs-fire-${time}.png`);
  const s = await fxStats(page);
  console.log(`[smgs] firing at ${time}: ${js(s.events)}`);
  if ((s.events.shot ?? 0) < GUNS.length * 4) fail(`firing at ${time}: only ${s.events.shot ?? 0} shots`);
}

export const arsenalSmgs: Scenario = async (page, snap) => {
  const ids = await studio(page, "noon");
  await run(page, `(() => { Object.assign(__scrim.game.settings, { godMode: true }); __scrim.game.applySettings(); })()`);
  const rows = await lineUp(page, ids);
  await show(page, floorDisplays());
  await run(page, `__scrim.setAim(${colX(GUNS.length) + 20}, ${(HAND[0] + HAND[1]) / 2})`);
  await run(page, `__scrim.debugStep(0.8)`);
  await warmUp(page);
  const out = process.argv[3] ?? "/tmp/scrim-shots";
  for (const time of (process.env.SMG_TIMES ?? "noon,golden,night").split(",").filter(Boolean)) await lineupStills(page, snap, out, time);
  if ((await drawn(page, "floor")) !== GUNS.length) fail("every SMG on the floor should be drawn");
  await stats(page, "smgs", GUNS.length * 2);
  if (process.env.SMG_RELOAD !== "0") {
    await run(page, `__scrim.timeOfDay("noon")`);
    await reloadStills(page, snap, out, rows[0]!);
  }
  for (const time of (process.env.SMG_FIRE ?? "golden,night").split(",").filter(Boolean)) await firingStills(page, snap, out, time, ids[0]!);
  await run(page, `__scrim.camera(null)`);
};
