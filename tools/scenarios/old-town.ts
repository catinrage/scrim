/**
 * Old Town (src/maps/old-town), the base-war map: six stills.
 *
 *   plan:    the whole map from high above in the afternoon, no fog of war — the two bases, the three lanes, the pads
 *   base:    the west base: its gates, the spine, the HQ's apron, the build grids
 *   plaza:   the central plaza: the avenue's loop, the island and its pad, the clock streets
 *   pad:     the Top lane's west pad in its square, the lane and the stalls beside it
 *   alley:   the dog-leg alley at play height, between the Top lane and the avenue
 *   night:   the Mid avenue at night, its lamps and palms, the west pad's square
 *
 * The world stands still (no bots, the player alone). OLD_TOWN_STILLS=plan,base: only those.
 */
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT } from "../../src/client/camera";
import { OLD_TOWN_SIZE } from "../../src/maps/old-town";
import { fail, run, warmUp, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

const AFTERNOON = 16;

interface Still {
  readonly name: string;
  readonly at: { readonly x: number; readonly y: number };
  readonly aim: { readonly x: number; readonly y: number };
  readonly hour: number | "night";
  /** The view's height (tiles; absent: the play camera's own), and the point it is held over. */
  readonly view?: number;
  readonly pin?: { readonly x: number; readonly y: number };
  readonly fog: boolean;
}

const STILLS: readonly Still[] = [
  { name: "plan", at: { x: 16.5, y: 40.5 }, aim: { x: 40, y: 40 }, hour: AFTERNOON, view: OLD_TOWN_SIZE.h + 2, pin: { x: OLD_TOWN_SIZE.w / 2, y: OLD_TOWN_SIZE.h / 2 }, fog: false },
  { name: "base", at: { x: 16.5, y: 44.5 }, aim: { x: 30, y: 44 }, hour: AFTERNOON, view: 46, pin: { x: 22, y: 60 }, fog: false },
  { name: "plaza", at: { x: 104, y: 47 }, aim: { x: 104, y: 60 }, hour: AFTERNOON, view: 34, pin: { x: 104, y: 60 }, fog: false },
  { name: "pad", at: { x: 60.5, y: 26.5 }, aim: { x: 62, y: 15 }, hour: AFTERNOON, view: 24, pin: { x: 64, y: 21 }, fog: false },
  { name: "alley", at: { x: 86.5, y: 30.5 }, aim: { x: 95, y: 39.5 }, hour: AFTERNOON, fog: true },
  { name: "night", at: { x: 66.5, y: 57.5 }, aim: { x: 62, y: 47 }, hour: "night", view: 24, fog: true },
];

export const OLD_TOWN_SCENARIOS: Scenarios = {
  async "old-town"(page, snap) {
    const id = await run(page, `__scrim.game.sim.map.data.def.id`);
    if (id !== "old-town") fail(`old-town: the page is on "${String(id)}", not on old-town`);
    await run(page, `(() => { const g = __scrim.game; const a = g.authority ?? g.sim; for (const s of a.state.soldiers.filter((s) => s.isBot)) a.removeSoldier(s.id); document.getElementById("ui").style.visibility = "hidden"; })()`);
    const wanted = process.env.OLD_TOWN_STILLS?.split(",").map((n) => n.trim());
    for (const s of STILLS) {
      if (wanted && !wanted.includes(s.name)) continue;
      const camera = s.view ? { ...s.pin, viewHeight: s.view, height: (CAMERA_HEIGHT * s.view) / BASE_VIEW_HEIGHT } : (s.pin ?? null);
      await run(
        page,
        `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: ${s.fog}, godMode: true, botsAi: false }); g.applySettings();
          __scrim.timeOfDay(${js(s.hour)}); __scrim.teleport(${s.at.x}, ${s.at.y}); __scrim.setAim(${s.aim.x}, ${s.aim.y});
          __scrim.camera(${js(camera)}); })()`,
      );
      await run(page, `__scrim.debugStep(${s.hour === "night" ? 1.6 : 1.2})`);
      await warmUp(page);
      await snap(s.name);
    }
    await run(page, `__scrim.camera(null)`);
  },
};
