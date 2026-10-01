/**
 * The laser rifle (ROADMAP Phase 4; sim/content/laser.ts, client/systems/beams.ts) on Dust Yard, fog of war off, bots
 * still:
 *
 *   hand:    a raider holding it and it lying on the floor, at noon, golden hour and night; at noon a detail of it
 *            lying at 2.5× life size, cool and hot (its heat sink glowing)
 *   fire:    the player fires across the courtyard at the L wall — golden hour and night (the beam lighting the sand
 *            along it), wide, at the muzzle and where it strikes
 *   tunnel:  at night down the dark tunnel: the beam lighting the corridor, the pillars' shadows
 *   target:  held on a raider (golden hour): touching, then burning, then down
 *   smoke:   through a smoke cloud, golden hour and night: its glow in the smoke
 *   mist:    at night in the mist
 *   wall:    held on the courtyard's west wall and swept along it: the molten spots and slag, then cooling to scorch
 *            (0.3, 1.5 and 4 s after), golden hour and night
 *   vent:    held on until it overheats: the vent's steam, the heat sink glowing; cooling
 *   give:    the F1 panel's Give group lists it; given from it, in hand
 *
 * Stills `laser-NN-<part>-<time>-<what>` in the shot directory. LASER_PARTS="fire,wall" picks the parts, LASER_TIMES
 * the hours for `hand` (all by default).
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenario, type Scenarios } from "./common";
import { FIRE, hold, pin, stepUntil } from "./effects-kit";
import { hud, look, show, studio } from "./looks-kit";
import { noSmoke, oneCloud } from "./smoke-lights";
import { js, recruit, warmUp } from "./soldier-kit";
import { weatherNow } from "./weather";

const ITEM = "laser-rifle";
/** The courtyard: the player fires east from here at the L wall (x 38) 14 m off. */
const RANGE = { x: 24.2, y: 13.5, aimX: 38, aimY: 13.5 } as const;
/** The tunnel (covered stone, y 29–31): from its west end east along its middle row. */
const TUNNEL = { x: 11.5, y: 30.5, aimX: 45, aimY: 30.5 } as const;
/** The courtyard's south wall (its north face on y = 27, x 10–29): burned from 4 m, and swept east along it. */
const WALL = { x: 20.5, y: 23.2, face: 27, from: 20.5, to: 22.3 } as const;

type Snap = (n: string) => Promise<void>;

const parts = (): Set<string> => new Set((process.env.LASER_PARTS ?? "hand,fire,tunnel,target,smoke,mist,wall,vent,give").split(","));

/** Put the laser in soldier `id`'s hands, drawn, a full cool cell, at (x, y) aiming at (ax, ay). */
async function wield(page: Page, id: number, x: number, y: number, ax: number, ay: number): Promise<void> {
  await run(
    page,
    `(() => { const it = __scrim.arm(${js(ITEM)}, { reserve: 960 }, ${id}); it.heat = 0; it.locked = false; const s = __scrim.game.sim.soldier(${id});
      s.aim = ${Math.atan2(ay - y, ax - x)}; __scrim.teleport(${x}, ${y}, ${id}); })()`,
  );
  await run(page, `__scrim.setAim(${ax}, ${ay})`);
}

/** Hold the beam on for `s` seconds, then render. */
const beam = (page: Page, s: number): Promise<number> => hold(page, s, { buttons: FIRE });

/** The beam on, its aim swept along y = `y` from x0 to x1 over `s` seconds, a tick at a time; then render. */
async function sweep(page: Page, y: number, x0: number, x1: number, s: number): Promise<void> {
  await run(
    page,
    `(() => { const g = __scrim.game; const before = g.forced; g.forced = { ...before, buttons: ${FIRE} }; const n = ${Math.round(s * 64)};
      try { for (let i = 0; i < n; i++) { g.aimOverride = { x: ${x0} + (${x1 - x0}) * i / Math.max(1, n - 1), y: ${y} }; g.advance(1 / 64, false); } }
      finally { g.forced = before; }
      g.render(); })()`,
  );
}

interface BeamStats {
  beams: number;
  pieces: number;
  lights: number;
  spots: number;
  smokeGlows: number;
}

async function beamStats(page: Page, label: string): Promise<BeamStats> {
  const s = JSON.parse((await run(page, `JSON.stringify(__scrim.ext.beams.stats())`)) as string) as BeamStats;
  console.log(`[laser] ${label}: ${JSON.stringify(s)}`);
  return s;
}

