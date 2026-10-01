/**
 * arsenal-long (Phase 3: the snipers and the shotguns): the SSG 08, AWP, G3SG1, SCAR-20, Nova, XM1014, Sawed-Off
 * and MAG-7 — with today's Longshot and Scattergun beside them for scale — on Dust Yard's courtyard:
 *
 *   hand:    a row of raiders aiming east, one gun each (the real item in hand: `__scrim.arm`); close-ups at noon,
 *            golden hour and night, and a contact sheet per hour (`arsenal-long-<time>-hand.png` in the shot dir)
 *   floor:   the same guns lying on their side in a row below them (their rest pose), close-ups and a sheet
 *   fire:    the player firing each one down the courtyard: the flash, the tracers or the pellets' fan a tick
 *            later, the casing or hull in the air, the pump or bolt worked (golden hour and night)
 *   scope:   each sniper scoped at levels 1 and 2 (golden hour)
 *   reload:  each gun mid-reload, close up (the magazine out, a shell going in, the bolt or pump at the end)
 *
 * ARSENAL_LONG="hand,floor,fire,scope,reload" picks the parts, ARSENAL_TIMES="noon,night" the hours of the
 * hand and floor sheets, ARSENAL_LONG_GUNS="awp,nova" the guns. The noon heat haze (client/systems/sky.ts) is held
 * off, so a barrel's line reads straight (ARSENAL_HAZE=1 keeps it).
 */
import type { Page } from "playwright-core";
import { fail, run, viewport, type Scenario } from "./common";
import { drawn, look, show, studio, type Display } from "./looks-kit";
import { Sheet } from "./looks-sheet";
import { js, recruit, stats, warmUp } from "./soldier-kit";

/** Button bits (sim/command.ts BUTTON). */
const FIRE = 1;
const ALT = 2;
const RELOAD = 4;

const ALL = ["ssg08", "awp", "g3sg1", "scar20", "nova", "xm1014", "sawedoff", "mag7", "longshot", "scattergun"] as const;
const SNIPERS = new Set(["ssg08", "awp", "g3sg1", "scar20", "longshot"]);
const guns = (): string[] => (process.env.ARSENAL_LONG_GUNS ? process.env.ARSENAL_LONG_GUNS.split(",") : [...ALL]);
const parts = (): Set<string> => new Set((process.env.ARSENAL_LONG ?? "hand,floor,fire,scope,reload").split(","));

/** Columns along the courtyard's open south strip (far enough apart that a close-up shows one gun); the in-hand row, the floor row. */
const X0 = 13.5;
const DX = 2.6;
const HAND_Y = 21.3;
const FLOOR_Y = 19.9;
const colX = (i: number): number => X0 + i * DX;

/** Put `item` in soldier `id`'s hands at (x, y), facing `aim`, loaded (`__scrim.arm`: drawn, at rest). */
async function arm(page: Page, id: number, x: number, y: number, aim: number, item: string): Promise<void> {
  await run(page, `(() => { void __scrim.arm(${js(item)}, { reserve: 90 }, ${id}); const s = __scrim.game.sim.soldier(${id}); s.aim = ${aim}; __scrim.teleport(${x}, ${y}, ${id}); })()`);
}

/** Hold off the noon heat haze: the sky system's shimmer shocks dropped as it adds them (a studio's clean air). */
async function noHaze(page: Page): Promise<void> {
  await run(
    page,
    `(() => { const sky = __scrim.game.systems.find((s) => s.name === "sky"); const draw = sky.draw.bind(sky);
      sky.draw = (ctx, frame, out) => { const n = out.shocks.length; draw(ctx, frame, out); out.shocks.length = n; }; })()`,
  );
}

/** The middle of a still, `wm` × `hm` metres of a view `view` metres tall (CSS px), for the contact sheets. */
function middle(view: number, wm: number, hm: number): { x: number; y: number; w: number; h: number } {
  const { w, h } = viewport();
  const k = h / view;
  const cw = Math.min(w, Math.round(wm * k));
  const ch = Math.min(h, Math.round(hm * k));
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}

