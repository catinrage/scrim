/**
 * The heavy guns (Phase 3, docs/ROADMAP.md): the M249, the Negev and the M134 of sim/content/arsenal/heavy.ts on
 * Dust Yard's courtyard at noon, golden hour and night.
 *
 *   hand:    three raiders aiming east, one gun each (the minigunner with the ammo pack on his back and the chute to
 *            the gun); a close-up each and a contact sheet
 *   floor:   the three lying on their side; a close-up each and a sheet
 *   detail:  each lying at 2.5× life size — and the minigun spinning and hot, the machine guns' feed covers up
 *   fire:    the player fires each across the courtyard: the M249's and the Negev's bursts (the flash, tracers, brass
 *            and links), the minigun spun up and firing (the stream of tracers, the brass pouring out), then the
 *            brass on the paving
 *   spin:    the minigun spinning on Alt (two frames a tick apart: the barrels turn), then after five seconds of
 *            fire (the barrels glowing), overheated (locked, smoking), and cooling
 *   reload:  each gun's belt reload caught with its feed cover up and its box off, and with a fresh box on
 *   give:    the sandbox panel's Give group lists them (F1)
 *
 * Stills `<time>-hand-<gun>`, `<time>-floor-<gun>`, `<time>-detail-<gun>`, `<time>-fire-<gun>`, `spin-*`, `hot-*`,
 * `reload-*`, `give-*`, and the sheets `arsenal-heavy-<time>-{hand,floor,fire}.png`, `arsenal-heavy-minigun.png` in
 * the shot directory. HEAVY_TIMES="noon,night" picks the hours, HEAVY_PARTS="hand,floor" the parts (all by default).
 */
import type { Page } from "playwright-core";
import { HEAVY } from "../../src/sim/content/arsenal/heavy";
import { fail, run, viewport, type Scenario } from "./common";
import { ALT, FIRE, fireShots, hold, pin, RELOAD, stats as fxStats, stepUntil } from "./effects-kit";
import { drawn, hud, look, show, studio, type Display } from "./looks-kit";
import { Sheet } from "./looks-sheet";
import { js, recruit, stats, warmUp } from "./soldier-kit";

const GUNS = HEAVY.map((d) => d.id);
/** Columns along the courtyard's paving (wide: a minigun is a metre long), the in-hand row and the floor row. */
const X0 = 27.4;
const DX = 1.9;
const HAND_Y = 19.9;
const FLOOR_Y = 21.4;
/** Where the player fires from, and at what (the courtyard's east side, a wall ahead). */
const RANGE = { x: 24.2, y: 13.5, aimX: 34, aimY: 13.5 } as const;

const colX = (i: number): number => X0 + i * DX;
const parts = (): Set<string> => new Set((process.env.HEAVY_PARTS ?? "hand,floor,detail,fire,spin,reload,give").split(","));

/** The middle of a still, `wm` × `hm` metres of a view `view` metres tall (CSS px), for the contact sheets. */
function middle(view: number, wm: number, hm: number): { x: number; y: number; w: number; h: number } {
  const { w, h } = viewport();
  const k = h / view;
  const cw = Math.min(w, Math.round(wm * k));
  const ch = Math.min(h, Math.round(hm * k));
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}

/**
 * Put `item` in soldier `id`'s hands, drawn and loaded, at (x, y) aiming `aim` — and nothing else of the family
 * carried (a minigun carried is worn: its ammo pack on the back of whoever holds a machine gun would confuse the still).
 */
