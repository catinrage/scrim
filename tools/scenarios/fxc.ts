/**
 * Pixel checks for shader rewrites that must not change a pixel (the FXC compile-time work: render/glsl rewritten so
 * ANGLE's D3D compiler builds each program in seconds, not minutes). `fxc-pixels` renders the same stills every run —
 * a still world (no AI, the clock stepped by hand, Math.random seeded) — covering every program the rewrites touch:
 *
 *  - `yard-night`: Dust Yard at night, fog of war on: the lanterns and the floodlight, drums, the well, racks, signs,
 *    palms, roof domes and vents, awnings and the roof layer; soldiers holding a minigun (its ammo pack and chute),
 *    legacy guns (the custom parts) and ported ones; models lying on the floor; a smoke cloud a lamp shines into.
 *  - `yard-rain`: the yard at golden hour in rain and mist: wet ground and puddles, the lamps' streaks, a burst fired
 *    (flashes, casings and debris: the lit particles), a grenade in the air.
 *  - `valley-snow`: Dust Valley in snow at dusk: street lamps, the town's props, snow on the ground.
 *
 * Compare two runs with tools/perf-diff.ts (before and after a rewrite): two runs of the same build match exactly.
 */
import type { Page } from "playwright-core";
import { reopen, run, type Scenarios } from "./common";
import { fireShots, hold, js } from "./effects-kit";
import { frameAt, put, recruit, stage } from "./signature-kit";

/** A seeded Math.random (cosmetic effects draw from it): the same stills every run. */
const SEED_RANDOM = `(() => { let s = 12345; Math.random = () => { s = (s * 1103515245 + 12345) >>> 0; return ((s >>> 8) & 0xffffff) / 16777216; }; })()`;

/**
 * Full resolution, whatever the frame times (the adaptive resolution stays out of the comparison), and the HUD
 * hidden (the radar's sweep runs on the wall clock: the only thing that differs between two runs).
 */
const FULL_RES = `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); document.getElementById("ui").style.visibility = "hidden"; })()`;

async function weather(page: Page, kind: string, ground: Record<string, number>, wind: number): Promise<void> {
  await run(
    page,
    `(() => { const w = __scrim.ext.weather; w.lightning(false); w.set({ weather: ${js(kind)}, weatherIntensity: 0.75, windStrength: ${wind} });
      w.settle(${js(ground)}); })()`,
  );
}

async function wield(page: Page, id: number, item: string, model: string | null, x: number, y: number, aim: number): Promise<void> {
  await put(page, id, x, y, aim, item);
  await run(page, `__scrim.ext.looks.wield(${id}, ${js(model)})`);
}

async function yard(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
  await run(page, SEED_RANDOM);
  const [me, viper] = await stage(page, { time: "night", keepBots: 1, ai: false, god: true, fog: true });
  await run(page, FULL_RES);
  await weather(page, "clear", { wet: 0, puddles: 0, snowCover: 0 }, 2);
  const a = await recruit(page, 0, "Legacy");
  const b = await recruit(page, 0, "Ported");
  await wield(page, me!, "m134", null, 27.5, 15.5, 0.2);
  await wield(page, viper!, "longshot", "legacy-longshot", 31.5, 13.5, Math.PI);
  await wield(page, a, "carbine", "legacy-carbine", 28.8, 13.2, -0.6);
  await wield(page, b, "scattergun", null, 30.2, 16.4, 2.4);
  await run(page, `__scrim.game.sim.soldier(${me}).flashlight = true`);
  await run(
    page,
    `__scrim.ext.looks.show(${js([
      { model: "legacy-scattergun", x: 26.4, y: 13.8, yaw: 0.4, lying: true },
      { model: "carbine", x: 26.6, y: 17.2, yaw: -0.3, lying: true },
      { grenade: "he", x: 32.4, y: 15.6, yaw: 0.0 },
    ])})`,
  );
  // A smoke cloud east of the player, the flashlight shining into it.
  await run(page, `(() => { const a = __scrim.ext.areas; a.clear(); a.add({ x: 34.5, y: 14.5, originX: 34.5, originY: 14.5, age: 5, duration: 600, radius: 2.6 }); })()`);
  await hold(page, 0.5);
  await frameAt(page, snap, "yard-night", [29, 14.5, 15]);
  await frameAt(page, snap, "yard-night-arcade", [26.5, 9.8, 7]);
  await frameAt(page, snap, "yard-night-close", [29.5, 14.6, 6]);

  // Golden hour in the rain and mist, a burst fired.
  await run(page, `__scrim.ext.areas.clear(); __scrim.ext.looks.show(null); __scrim.timeOfDay("golden")`);
  await weather(page, "rain", { wet: 1, puddles: 0.75, snowCover: 0 }, 3.5);
  await hold(page, 1);
  await run(page, "__scrim.setAim(33, 14.5)");
  await fireShots(page, 3);
  await frameAt(page, snap, "yard-rain", [30.5, 15.2, 8]);
  await frameAt(page, snap, "yard-rain-flood", [39.5, 14.5, 13]);
  await run(page, "__scrim.setAim(null)");
}

async function valley(page: Page, snap: (n: string) => Promise<void>): Promise<void> {
  await reopen(page, "map=dust-valley");
  await run(page, SEED_RANDOM);
  const [me] = await stage(page, { time: 19.4, keepBots: 0, ai: false, god: true, fog: true });
  await run(page, FULL_RES);
  await weather(page, "snow", { wet: 0, puddles: 0, snowCover: 0.8 }, 2.5);
  await put(page, me!, 96.5, 64.5, 0.3, "carbine");
  await hold(page, 1);
  await frameAt(page, snap, "valley-snow", [96.5, 64.5, 16]);
  await frameAt(page, snap, "valley-snow-pool", [22.5, 56.5, 16]);
}

export const FXC_SCENARIOS: Scenarios = {
  async "fxc-pixels"(page, snap) {
    await yard(page, snap);
    await valley(page, snap);
  },
};
