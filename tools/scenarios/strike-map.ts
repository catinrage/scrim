/**
 * Dust Strike (src/maps/dust-strike), Strike's first map: six stills.
 *
 *   plan:     the whole map from high above in the afternoon, no fog of war — a plan a player could learn it from
 *   site-a:   Site A, whole, no fog of war: the terrace, its square, the long stack, the parapet over A Long, the ramp
 *   site-b:   Site B the same way: the walled court, its arcade, its square, the well, the tunnels' mouth
 *   mid:      the middle at play height: the crates, the stairs to the short way, the lower tunnels, the doors
 *   tunnels:  the upper tunnels at play height: dark, its pillars and the mouth into B still to be read
 *   night:    A Long at night — the ramp, the parapet, the pit, the darkest corner of the map — with the lamps
 *
 * The world stands still (no bots, the player alone) and the hour is the afternoon's (16): the map names no hour of
 * its own. Each still logs how long its frame took the GPU. STRIKE_STILLS=plan,mid: only those.
 */
import type { Page } from "playwright-core";
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT } from "../../src/client/camera";
import { ENTRANCES, STRIKE_SIZE, STRIKE_SPOTS } from "../../src/maps/dust-strike";
import { fail, run, warmUp, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

/** The afternoon the map is shown in. */
const AFTERNOON = 16;

interface Still {
  readonly name: string;
  /** Where the player stands, and what it looks at. */
  readonly at: { readonly x: number; readonly y: number };
  readonly aim: { readonly x: number; readonly y: number };
  readonly hour: number | "night";
  /**
   * The view's height (tiles; absent: the play camera's own, 15) — the camera as much higher as the view is taller, so
   * the walls lean as they do in play. `pin`: the camera held over this point instead of following the player.
   */
  readonly view?: number;
  readonly pin?: { readonly x: number; readonly y: number };
  readonly fog: boolean;
}

const STILLS: readonly Still[] = [
  // The whole map, no fog of war: the camera high over its middle.
  { name: "plan", at: STRIKE_SPOTS.attackers, aim: STRIKE_SPOTS.topMid, hour: AFTERNOON, view: STRIKE_SIZE.h + 2, pin: { x: STRIKE_SIZE.w / 2, y: STRIKE_SIZE.h / 2 }, fog: false },
  // The sites, each whole on the screen, no fog of war: what is built there, not what one pair of eyes sees of it.
  { name: "site-a", at: { x: 60.5, y: 27.5 }, aim: ENTRANCES.A.ramp, hour: AFTERNOON, view: 21, pin: { x: 63, y: 28 }, fog: false },
  { name: "site-b", at: { x: 15.5, y: 23.5 }, aim: ENTRANCES.B.tunnels, hour: AFTERNOON, view: 21, pin: { x: 17, y: 22.5 }, fog: false },
  // The middle as it is played: beside the lower tunnels' way in, looking up the lane through the doors.
  { name: "mid", at: { x: 37.5, y: 45.5 }, aim: { x: 39.5, y: 34 }, hour: AFTERNOON, fog: true },
  // The upper tunnels as they are played: in from the stairs, looking across the hall at the mouth.
  { name: "tunnels", at: { x: 20.5, y: 41.5 }, aim: { x: 18.5, y: 31.5 }, hour: AFTERNOON, fog: true },
  // A Long at night, as it is played: at the head of the lane, looking at the ramp.
  { name: "night", at: { x: 78.5, y: 30.5 }, aim: { x: 70.5, y: 26.5 }, hour: "night", view: 19, fog: true },
];

/** One frame drawn and finished by the GPU: how long it took (ms). */
const frameMs = (page: Page): Promise<number> =>
  run(
    page,
    `(() => { const g = __scrim.game; const gl = g.renderer.gl; g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      return Math.round((performance.now() - t) * 10) / 10; })()`,
  ) as Promise<number>;

async function shoot(page: Page, snap: (name: string) => Promise<void>, s: Still): Promise<void> {
  const camera = s.view ? { ...s.pin, viewHeight: s.view, height: (CAMERA_HEIGHT * s.view) / BASE_VIEW_HEIGHT } : (s.pin ?? null);
  await run(
    page,
    `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: ${s.fog}, godMode: true, botsAi: false }); g.applySettings();
      __scrim.timeOfDay(${js(s.hour)}); __scrim.teleport(${s.at.x}, ${s.at.y}); __scrim.setAim(${s.aim.x}, ${s.aim.y});
      __scrim.camera(${js(camera)}); })()`,
  );
  // A moment for the camera to come to rest over him, and the lamps to settle to the hour.
  await run(page, `__scrim.debugStep(${s.hour === "night" ? 1.6 : 1.2})`);
  await warmUp(page);
  const stats = JSON.parse((await run(page, `JSON.stringify(__scrim.game.stats)`)) as string) as { lights: number; entities: number };
  console.log(`[strike-map] ${s.name}: frame ${await frameMs(page)} ms, ${stats.lights} lights, ${stats.entities} entities drawn`);
  await snap(s.name);
}

export const STRIKE_MAP_SCENARIOS: Scenarios = {
  async "strike-map"(page, snap) {
    const id = await run(page, `__scrim.game.sim.map.data.def.id`);
    if (id !== "dust-strike") fail(`strike-map: the page is on "${String(id)}", not on dust-strike`);
    // A still world: no bots, no HUD.
    await run(page, `(() => { const g = __scrim.game; for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); document.getElementById("ui").style.visibility = "hidden"; })()`);
    const wanted = process.env.STRIKE_STILLS?.split(",").map((n) => n.trim());
    for (const s of STILLS) if (!wanted || wanted.includes(s.name)) await shoot(page, snap, s);
    await run(page, `__scrim.camera(null)`);
  },
};