/** Where a gun's close-up looks: its middle (its grip sits ~0.3 m behind it), how tall the view is. */
const handView = (item: string): { dx: number; view: number } => (SNIPERS.has(item) || item === "nova" ? { dx: 0.55, view: 1.9 } : { dx: 0.45, view: 1.7 });
const floorView = (item: string): number => (item === "awp" || item === "longshot" || item === "ssg08" ? 1.35 : 1.15);

async function handAndFloor(page: Page, snap: (n: string) => Promise<void>, list: string[], out: string): Promise<void> {
  const times = (process.env.ARSENAL_TIMES ?? "noon,golden,night").split(",");
  const want = parts();
  for (const time of times) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    await look(page, colX((list.length - 1) / 2), (HAND_Y + FLOOR_Y) / 2, 15);
    await snap(`${time}-rows`);
    const hand = new Sheet(480, 336, 4);
    const floor = new Sheet(480, 336, 4);
    for (const [i, item] of list.entries()) {
      if (want.has("hand")) {
        const { dx, view } = handView(item);
        await look(page, colX(i) + dx, HAND_Y, view);
        await snap(`${time}-hand-${item}`);
        const c = middle(view, view * 1.3, view);
        await hand.cut(page, c.x, c.y, c.w, c.h);
      }
      if (want.has("floor")) {
        const view = floorView(item);
        await look(page, colX(i), FLOOR_Y, view);
        await snap(`${time}-floor-${item}`);
        const c = middle(view, view * 1.3, view);
        await floor.cut(page, c.x, c.y, c.w, c.h);
      }
    }
    if (want.has("hand")) await hand.write(`${out}/arsenal-long-${time}-hand.png`);
    if (want.has("floor")) await floor.write(`${out}/arsenal-long-${time}-floor.png`);
  }
}

/** Step tick by tick (64 fps) holding `cmd` until `cond` (page JS) or `max` seconds; render. */
async function stepUntil(page: Page, cond: string, max: number, cmd: Record<string, unknown> = {}): Promise<void> {
  await run(
    page,
    `(() => { const g = __scrim.game; const before = g.forced; g.forced = { ...before, ...${js(cmd)} }; let t = 0;
      try { while (t < ${max}) { g.advance(1 / 64, false); t += 1 / 64; if (${cond}) break; } } finally { g.forced = before; }
      g.render(); })()`,
  );
}

const shots = async (page: Page): Promise<number> => ((await run(page, `__scrim.ext.effects.stats().events.shot || 0`)) as number) ?? 0;

/** The player fires each gun down the courtyard: flash, rounds, casing, the action worked. */
async function fire(page: Page, snap: (n: string) => Promise<void>, list: string[]): Promise<void> {
  const me = (await run(page, `__scrim.game.localId`)) as number;
  for (const time of ["golden", "night"]) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    for (const item of list) {
      await arm(page, me, 24.5, 13.5, -0.2, item);
      const far = SNIPERS.has(item);
      await run(page, `__scrim.setAim(${far ? 36 : 31}, ${far ? 12.5 : 12})`);
      await stepUntil(page, "false", 0.3);
      await look(page, far ? 29.5 : 26.6, 13.1, far ? 8 : 5.5);
      const n = await shots(page);
      await stepUntil(page, `(__scrim.ext.effects.stats().events.shot || 0) > ${n}`, 1, { buttons: FIRE });
      await snap(`${time}-fire-${item}-flash`);
      await stepUntil(page, "false", 1 / 64);
      await snap(`${time}-fire-${item}-rounds`);
      await look(page, 24.9, 13.4, 1.8);
      await stepUntil(page, "false", 0.36);
      await snap(`${time}-fire-${item}-action`);
      await stepUntil(page, "false", 0.9);
    }
  }
}

