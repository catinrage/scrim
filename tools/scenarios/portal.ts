/**
 * The portal gun's scenarios (docs/tracks/portal.md; real GPU, Dust Yard):
 *
 * - `portal`: at golden hour the player fires a blue portal onto the south
 *   building's north face and an orange one onto the west block's east face
 *   (the bolt in flight, the opening); the two windows on the floor, each the
 *   live view round the other end; Viper standing by orange, seen through
 *   blue's window (and drawn, and on the radar); the player walking into blue
 *   and out of orange (before, the passage, after); a round fired into blue
 *   striking Viper by orange; an HE thrown into blue going off by orange; a
 *   bolt fizzling on a crate stack; then the windows and a walk at night.
 *   It fails if a portal does not open, a window is not asked for, Viper is
 *   not seen through the window, the walk, the round or the grenade does not
 *   go through.
 * - `portal-through`: an RPG fired into blue out of orange (its smoke trail
 *   broken at the two faces) and a carbine's burst the same way (its tracers,
 *   the rounds' two legs).
 * - `portal-perf`: the GPU cost with both windows on screen (the frame's
 *   passes timed, `__scrim.ext.perf`), against the same frame with the windows
 *   not asked for.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { ALT, FIRE, hold, js, stepUntil, still, warmUp } from "./effects-kit";

/** Blue: on the south building's north face (the line y 27, facing north) at x 20.5; orange: the west block's east face (x 12, facing east) at y 14.5. */
export const SPOTS = {
  blueFrom: { x: 20.5, y: 19 },
  blueAt: { x: 20.5, y: 27.4 },
  orangeFrom: { x: 16.5, y: 14.5 },
  orangeAt: { x: 11.6, y: 14.5 },
  /** Where Viper waits: in orange's window, 1.8 m out from it. */
  viper: { x: 13.8, y: 14.6 },
} as const;

/** The linked pairs the page sees (its debug helper). */
export const pairs = async (page: Page): Promise<{ from: number; to: number; end: number; x: number; y: number; nx: number; ny: number }[]> =>
  JSON.parse((await run(page, "JSON.stringify(__scrim.ext.portals.pairs())")) as string);

/** Fire a portal of `end` (0 Fire, 1 Alt) from `from` at `at`: the player stands there, aims, pulls once, and the bolt flies. */
export async function firePortal(page: Page, end: number, from: { x: number; y: number }, at: { x: number; y: number }, flight = 0.4): Promise<void> {
  await run(page, `(() => { __scrim.teleport(${from.x}, ${from.y}); __scrim.setAim(${at.x}, ${at.y}); })()`);
  await hold(page, 1 / 64, { buttons: end === 0 ? FIRE : ALT });
  await hold(page, flight, { buttons: 0 });
}

/** The portal gun in hand, drawn and charged. */
export const portalGun = (page: Page): Promise<unknown> => run(page, `void __scrim.arm("portal-gun")`);

/** How many `transit`s (by what went through) the page's sim has logged since `mark()`. */
const TRANSITS = `(() => { const g = __scrim.game; if (!g.__transits) { g.__transits = []; g.sim.events.on("transit", (e) => g.__transits.push(e.what)); } return g.__transits; })()`;
const transits = async (page: Page): Promise<string[]> => JSON.parse((await run(page, `JSON.stringify(${TRANSITS})`)) as string);

/** Viper (the first bot): its id. */
const viperId = (page: Page): Promise<number> => run(page, "__scrim.game.sim.state.soldiers.find((s) => s.isBot).id") as Promise<number>;

