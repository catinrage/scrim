/**
 * The buildings' scenario (docs/plan/milestones/buildings.md), on Dust Yard:
 *
 * - `buildings`: the build menu open over the play with a plan's ghost green beside it; a tent's site half built by
 *   a kneeling builder, and a plan held up too close to it, red; the Floodlight Tower by night in the grenade yard —
 *   its beam, the shadows the walls and crates throw down it, the frame's cost with it on — and by day, close; the
 *   Supply Depot as it hands out, and wrecked, burning; the Med Tent under its canvas, and by night with the player
 *   inside, the cloth seen through.
 *   Then the hands, with the page's real mouse and keys and no still: the menu opened, a plan picked, turned, another
 *   clicked, a site laid and built on.
 *   `BUILDINGS_ONLY` (comma-separated: menu, site, flood-night, flood-day, depot, wreck, tent, tent-in, hands)
 *   runs a part of it.
 *
 * The page is Dust Yard's: the player is a raider (team 0).
 */
import type { Page } from "playwright-core";
import { fail, run, viewport, warmUp, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

const FIRE = 1;
/** Open sand in the courtyard, between the arcade and the paved square. */
const COURT = { x: 24.5, y: 12.5 } as const;
/** Open sand in the courtyard's south-west, in the afternoon sun: nothing over it, no palm near. */
const SUNNY = { x: 17.5, y: 15.5 } as const;
/** The hour of the day stills: the afternoon, the sun still high enough that the courtyard is lit. */
const AFTERNOON = 15.5;
/** The grenade yard (south-east): walls, crate stacks and low walls on sand. Its west gate, and its middle. */
const YARD = { x: 47.5, y: 39.5, mid: { x: 54.8, y: 40.2 } } as const;

/** Step `seconds` tick by tick with the local player's command forced (null: none), then render. */
const hold = (page: Page, seconds: number, cmd: Record<string, unknown> | null = null): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; const before = g.forced; ${cmd ? `g.forced = { ...before, ...${js(cmd)} };` : ""} try { for (let t = 0; t < ${seconds} - 1e-9; t += 1 / 64) g.advance(1 / 64, false); } finally { g.forced = before; } g.render(); })()`);

/** A still yard: no bots, the player unhurt, nothing built, no plan, the hour. */
async function still(page: Page, time: string | number, settings: Record<string, unknown> = {}): Promise<void> {
  await run(
    page,
    `(() => { const g = __scrim.game; g.restart(); for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); g.puppets.clear(); Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: false, infiniteAmmo: false, moonlight: 1, ...${js(settings)} }); g.applySettings(); __scrim.timeOfDay(${js(time)}); __scrim.ext.build.clear(); __scrim.ext.build.menu(false); __scrim.ext.build.plan(null); __scrim.camera(null); __scrim.setAim(null); })()`,
  );
}

/** A soldier of `team` standing at (x, y) facing `aim`: its id. */
const stand = (page: Page, name: string, team: number, x: number, y: number, aim: number): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; const s = g.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true, x: ${x}, y: ${y}, aim: ${aim} }); g.puppets.set(s.id, { aimAngle: ${aim}, aimDist: 4 }); return s.id; })()`);

const place = (page: Page, def: string, x: number, y: number, turn = 0, progress = 1): Promise<unknown> => run(page, `__scrim.ext.build.place(${js(def)}, ${x}, ${y}, ${turn}, ${progress})`);
const buildings = async (page: Page): Promise<{ id: number; def: string; progress: number; hp: number; work: Record<string, number | boolean>[] }[]> => JSON.parse((await run(page, "JSON.stringify(__scrim.ext.build.list())")) as string);

async function menu(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "golden");
  await run(page, `__scrim.teleport(${COURT.x}, ${COURT.y})`);
  await run(page, `__scrim.arm("builder-kit")`);
  // A depot of the player's own stands already: its row reads 1 / 1.
  await place(page, "supply-depot", COURT.x - 2, COURT.y + 3.5);
  await run(page, `__scrim.setAim(${COURT.x + 3.4}, ${COURT.y + 0.9})`);
  await hold(page, 0.4);
  await run(page, `__scrim.ext.build.plan("floodlight", 1)`);
  await hold(page, 0.3);
  await run(page, `__scrim.ext.build.menu(true, 0)`);
  await hold(page, 0.2);
  await page.waitForTimeout(500);
  await warmUp(page);
  await snap("system-menu-ghost");
  await run(page, `__scrim.ext.build.menu(false)`);
}