async function wieldAt(page: Page, id: number, item: string, x: number, y: number, aim: number): Promise<void> {
  await run(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${id}); s.items = s.items.filter((it) => !${js(GUNS)}.includes(it.def) || it.def === ${js(item)});
      __scrim.arm(${js(item)}, { reserve: 600 }, ${id}); s.aim = ${aim}; __scrim.teleport(${x}, ${y}, ${id}); })()`,
  );
}

/** Three raiders in a row, one gun each (the player first); returns their ids. */
async function lineUp(page: Page, ids: number[]): Promise<number[]> {
  const row = [ids[0]!];
  while (row.length < GUNS.length) row.push(await recruit(page, 0, `R${row.length}`));
  await run(page, `__scrim.teleport(44, 6, ${ids[1]!})`);
  for (const [i, id] of row.entries()) await wieldAt(page, id, GUNS[i]!, colX(i), HAND_Y, 0);
  return row;
}

/** Close-ups in hand and on the floor at the hour already set, with their contact sheets. */
async function handAndFloor(page: Page, snap: (n: string) => Promise<void>, time: string, out: string): Promise<void> {
  const want = parts();
  await look(page, colX(1), (HAND_Y + FLOOR_Y) / 2, 7);
  await snap(`${time}-play`);
  const hand = new Sheet(480, 380, 3);
  const floor = new Sheet(560, 330, 3);
  for (const [i, gun] of GUNS.entries()) {
    if (want.has("hand")) {
      const hv = 2.2;
      await look(page, colX(i) + 0.55, HAND_Y, hv);
      await snap(`${time}-hand-${gun}`);
      const c = middle(hv, hv * 1.3, hv);
      await hand.cut(page, c.x, c.y, c.w, c.h);
    }
    if (want.has("floor")) {
      const fv = 1.3;
      await look(page, colX(i) + 0.2, FLOOR_Y, fv);
      await snap(`${time}-floor-${gun}`);
      const c = middle(fv, fv * 1.45, fv);
      await floor.cut(page, c.x, c.y, c.w, c.h);
    }
  }
  if (want.has("hand")) await hand.write(`${out}/arsenal-heavy-${time}-hand.png`);
  if (want.has("floor")) await floor.write(`${out}/arsenal-heavy-${time}-floor.png`);
}

/** Each gun lying at 2.5× life size: as it lies, then the minigun spinning and hot, the machine guns' covers up. */
async function details(page: Page, snap: (n: string) => Promise<void>, time: string, out: string): Promise<void> {
  const sheet = new Sheet(640, 300, 2);
  const at = { x: colX(1), y: FLOOR_Y } as const;
  const shows: [string, Display][] = [];
  for (const gun of GUNS) shows.push([gun, { model: gun, x: at.x, y: at.y, yaw: 0, lying: true, scale: 2.5 }]);
  shows.push(["m134-hot", { model: "m134", x: at.x, y: at.y, yaw: 0, lying: true, scale: 2.5, anim: [0, 0, 0.5, 0.85] }]);
  shows.push(["m249-open", { model: "m249", x: at.x, y: at.y, yaw: 0, lying: true, scale: 2.5, anim: [1, 0, 0, 0] }]);
  shows.push(["m134-pack", { model: "m134-pack", x: at.x, y: at.y, yaw: 0.6, scale: 2.5 }]);
  for (const [name, d] of shows) {
    await show(page, [d]);
    await look(page, at.x, at.y, 1.6);
    await snap(`${time}-detail-${name}`);
    const c = middle(1.6, 3.0, 1.4);
    await sheet.cut(page, c.x, c.y, c.w, c.h);
  }
  await sheet.write(`${out}/arsenal-heavy-${time}-detail.png`);
  await show(page, floorDisplays());
  await run(page, `__scrim.debugStep(0.05)`);
}

const floorDisplays = (): Display[] => GUNS.map((model, i): Display => ({ model, x: colX(i) + 0.2, y: FLOOR_Y, yaw: 0, lying: true }));

/** The player fires each across the courtyard: mid-burst (flash, tracers, brass, links), then the brass on the paving. */
async function firing(page: Page, snap: (n: string) => Promise<void>, time: string, out: string, me: number): Promise<void> {
  const sheet = new Sheet(480, 336, 3);
  await run(page, `__scrim.setAim(${RANGE.aimX}, ${RANGE.aimY})`);
  for (const gun of GUNS) {
    await wieldAt(page, me, gun, RANGE.x, RANGE.y, 0);
    await hold(page, 0.4);
    const minigun = gun === "m134";
    // The minigun spun up first (Alt), then fired; the machine guns fire a burst.
    if (minigun) await hold(page, 0.8, { buttons: ALT });
    await pin(page, RANGE.x + 2.2, RANGE.y + 0.3, 5);
    // A burst, stopped on a round (its flash lasts 60 ms): the minigun's every tick.
    if (minigun) await hold(page, 0.6, { buttons: FIRE | ALT });
    else await fireShots(page, 6);
    await snap(`${time}-fire-${gun}`);
    const c = middle(5, 5 * 1.3, 5);
    await sheet.cut(page, c.x, c.y, c.w, c.h);
    await hold(page, 1 / 64, { buttons: FIRE | (minigun ? ALT : 0) });
    await snap(`${time}-fire-${gun}-tick`);
    await hold(page, 1.4);
    await pin(page, RANGE.x + 0.4, RANGE.y + 0.6, 2.6);
    await snap(`${time}-brass-${gun}`);
  }
  await sheet.write(`${out}/arsenal-heavy-${time}-fire.png`);
  const s = await fxStats(page);
  console.log(`[heavy] firing at ${time}: ${js(s.events)}`);
  if ((s.events.shot ?? 0) < 20) fail(`firing at ${time}: only ${s.events.shot ?? 0} shots`);
}

/** The minigun: spinning on Alt, hot after five seconds of fire, overheated and smoking, cooling. */
async function minigun(page: Page, snap: (n: string) => Promise<void>, out: string, me: number): Promise<void> {
  const sheet = new Sheet(480, 336, 3);
  const cut = async (): Promise<void> => {
    const c = middle(2.4, 2.4 * 1.3, 2.4);
    await sheet.cut(page, c.x, c.y, c.w, c.h);
  };
  await wieldAt(page, me, "m134", RANGE.x, RANGE.y, 0);
  await run(page, `__scrim.setAim(${RANGE.aimX}, ${RANGE.aimY})`);
  await hold(page, 0.5);
  await pin(page, RANGE.x + 0.45, RANGE.y + 0.1, 2.4);
  // Spinning up on Alt: the barrels turn (two frames, a tick apart).
  await hold(page, 0.35, { buttons: ALT });
  await snap("spin-up");
  await cut();
  await hold(page, 0.6, { buttons: ALT });
  await snap("spin-full");
  await hold(page, 1 / 64, { buttons: ALT });
  await snap("spin-full-tick");
  // Five seconds of fire: the barrels glow.
  await hold(page, 5, { buttons: FIRE | ALT });
  const heat = (await run(page, `__scrim.held().instance.heat`)) as number;
  console.log(`[heavy] minigun heat after 5 s of fire: ${heat.toFixed(2)}`);
  if (heat < 0.6) fail(`the minigun should be hot after 5 s of fire (heat ${heat})`);
  await snap("hot-firing");
  await cut();
  // On until it locks: overheated, the steam and smoke, the barrels still turning.
  const locked = await stepUntil(page, `__scrim.held().instance.locked`, 4, { buttons: FIRE | ALT });
  if (!((await run(page, `__scrim.held().instance.locked`)) as boolean)) fail(`the minigun should overheat (${locked.toFixed(2)} s more)`);
  await hold(page, 0.3, { buttons: FIRE | ALT });
  await snap("hot-overheated");
  await cut();
  await hold(page, 1.0);
  await snap("hot-cooling");
  await cut();
  await pin(page, RANGE.x + 0.45, RANGE.y + 0.1, 5);
  await snap("hot-cooling-wide");
  await hold(page, 2.5);
  await snap("hot-cooled");
  await sheet.write(`${out}/arsenal-heavy-minigun.png`);
}

/** Each gun's belt reload (at noon, close): the cover up and the box off, then a fresh box on. */
async function reloads(page: Page, snap: (n: string) => Promise<void>, out: string, me: number): Promise<void> {
  const sheet = new Sheet(420, 360, 3);
  await run(page, `__scrim.timeOfDay("noon")`);
  for (const gun of GUNS) {
    const def = HEAVY.find((d) => d.id === gun)!;
    const time = def.ammo!.reload.kind === "mag" ? def.ammo!.reload.time : 5;
    await wieldAt(page, me, gun, RANGE.x, RANGE.y, 0);
    await run(page, `(() => { const it = __scrim.held().instance; it.mag = Math.max(0, it.mag - 20); })()`);
    await hold(page, 0.3);
    await pin(page, RANGE.x + 0.3, RANGE.y + 0.05, 1.5);
    await hold(page, 1 / 64, { buttons: RELOAD });
    await hold(page, time * 0.26);
    await snap(`reload-${gun}-open`);
    const c = middle(1.5, 1.5, 1.5 * 0.86);
    await sheet.cut(page, c.x, c.y, c.w, c.h);
    await hold(page, time * 0.36);
    await snap(`reload-${gun}-belt`);
    await hold(page, time * 0.45);
  }
  await sheet.write(`${out}/arsenal-heavy-reload.png`);
}

/** The sandbox panel's Give group lists the heavies; the minigun given from it, in hand. */
async function givePanel(page: Page, snap: (n: string) => Promise<void>, me: number): Promise<void> {
  await hud(page, true);
  await run(page, `__scrim.camera(null)`);
  await wieldAt(page, me, "carbine", RANGE.x, RANGE.y, 0);
  await page.keyboard.press("F1");
  await run(page, `__scrim.debugStep(0.3)`);
  await run(page, `document.querySelector('[data-ui="give"]')?.scrollIntoView({ block: "end" })`);
  await run(page, `document.getAnimations().forEach((a) => { try { if (a.effect?.getTiming().iterations !== Infinity) a.finish(); } catch {} })`);
  await run(page, `__scrim.debugStep(0.05)`);
  await snap("give-panel");
  await page.click(`[data-ui="give"] [data-control="give-m134"]`);
  await stepUntil(page, `__scrim.held()?.item === "m134" && __scrim.game.sim.soldier(${me}).drawTimer <= 0`, 3);
  await run(page, `__scrim.debugStep(0.3)`);
  if ((await run(page, `__scrim.held()?.item`)) !== "m134") fail("Give: the M134 should be in hand");
  await snap("give-m134");
  await page.keyboard.press("F1");
  await run(page, `__scrim.debugStep(0.2)`);
  await hud(page, false);
}

export const arsenalHeavy: Scenario = async (page, snap) => {
  const out = process.argv[3] ?? "/tmp/scrim-shots";
  const want = parts();
  const ids = await studio(page, "noon");
  await run(page, `(() => { Object.assign(__scrim.game.settings, { godMode: true }); __scrim.game.applySettings(); })()`);
  const row = await lineUp(page, ids);
  await show(page, floorDisplays());
  await run(page, `__scrim.setAim(${colX(GUNS.length) + 20}, ${HAND_Y})`);
  await run(page, `__scrim.debugStep(0.8)`);
  await warmUp(page);
  const me = ids[0]!;
  for (const time of (process.env.HEAVY_TIMES ?? "noon,golden,night").split(",")) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    if (want.has("hand") || want.has("floor")) {
      await wieldAt(page, me, GUNS[0]!, colX(0), HAND_Y, 0);
      for (const [i, id] of row.entries()) await wieldAt(page, id, GUNS[i]!, colX(i), HAND_Y, 0);
      await run(page, `__scrim.setAim(${colX(GUNS.length) + 20}, ${HAND_Y})`);
      await run(page, `__scrim.debugStep(0.3)`);
      await handAndFloor(page, snap, time, out);
    }
    if (want.has("detail")) await details(page, snap, time, out);
    if (want.has("fire")) await firing(page, snap, time, out, me);
  }
  if (want.has("spin")) await minigun(page, snap, out, me);
  if (want.has("reload")) await reloads(page, snap, out, me);
  if (want.has("give")) await givePanel(page, snap, me);
  if ((await drawn(page, "floor")) !== GUNS.length) fail("every heavy gun on the floor should be drawn");
  await stats(page, "arsenal-heavy", GUNS.length);
  await run(page, `__scrim.camera(null)`);
};