/** Both portals of the scenario's pair, fired by the player. */
async function openPair(page: Page, snap: ((name: string) => Promise<void>) | null): Promise<void> {
  await portalGun(page);
  await run(page, `(() => { __scrim.teleport(${SPOTS.blueFrom.x}, ${SPOTS.blueFrom.y}); __scrim.setAim(${SPOTS.blueAt.x}, ${SPOTS.blueAt.y}); ${snap ? `__scrim.camera({ x: 19, y: 22.5, viewHeight: 11 });` : ""} })()`);
  await hold(page, 1 / 64, { buttons: FIRE });
  await hold(page, 2 / 64, { buttons: 0 });
  if (snap) await snap("blue-bolt");
  await hold(page, 8 / 64, { buttons: 0 });
  if (snap) await snap("blue-opening");
  await hold(page, 0.6, { buttons: 0 });
  if (snap) await snap("blue-open");
  await firePortal(page, 1, SPOTS.orangeFrom, SPOTS.orangeAt);
  const linked = await pairs(page);
  console.log(`[portal] pairs: ${js(linked)}`);
  if (linked.length !== 2) fail(`expected a linked pair (two links), saw ${linked.length}`);
}

/** The frame with both windows: the camera between the two ends. */
async function bothWindows(page: Page, snap: (name: string) => Promise<void>, name: string): Promise<void> {
  await run(page, `(() => { __scrim.teleport(18.5, 21.5); __scrim.setAim(20.5, 26); __scrim.camera({ x: 16.5, y: 20.5, viewHeight: 15 }); })()`);
  await hold(page, 0.3);
  const windows = (await run(page, "__scrim.ext.portals.stats().windows")) as number;
  console.log(`[portal] ${name}: windows asked for ${windows}`);
  if (windows < 2) fail(`expected both windows on screen, saw ${windows}`);
  await snap(name);
}

/** Walk into blue (south, into its face) and out of orange: the frames before, at the passage and after. */
async function walkThrough(page: Page, snap: (name: string) => Promise<void>, tag: string): Promise<void> {
  await run(page, `(() => { __scrim.camera(null); __scrim.teleport(20.5, 24.6); __scrim.setAim(20.5, 30); })()`);
  await hold(page, 0.4);
  const before = (await transits(page)).filter((w) => w === "soldier").length;
  await hold(page, 0.18, { moveY: 1 });
  await snap(`${tag}walk-in`);
  await stepUntil(page, `${TRANSITS}.filter((w) => w === "soldier").length > ${before}`, 1.5, { moveY: 1 });
  await snap(`${tag}walk-through`);
  await hold(page, 0.3, { moveY: 1 });
  await snap(`${tag}walk-out`);
  const me = JSON.parse((await run(page, "JSON.stringify(__scrim.soldier())")) as string) as { x: number; y: number };
  console.log(`[portal] ${tag}walked through: now at ${me.x.toFixed(2)}, ${me.y.toFixed(2)}`);
  if ((await transits(page)).filter((w) => w === "soldier").length <= before || me.x < 12.2 || me.y > 20) fail("the player did not come out of orange");
}

/** A GPU bench's result (`__scrim.ext.perf.bench`): the frame's median and each pass's (ms), or none without a timer. */
interface Bench {
  wall: { median: number };
  gpu: { median: number; medians: Record<string, number> } | null;
}

/**
 * The windows' GPU cost: the frame with both windows on screen, timed with the windows asked for and not (the
 * portals, their lights and sparks drawn both ways), rounds alternating (PORTAL_PERF_ROUNDS, default 4).
 */