async function site(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, 16);
  // A friend with a kit puts the tent's site down and builds on it.
  const builder = (await stand(page, "Builder", 0, 26.3, 12.5, 0)) as number;
  await run(page, `__scrim.arm("builder-kit", null, ${builder})`);
  // The tent's index in BUILDINGS (a plan's `def`): held up for a moment to read it.
  const def = (await run(page, `(__scrim.ext.build.plan("med-tent"), __scrim.ext.build.state().def)`)) as number;
  await run(page, `__scrim.ext.build.plan(null)`);
  await run(page, `__scrim.game.puppets.set(${builder}, { aimAngle: 0, aimDist: 2.7, buttons: ${FIRE}, build: { def: ${def}, turn: 0 } })`);
  // The player stands south of it, a depot's plan held up against its side.
  await run(page, `__scrim.teleport(29.5, 16.2)`);
  await run(page, `__scrim.arm("builder-kit")`);
  await run(page, `__scrim.ext.build.plan("supply-depot", 0)`);
  await run(page, `__scrim.setAim(29.5, 14.5)`);
  let progress = 0;
  for (let i = 0; i < 40 && progress < 0.5; i++) {
    await hold(page, 0.125);
    progress = (await buildings(page))[0]?.progress ?? 0;
  }
  console.log(`[buildings] the site: ${(progress * 100).toFixed(0)} % built`);
  if (progress < 0.5 || progress > 0.62) fail(`the builder's site should be about half built, is ${progress}`);
  await run(page, `__scrim.camera(${js({ x: 28.7, y: 13.7, viewHeight: 10.5 })})`);
  await hold(page, 0.05);
  await warmUp(page);
  await snap("system-site-half-ghost-red");
}

async function floodNight(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "night", { moonlight: 0.55 });
  await run(page, `__scrim.teleport(${YARD.x + 1.4}, ${YARD.y + 1.6})`);
  await run(page, `__scrim.setAim(${YARD.x + 6}, ${YARD.y + 1})`);
  await stand(page, "Raider", 0, 51.6, 40.7, 0.1);
  await stand(page, "Raider", 0, 56.4, 39.3, -0.5);
  await stand(page, "Trooper", 1, 57.7, 43.4, Math.PI);
  await run(page, `__scrim.camera(${js({ x: YARD.mid.x, y: YARD.mid.y, viewHeight: 15.5 })})`);
  await hold(page, 0.3);
  await warmUp(page);
  await place(page, "floodlight", YARD.x, YARD.y, 0);
  await hold(page, 4);
  const lamp = (await buildings(page))[0];
  console.log(`[buildings] the lamp: warm ${js(lamp?.work[0])}; lights in the frame ${await run(page, "__scrim.game.stats.lights")}`);
  if (lamp?.work[0]?.warm !== 1) fail("the floodlight should be warm 4 s after it is finished");
  await warmUp(page);
  await snap("floodlight-night");
  // One look at the frame's cost: the same frame with the lamp on, and with nothing built.
  const cost = async (): Promise<number> => {
    const ms: number[] = [];
    for (let i = 0; i < 5; i++) ms.push((await run(page, "(() => { const g = __scrim.game; const gl = g.renderer.gl; const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return performance.now() - t; })()")) as number);
    return ms.sort((x, y) => x - y)[2]!;
  };
  const on = await cost();
  await run(page, "__scrim.ext.build.clear()");
  await hold(page, 0.1);
  const off = await cost();
  console.log(`[buildings] a frame with the floodlight on: ${on.toFixed(1)} ms; with nothing built: ${off.toFixed(1)} ms (the median of five, this harness's GPU)`);
}