async function hand(page: Page, snap: Snap, me: number, time: string): Promise<void> {
  await wield(page, me, 26.5, 20.5, 40, 20.5);
  await show(page, [{ model: ITEM, x: 27.3, y: 21.6, yaw: 0, lying: true }]);
  await run(page, `__scrim.debugStep(0.4)`);
  await look(page, 27.0, 21.0, 2.6);
  await snap(`hand-${time}-close`);
  if (time === "noon") {
    await show(page, [{ model: ITEM, x: 27.3, y: 21.6, yaw: 0, lying: true, scale: 2.5 }]);
    await look(page, 27.3, 21.6, 1.8);
    await snap(`hand-${time}-detail`);
    await show(page, [{ model: ITEM, x: 27.3, y: 21.6, yaw: 0, lying: true, scale: 2.5, anim: [0, 0, 0, 0.9] }]);
    await look(page, 27.3, 21.6, 1.8);
    await snap(`hand-${time}-detail-hot`);
  }
  await show(page, null);
}

async function fireAcross(page: Page, snap: Snap, me: number, time: string): Promise<void> {
  await wield(page, me, RANGE.x, RANGE.y, RANGE.aimX, RANGE.aimY);
  await hold(page, 0.3);
  await pin(page, 31, RANGE.y, 13);
  await beam(page, 0.6);
  await snap(`fire-${time}-wide`);
  await pin(page, 25.5, RANGE.y, 4);
  await beam(page, 0.05);
  await snap(`fire-${time}-muzzle`);
  await pin(page, 36.2, RANGE.y + 0.3, 4);
  await beam(page, 0.05);
  await snap(`fire-${time}-strike`);
  const s = await beamStats(page, `fire ${time}`);
  if (s.beams < 1 || s.pieces < 3 || s.lights < 2) fail(`fire at ${time}: the beam and its light should be drawn (${JSON.stringify(s)})`);
  await hold(page, 0.5);
}

async function tunnel(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("night")`);
  await wield(page, me, TUNNEL.x, TUNNEL.y, TUNNEL.aimX, TUNNEL.aimY);
  await pin(page, 22, TUNNEL.y, 12);
  await hold(page, 0.3);
  await snap("tunnel-night-dark");
  await beam(page, 0.6);
  await snap("tunnel-night-beam");
  await pin(page, 17.5, TUNNEL.y, 5.5);
  await beam(page, 0.05);
  await snap("tunnel-night-pillar");
  await beamStats(page, "tunnel");
  await hold(page, 0.5);
}

async function target(page: Page, snap: Snap, me: number, foe: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("golden")`);
  await run(page, `(() => { const f = __scrim.game.sim.soldier(${foe}); f.hp = 100; f.armour = 0; f.aim = Math.PI; __scrim.teleport(32.5, 13.5, ${foe}); })()`);
  await wield(page, me, RANGE.x, RANGE.y, 32.5, RANGE.y);
  await pin(page, 30, RANGE.y, 6);
  await hold(page, 0.3);
  await beam(page, 0.2);
  await snap("target-golden-touch");
  await beam(page, 0.3);
  await snap("target-golden-burning");
  const hp = (await run(page, `__scrim.game.sim.soldier(${foe}).hp`)) as number;
  const burning = (await run(page, `__scrim.game.sim.soldier(${foe}).status.some((s) => s.id === "burning")`)) as boolean;
  console.log(`[laser] target after 0.5 s: hp ${hp}, burning ${burning}`);
  if (!burning || hp >= 70) fail(`target: after 0.5 s on it the raider should burn and be hurt (hp ${hp}, burning ${burning})`);
  const t = await stepUntil(page, `!__scrim.game.sim.soldier(${foe}).alive`, 1.2, { buttons: FIRE });
  console.log(`[laser] target down ${t.toFixed(2)} s later`);
  await hold(page, 0.4);
  await snap("target-golden-down");
  await run(page, `__scrim.teleport(44, 6, ${foe})`);
}

async function smoke(page: Page, snap: Snap, me: number, time: string): Promise<void> {
  await run(page, `__scrim.timeOfDay(${js(time)})`);
  await oneCloud(page, 30.5, 13.8, 3.2);
  await wield(page, me, RANGE.x, RANGE.y, RANGE.aimX, RANGE.aimY);
  await pin(page, 31, RANGE.y, 12);
  await hold(page, 0.3);
  // The first frame of a light crossing smoke builds the full programs: wait for it before a still.
  await beam(page, 0.1);
  await warmUp(page);
  await beam(page, 0.5);
  await snap(`smoke-${time}-wide`);
  await pin(page, 30.5, RANGE.y, 6);
  await beam(page, 0.05);
  await snap(`smoke-${time}-close`);
  const s = await beamStats(page, `smoke ${time}`);
  if (s.smokeGlows < 3) fail(`smoke at ${time}: the beam should glow in the cloud (${JSON.stringify(s)})`);
  await noSmoke(page);
  await hold(page, 0.5);
}