async function perf(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "golden");
  await warmUp(page);
  await openPair(page, null);
  await run(page, `(() => { __scrim.teleport(18.5, 21.5); __scrim.setAim(20.5, 26); __scrim.camera({ x: 16.5, y: 20.5, viewHeight: 15 }); })()`);
  await hold(page, 0.3);
  await snap("perf-frame");
  await run(page, "__scrim.ext.perf.settle(3000)");
  const rounds = Number(process.env.PORTAL_PERF_ROUNDS ?? 4);
  const out: Record<string, number[]> = { offWall: [], onWall: [], offTotal: [], onTotal: [], portals: [], windows: [], scene: [] };
  const passes: Record<string, Record<string, number>> = {};
  for (let r = 0; r < rounds; r++) {
    for (const on of [false, true]) {
      await run(page, `(() => { __scrim.ext.portals.windows(${on}); for (let i = 0; i < 4; i++) __scrim.game.advance(1 / 60, false); })()`);
      const b = JSON.parse((await run(page, "__scrim.ext.perf.bench(120).then(JSON.stringify)")) as string) as Bench;
      if (!b.gpu) {
        console.log("[portal] no GPU timer: nothing to measure");
        return;
      }
      out[on ? "onTotal" : "offTotal"]!.push(b.gpu.median);
      out[on ? "onWall" : "offWall"]!.push(b.wall.median);
      passes[on ? "on" : "off"] = b.gpu.medians;
      if (!on) continue;
      out.portals!.push(b.gpu.medians.portals ?? 0);
      out.windows!.push(b.gpu.medians.windows ?? 0);
      out.scene!.push(b.gpu.medians.scene ?? 0);
    }
  }
  await run(page, "__scrim.ext.portals.windows(true)");
  const med = (xs: number[]): number => Math.round(([...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0) * 1000) / 1000;
  console.log(`[portal] GPU (medians of ${rounds} rounds, ms): ${js(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, med(v)])))}`);
  console.log(`[portal] the last round's passes (ms): ${js(passes)}`);
}

/**
 * What flies through, trailing: an RPG fired into blue comes out of orange — its smoke trail ends at blue's face and
 * starts again at orange's, nothing strung between — and a carbine's burst the same way, its tracers the rounds' two
 * legs. Fails if the rocket does not go through.
 */
async function through(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "golden");
  await warmUp(page);
  await transits(page);
  await openPair(page, null);
  await run(page, `(() => { void __scrim.arm("rpg7"); __scrim.teleport(20.5, 20.5); __scrim.setAim(20.5, 27.5); __scrim.camera({ x: 16.5, y: 20.5, viewHeight: 16 }); })()`);
  await hold(page, 1.6);
  const r0 = (await transits(page)).filter((w) => w === "projectile").length;
  await hold(page, 1 / 64, { buttons: FIRE });
  await stepUntil(page, `${TRANSITS}.filter((w) => w === "projectile").length > ${r0}`, 1.5, { buttons: 0 });
  if ((await transits(page)).filter((w) => w === "projectile").length <= r0) fail("the rocket did not go through");
  await hold(page, 0.1, { buttons: 0 });
  await snap("rpg-through");
  await hold(page, 0.9, { buttons: 0 });
  await snap("rpg-trails");
  await hold(page, 3, { buttons: 0 });
  // A burst the same way.
  await run(page, `(() => { void __scrim.arm("carbine", { mag: 30, reserve: 90 }); __scrim.teleport(20.5, 21.5); __scrim.setAim(20.5, 27.5); })()`);
  await hold(page, 0.9);
  await hold(page, 0.16, { buttons: FIRE });
  await snap("burst-through");
  await hold(page, 0.2, { buttons: FIRE });
  await hold(page, 3 / 64, { buttons: 0 });
  await snap("burst-after");
}