async function floodDay(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, AFTERNOON);
  await run(page, `__scrim.teleport(${SUNNY.x + 0.6}, ${SUNNY.y + 2.6})`);
  await run(page, `__scrim.setAim(${SUNNY.x + 3}, ${SUNNY.y + 2})`);
  // West of the view's middle, so its mast leans out of the picture's centre and the whole of it shows.
  await place(page, "floodlight", SUNNY.x - 2, SUNNY.y + 1, 0);
  await hold(page, 3);
  await run(page, `__scrim.camera(${js({ x: SUNNY.x + 0.2, y: SUNNY.y + 1.8, viewHeight: 7 })})`);
  await hold(page, 0.05);
  await warmUp(page);
  await snap("floodlight-day-close");
}

async function depot(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, AFTERNOON);
  await run(page, `__scrim.teleport(${SUNNY.x - 2.3}, ${SUNNY.y - 0.9})`);
  await run(page, `__scrim.setAim(${SUNNY.x}, ${SUNNY.y})`);
  // Two friends short of rounds stand by it.
  const a = (await stand(page, "Raider", 0, SUNNY.x - 1.2, SUNNY.y + 1.9, -1.1)) as number;
  const b = (await stand(page, "Raider", 0, SUNNY.x + 1.9, SUNNY.y + 1.5, -2.3)) as number;
  for (const id of [a, b]) await run(page, `__scrim.arm("ak47", { mag: 4, reserve: 0 }, ${id})`);
  await place(page, "supply-depot", SUNNY.x, SUNNY.y, 0);
  await run(page, `__scrim.camera(${js({ x: SUNNY.x + 0.1, y: SUNNY.y + 0.5, viewHeight: 7 })})`);
  await hold(page, 9.8);
  const reserve = (): Promise<unknown> => run(page, `__scrim.held(${a}).instance.reserve`);
  let ticks = 0;
  while ((await reserve()) === 0 && ticks++ < 40) await hold(page, 1 / 64);
  console.log(`[buildings] the depot handed out after ${(9.8 + ticks / 64).toFixed(2)} s: a friend's reserve ${await reserve()}`);
  if ((await reserve()) === 0) fail("the depot should have restocked the friend beside it");
  await hold(page, 3 / 64);
  await warmUp(page);
  await snap("depot-hands-out");
}

async function wreck(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, 19.2);
  await run(page, `__scrim.teleport(${COURT.x - 5.5}, ${COURT.y + 2.5})`);
  await run(page, `__scrim.setAim(${COURT.x}, ${COURT.y})`);
  const id = (await place(page, "supply-depot", COURT.x, COURT.y, 0)) as number;
  await run(page, `__scrim.camera(${js({ x: COURT.x - 0.4, y: COURT.y + 0.3, viewHeight: 9 })})`);
  await hold(page, 0.3);
  await run(page, `__scrim.ext.build.hurt(${id}, 100000, 0.5)`);
  await hold(page, 3.4);
  const left = await buildings(page);
  if (left.length !== 0) fail("the depot should be wrecked");
  await warmUp(page);
  await snap("depot-wreck-burning");
}

/** The tent's place in the courtyard's south-west: its tiles x 15–18, y 14–16. */
const TENT = { x: 17, y: 15.5 } as const;

async function tent(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, AFTERNOON, { windStrength: 4 });
  await run(page, `__scrim.teleport(${TENT.x - 3.4}, ${TENT.y + 2.5})`);
  await run(page, `__scrim.setAim(${TENT.x}, ${TENT.y})`);
  await place(page, "med-tent", TENT.x, TENT.y, 0);
  await run(page, `__scrim.camera(${js({ x: TENT.x - 0.2, y: TENT.y + 0.4, viewHeight: 9 })})`);
  await hold(page, 1.5);
  await warmUp(page);
  await snap("tent-canvas-day");
}

async function tentIn(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "night", { moonlight: 0.45 });
  await place(page, "med-tent", TENT.x, TENT.y, 0);
  // The player and a friend inside it.
  await run(page, `__scrim.teleport(${TENT.x - 0.6}, ${TENT.y + 0.1})`);
  await run(page, `__scrim.setAim(${TENT.x + 3}, ${TENT.y + 0.4})`);
  await stand(page, "Raider", 0, TENT.x + 1.1, TENT.y - 0.2, 2.6);
  await run(page, `__scrim.camera(${js({ x: TENT.x, y: TENT.y + 0.2, viewHeight: 8.2 })})`);
  await hold(page, 2);
  await warmUp(page);
  await snap("tent-inside-night");
}