/** Each sniper scoped at levels 1 and 2, the aim down the courtyard. */
async function scope(page: Page, snap: (n: string) => Promise<void>, list: string[]): Promise<void> {
  const me = (await run(page, `__scrim.game.localId`)) as number;
  await run(page, `__scrim.timeOfDay("golden")`);
  await run(page, `__scrim.camera(null)`);
  for (const item of list.filter((g) => SNIPERS.has(g))) {
    await arm(page, me, 24.5, 13.5, -0.2, item);
    await run(page, `__scrim.setAim(38, 11)`);
    await stepUntil(page, "false", 0.3);
    for (const level of [1, 2]) {
      await stepUntil(page, "false", 1 / 32, { buttons: ALT });
      await stepUntil(page, "false", 1.2);
      const got = (await run(page, `__scrim.game.sim.soldier(${me}).scope`)) as number;
      if (got !== level) fail(`${item}: scope level ${got}, wanted ${level}`);
      await snap(`scope-${item}-${level}`);
    }
    await stepUntil(page, "false", 1 / 32, { buttons: ALT });
    await stepUntil(page, "false", 0.5);
  }
}

/** Each gun mid-reload, close up: the magazine out (or a shell going in), then the bolt, handle or pump at its end. */
async function reload(page: Page, snap: (n: string) => Promise<void>, list: string[]): Promise<void> {
  const me = (await run(page, `__scrim.game.localId`)) as number;
  await run(page, `__scrim.timeOfDay("noon")`);
  for (const item of list) {
    await arm(page, me, 24.5, 13.5, -0.2, item);
    await run(page, `(() => { const it = __scrim.held(); it.instance.mag = 1; })()`);
    await run(page, `__scrim.setAim(31, 12)`);
    await stepUntil(page, "false", 0.3);
    await look(page, 24.9, 13.4, 1.8);
    await stepUntil(page, "false", 1 / 32, { buttons: RELOAD });
    const stages = `__scrim.game.sim.soldier(${me}).reloadStage`;
    await stepUntil(page, `${stages} === "magOut" || ${stages} === "shell"`, 2);
    await stepUntil(page, "false", 0.35);
    await snap(`reload-${item}-mid`);
    await stepUntil(page, `${stages} === "bolt"`, 5);
    await stepUntil(page, "false", 0.12);
    await snap(`reload-${item}-end`);
    await stepUntil(page, `${stages} === "idle"`, 3);
  }
}

export const arsenalLong: Scenario = async (page, snap) => {
  const list = guns();
  const want = parts();
  const out = process.argv[3] ?? "/tmp/scrim-shots";
  const ids = await studio(page, "noon");
  if (!process.env.ARSENAL_HAZE) await noHaze(page);
  await run(page, `(() => { Object.assign(__scrim.game.settings, { godMode: true }); __scrim.game.applySettings(); })()`);
  const raiders = [ids[0]!];
  while (raiders.length < list.length + 1) raiders.push(await recruit(page, 0, `L${raiders.length}`));
  // The player stands aside; a raider per gun in the row.
  await arm(page, ids[0]!, 24.5, 13.5, -0.2, list[0]!);
  const viper = ids[1]!;
  await run(page, `__scrim.teleport(44, 6, ${viper})`);
  for (const [i, item] of list.entries()) {
    await arm(page, raiders[i + 1]!, colX(i), HAND_Y, 0, item);
    await run(page, `(() => { const sim = __scrim.game.sim; if (sim.setSkin) sim.setSkin(${raiders[i + 1]}, 0); })()`);
  }
  const floor: Display[] = list.map((item, i) => ({ model: item, x: colX(i) + 0.1, y: FLOOR_Y, yaw: 0, lying: true }));
  await show(page, floor);
  await run(page, `__scrim.setAim(${colX(list.length) + 20}, ${HAND_Y})`);
  await run(page, `__scrim.debugStep(0.8)`);
  await warmUp(page);
  if (want.has("hand") || want.has("floor")) await handAndFloor(page, snap, list, out);
  if ((await drawn(page, "floor")) !== list.length) fail("every gun on the floor should be drawn");
  await stats(page, "arsenal-long", list.length);
  if (want.has("fire")) await fire(page, snap, list);
  if (want.has("scope")) await scope(page, snap, list);
  if (want.has("reload")) await reload(page, snap, list);
  await run(page, `__scrim.camera(null)`);
};