export const PORTAL_SCENARIOS: Scenarios = {
  "portal-perf": perf,
  "portal-through": through,
  async portal(page, snap) {
    await still(page, "golden");
    await run(page, `(() => { const g = __scrim.game; g.settings.fogOfWar = true; g.applySettings(); })()`);
    await warmUp(page);
    await transits(page);
    await openPair(page, snap);
    // Viper by orange, in its window: seen through blue's.
    const viper = await viperId(page);
    await run(page, `__scrim.teleport(${SPOTS.viper.x}, ${SPOTS.viper.y}, ${viper})`);
    await bothWindows(page, snap, "windows");
    const seen = (await run(page, `__scrim.game.visibility.canSeeSoldier(${SPOTS.viper.x}, ${SPOTS.viper.y})`)) as boolean;
    console.log(`[portal] Viper seen through the window: ${seen}`);
    if (!seen) fail("Viper, in orange's window, is not seen through blue's");
    await run(page, `(() => { __scrim.teleport(20.5, 23.2); __scrim.setAim(20.5, 27); __scrim.camera({ x: 20.5, y: 24.2, viewHeight: 7.5 }); })()`);
    await hold(page, 1 / 64);
    await snap("blue-window-close");
    await run(page, `(() => { __scrim.teleport(16.8, 14.5); __scrim.camera({ x: 14.5, y: 14.5, viewHeight: 7.5 }); })()`);
    await hold(page, 1 / 64);
    await snap("orange-window-close");
    // A round into blue: out of orange, into Viper.
    await run(page, `(() => { __scrim.game.settings.godMode = true; __scrim.game.applySettings(); void __scrim.arm("carbine", { mag: 30, reserve: 90 }); __scrim.teleport(20.5, 24.4); __scrim.setAim(20.5, 29); __scrim.camera({ x: 16.5, y: 20, viewHeight: 15 }); })()`);
    await hold(page, 0.9);
    const hits0 = (await run(page, `__scrim.game.sim.state.soldiers.find((s) => s.id === ${viper}).hp`)) as number;
    await hold(page, 1 / 64, { buttons: FIRE });
    await hold(page, 2 / 64, { buttons: 0 });
    await snap("round-through");
    await hold(page, 0.15);
    const hp = (await run(page, `__scrim.game.sim.state.soldiers.find((s) => s.id === ${viper}).hp`)) as number;
    console.log(`[portal] Viper's hp: ${hits0} → ${hp}`);
    if (!(hp < hits0)) fail("the round into blue did not strike Viper by orange");
    // An HE into blue: out of orange, off by the block.
    await run(page, `(() => { __scrim.teleport(59.5, 17.5, ${viper}); void __scrim.arm("he"); __scrim.teleport(20.5, 23.8); __scrim.setAim(20.5, 29.5); })()`);
    await hold(page, 0.5);
    const g0 = (await transits(page)).filter((w) => w === "projectile").length;
    await hold(page, 0.4, { buttons: FIRE });
    await hold(page, 1 / 64, { buttons: 0 });
    await stepUntil(page, `${TRANSITS}.filter((w) => w === "projectile").length > ${g0}`, 1.2);
    await run(page, `__scrim.camera({ x: 14.5, y: 15.5, viewHeight: 10 })`);
    await hold(page, 3 / 64);
    await snap("grenade-through");
    if ((await transits(page)).filter((w) => w === "projectile").length <= g0) fail("the grenade did not go through");
    await stepUntil(page, "(__scrim.ext.effects.stats().events.explode || 0) > 0", 2);
    await hold(page, 3 / 64);
    await snap("grenade-blast");
    await hold(page, 1.5);
    // A bolt fizzling on the crate stack at (15, 13).
    await portalGun(page);
    await run(page, `(() => { __scrim.camera({ x: 16, y: 13, viewHeight: 7 }); __scrim.teleport(18.5, 13.5); __scrim.setAim(15.2, 13.5); })()`);
    await hold(page, 0.3);
    await hold(page, 1 / 64, { buttons: FIRE });
    await hold(page, 4 / 64);
    await snap("fizzle");
    await hold(page, 6 / 64);
    await snap("fizzle-after");
    await run(page, `__scrim.camera(null)`);
    await walkThrough(page, snap, "");
    // Night.
    await run(page, `__scrim.timeOfDay("night")`);
    await hold(page, 0.2);
    await bothWindows(page, snap, "night-windows");
    await run(page, `(() => { __scrim.teleport(20.5, 23.2); __scrim.setAim(20.5, 27); __scrim.camera({ x: 20.5, y: 24.2, viewHeight: 7.5 }); })()`);
    await hold(page, 1 / 64);
    await snap("night-blue-window-close");
    await walkThrough(page, snap, "night-");
  },
};