async function mist(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("night")`);
  await weatherNow(page, "mist");
  await wield(page, me, RANGE.x, RANGE.y, RANGE.aimX, RANGE.aimY);
  await pin(page, 31, RANGE.y, 13);
  await beam(page, 0.1);
  await warmUp(page);
  await beam(page, 0.5);
  await snap("mist-night-wide");
  await pin(page, 28, RANGE.y, 6);
  await beam(page, 0.05);
  await snap("mist-night-close");
  await hold(page, 0.3);
  await weatherNow(page, "clear");
}

async function wall(page: Page, snap: Snap, me: number, time: string): Promise<void> {
  await run(page, `__scrim.timeOfDay(${js(time)})`);
  await wield(page, me, WALL.x, WALL.y, WALL.from, WALL.face);
  await pin(page, 21.4, 24.9, 6.5);
  await hold(page, 0.3);
  await beam(page, 0.9);
  await snap(`wall-${time}-burning`);
  await sweep(page, WALL.face, WALL.from, WALL.to, 1.0);
  await snap(`wall-${time}-swept`);
  const s = await beamStats(page, `wall ${time}`);
  if (s.spots < 3) fail(`wall at ${time}: the sweep should leave molten spots (${JSON.stringify(s)})`);
  await hold(page, 0.3);
  await snap(`wall-${time}-cooling`);
  await hold(page, 1.2);
  await snap(`wall-${time}-red`);
  await hold(page, 2.5);
  await snap(`wall-${time}-scorch`);
}

async function vent(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("golden")`);
  await wield(page, me, RANGE.x, RANGE.y, RANGE.aimX, RANGE.aimY);
  await pin(page, RANGE.x + 0.5, RANGE.y + 0.3, 2.6);
  await hold(page, 0.3);
  const t = await stepUntil(page, `__scrim.held().instance.locked`, 5, { buttons: FIRE });
  if (!((await run(page, `__scrim.held().instance.locked`)) as boolean)) fail(`vent: the rifle should overheat (${t.toFixed(2)} s of beam)`);
  console.log(`[laser] overheated after ${t.toFixed(2)} s of beam`);
  await hold(page, 0.12, { buttons: FIRE });
  await snap("vent-golden-blast");
  await hold(page, 0.5, { buttons: FIRE });
  await snap("vent-golden-venting");
  await hold(page, 1.6);
  await snap("vent-golden-cooling");
  await hold(page, 1.5);
}

async function give(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("noon")`);
  await hud(page, true);
  await run(page, `__scrim.camera(null)`);
  await run(page, `void __scrim.arm("carbine", {}, ${me})`);
  await page.keyboard.press("F1");
  await run(page, `__scrim.debugStep(0.3)`);
  await run(page, `document.querySelector('[data-control="give-${ITEM}"]')?.scrollIntoView({ block: "center" })`);
  await run(page, `document.getAnimations().forEach((a) => { try { if (a.effect?.getTiming().iterations !== Infinity) a.finish(); } catch {} })`);
  await run(page, `__scrim.debugStep(0.05)`);
  await snap("give-panel");
  await page.click(`[data-control="give-${ITEM}"]`);
  await stepUntil(page, `__scrim.held()?.item === ${js(ITEM)} && __scrim.game.sim.soldier(${me}).drawTimer <= 0`, 3);
  await run(page, `__scrim.debugStep(0.3)`);
  if ((await run(page, `__scrim.held()?.item`)) !== ITEM) fail("Give: the laser rifle should be in hand");
  await snap("give-in-hand");
  await page.keyboard.press("F1");
  await run(page, `__scrim.debugStep(0.2)`);
  await hud(page, false);
}

export const laser: Scenario = async (page, snap) => {
  const want = parts();
  const ids = await studio(page, "noon");
  await run(page, `(() => { Object.assign(__scrim.game.settings, { godMode: true }); __scrim.game.applySettings(); })()`);
  const me = ids[0]!;
  await run(page, `__scrim.teleport(44, 6, ${ids[1]!})`);
  await warmUp(page);
  for (const time of (process.env.LASER_TIMES ?? "noon,golden,night").split(",")) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    if (want.has("hand")) await hand(page, snap, me, time);
    if (want.has("fire") && time !== "noon") await fireAcross(page, snap, me, time);
  }
  if (want.has("tunnel")) await tunnel(page, snap, me);
  if (want.has("target")) await target(page, snap, me, await recruit(page, 1, "Target"));
  if (want.has("smoke")) for (const time of ["golden", "night"]) await smoke(page, snap, me, time);
  if (want.has("mist")) await mist(page, snap, me);
  if (want.has("wall")) for (const time of ["golden", "night"]) await wall(page, snap, me, time);
  if (want.has("vent")) await vent(page, snap, me);
  if (want.has("give")) await give(page, snap, me);
};

export const LASER_SCENARIOS: Scenarios = { laser };