/**
 * The hands, with the page's real devices (no still): the right button opens the menu, the arrow keys and Enter pick
 * a plan, the wheel turns it, a click on a row picks another, and Fire held puts its site down and builds on it.
 */
async function hands(page: Page): Promise<void> {
  await still(page, AFTERNOON);
  await run(page, `__scrim.teleport(${SUNNY.x}, ${SUNNY.y})`);
  await run(page, `__scrim.arm("builder-kit")`);
  const { w, h } = viewport();
  const state = async (): Promise<{ def: number; turn: number; open: boolean; focus: number }> => JSON.parse((await run(page, "JSON.stringify(__scrim.ext.build.state())")) as string);
  const step = (): Promise<unknown> => hold(page, 3 / 64);
  const check = async (what: string, want: Partial<{ def: number; turn: number; open: boolean; focus: number }>): Promise<void> => {
    const got = await state();
    const ok = Object.entries(want).every(([k, v]) => got[k as keyof typeof got] === v);
    console.log(`[buildings] hands: ${what}: ${js(got)}${ok ? "" : ` — expected ${js(want)}`}`);
    if (!ok) fail(`the hands: ${what}`);
  };
  // The pointer east of the soldier, in the open.
  await page.mouse.move(w / 2 + 150, h / 2 - 20);
  await step();
  await page.mouse.down({ button: "right" });
  await step();
  await page.mouse.up({ button: "right" });
  await check("the right button opens the menu", { open: true, focus: 0 });
  await page.keyboard.press("ArrowDown");
  await step();
  await check("the arrow moves the focus", { open: true, focus: 1 });
  await page.keyboard.press("Enter");
  await step();
  await check("Enter picks the plan in focus", { open: false, def: 1, turn: 0 });
  await page.mouse.wheel(0, 120);
  await step();
  const turned = await state();
  console.log(`[buildings] hands: the wheel turns the plan: ${js(turned)}`);
  if (turned.turn === 0 || turned.def !== 1) fail("the hands: the wheel should turn the plan");
  if (((await run(page, `__scrim.held().item`)) as string) !== "builder-kit") fail("the hands: the wheel should not change the weapon in hand while a plan is up");
  // A click on a row picks it.
  await page.mouse.down({ button: "right" });
  await step();
  await page.mouse.up({ button: "right" });
  await check("the right button opens it again, on the plan held up", { open: true, focus: 1 });
  await page.click(".buildmenu .k-list li:nth-child(1) .k-entry");
  await step();
  await check("a click on a row picks it", { open: false, def: 0, turn: 0 });
  // Fire held puts the site down where the ghost stands, and builds on it.
  await page.mouse.move(w / 2 + 150, h / 2 - 20);
  await step();
  await page.mouse.down();
  await hold(page, 1.2);
  const site = (await buildings(page))[0];
  await page.mouse.up();
  await step();
  console.log(`[buildings] hands: Fire held: ${js(site ? { def: site.def, progress: +site.progress.toFixed(2) } : null)}`);
  if (!site || site.def !== "floodlight" || site.progress <= 0.1) fail("the hands: Fire held should lay the floodlight's site and build on it");
}

const PARTS: Readonly<Record<string, (page: Page, snap: (name: string) => Promise<void>) => Promise<void>>> = { menu, site, "flood-night": floodNight, "flood-day": floodDay, depot, wreck, tent, "tent-in": tentIn, hands };

export const BUILDING_SCENARIOS: Scenarios = {
  async buildings(page, snap) {
    const only = (process.env.BUILDINGS_ONLY ?? "").split(",").filter(Boolean);
    for (const [name, part] of Object.entries(PARTS)) {
      if (only.length > 0 && !only.includes(name)) continue;
      await part(page, snap);
    }
    await run(page, "__scrim.camera(null)");
  },
};
