/**
 * Heist's level, the Depot (src/maps/depot), as `?mode=heist` opens it: its night, a guard at each post (and kept
 * there: the stills are of the level, not of the patrols). Seven stills:
 *
 *   yard:      the yard from the dark lane: the apron's, the gate's and the forecourt's pools round the thief standing
 *              in the dark between them, the guards at the gate, the passage's mouth and the dock, the office's front
 *              — its door under its bulkhead, the lit window
 *   corridor:  the office from inside its lit corridor: the lobby and its guard behind the shut door, the doors along
 *              it, the dark offices, the back door's bulkhead outside
 *   safe-room: the safe's room, its steel door picked and open, the safe cracked, the bag in its mouth
 *   yard-dark: the same yard with the fuse box pulled: only the guards' flashlights and the moon
 *   overview:  the old depot (the west yard) at night, the guards taken out (their flashlights and the map's lamps are
 *              more than one frame's sixteen lights), no fog of war: every pool, the lot's way out
 *   east:      the east yard the same way: the garage, the counting house, the truck park, the east gate
 *   counting-house: the counting house from inside, its lamps lit: the lobby, the guard room, the counting room, the vault
 *
 * The run logs how bright the night came out, still by still (SPOTS): the ground no lamp reaches, wall tops, rooms
 * with no lamp on, the pools — the numbers Heist's night eye (client/looks/heist/night.ts) was tuned by.
 *
 * HEIST_DRY=1: the run and its log, no stills. HEIST_STILLS=yard,overview: only those stills (the run is the same).
 */
import type { Page } from "playwright-core";
import { DEPOT_SPOTS, DOORS } from "../../src/maps/depot";
import { reopen, run, type Scenarios } from "./common";
import { hold } from "./effects-kit";
import { hud } from "./looks-kit";
import { brightness, frameAt, js } from "./signature-kit";

type Snap = (n: string) => Promise<void>;
type View = [number, number, number];

/** Button bit (sim/command.ts BUTTON): Use. */
const USE = 8;
/** Where the yard's stills look from: over the drive, wide enough for the three pools and the office's front. */
const YARD: View = [33, 28.5, 26];
const CORRIDOR: View = [46.5, 11.5, 14];
const SAFE_ROOM: View = [56, 13.6, 7.5];
/** The whole depot, wall to wall: the street's near half below it, the lot above. */
const OVERVIEW: View = [32, 23.5, 42];
/** The east yard, wall to wall; the counting house from over its lobby. */
const EAST_YARD: View = [93.5, 23.5, 42];
const COUNTING_HOUSE: View = [107.5, 16, 15];
/** Where the thief stands in the yard's stills: west of the drive, in the dark between the apron's pool and the gate's. */
const IN_THE_LANE = { x: 28.5, y: 32.5 };

/** A place whose brightness the run logs: x, y (m) and the height looked at (the floor when absent). */
type Spot = readonly [number, number, number?];

/**
 * What the night's readability is judged by, still by still (the run logs each as a share of white): ground no lamp
 * reaches, a wall's top, a container's, the floor of a room with no lamp on, and a lamp's pool to hold them against.
 */
const SPOTS: Record<string, Record<string, Spot>> = {
  yard: {
    "lane (asphalt)": [31.5, 26.5],
    "yard (gravel)": [25.5, 34.5],
    "apron (concrete)": [11.5, 29.5],
    "forecourt (paving)": [36.5, 25.5],
    "warehouse wall top": [21.5, 23.5, 3],
    "container top": [18.5, 35, 3],
    "forecourt pool": [46.5, 24.5],
    "apron pool": [18.5, 28.5],
    "front door's pool": [38.2, 19.6],
  },
  overview: {
    "lane (asphalt)": [31.5, 26.5],
    "yard (gravel)": [25.5, 34.5],
    "back strip (earth)": [30.5, 6.5],
    "street (asphalt)": [10.5, 43.5],
    "perimeter wall top": [20.5, 40.5, 3],
    "dark office (boards)": [50.8, 14.4],
    "warehouse aisle (concrete)": [13.5, 16],
    "warehouse floor (concrete)": [21.5, 20.2],
    "lobby (lit)": [37.5, 14.6],
    "forecourt pool": [46.5, 24.5],
    "fuse box's pool": [11.6, 7.2],
    "back door's pool": [45.2, 7.4],
  },
};
// With the power cut: the same ground, and the middle of two guards' flashlight cones, four metres before them.
SPOTS["yard-dark"] = { ...SPOTS.yard!, "the yard guard's cone": [33.5, 25.5], "the dock guard's cone": [17.5, 31.5] };

/** The thief to (x, y), looking at `at`, standing; a moment for the world to settle round him. */
async function stand(page: Page, x: number, y: number, at: { x: number; y: number }, seconds = 0.4): Promise<void> {
  await run(page, `(() => { __scrim.teleport(${x}, ${y}); __scrim.setAim(${at.x}, ${at.y}); })()`);
  await hold(page, seconds);
}

/** E held for `seconds` where the thief stands. */
const use = (page: Page, seconds: number): Promise<number> => hold(page, seconds, { buttons: USE });

/** What the lamps, the doors and the frame are doing (the run's log). */
async function logState(page: Page, label: string): Promise<void> {
  const s = await run(
    page,
    `(() => { const g = __scrim.game; const st = g.sim.state; g.render();
      const me = g.sim.soldier(g.localId);
      return JSON.stringify({ mode: st.mode.id, map: g.sim.map.data.def.id, hour: st.env && st.env.hour, moon: st.env && st.env.moonlight,
        soldiers: st.soldiers.length, lampsDark: st.lamps.filter((l) => l !== 0).length + "/" + st.lamps.length,
        doorsOpen: st.entities.filter((e) => e.kind === "door" && e.open).length, safeOpen: st.entities.some((e) => e.kind === "safe" && e.open),
        guardsAtPosts: st.soldiers.filter((s) => s.isBot).map((s) => Math.round(s.x * 10) / 10 + "," + Math.round(s.y * 10) / 10).join(" "),
        lights: g.stats.lights, lit: me.lit, phase: st.mode.state.phase }); })()`,
  );
  console.log(`[heist-level] ${label}: ${s}`);
}

/** A still, and how bright it came out: the frame's mean luminance (0..255), and the darkest and brightest of a 4 × 3 grid of it. */
async function still(page: Page, snap: Snap, label: string, at: View): Promise<void> {
  const wanted = process.env.HEIST_STILLS?.split(",").map((n) => n.trim());
  await frameAt(page, wanted && !wanted.includes(label) ? async () => {} : snap, label, at);
  const cells: number[] = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) cells.push(await brightness(page, [i / 4, j / 3, (i + 1) / 4, (j + 1) / 3]));
  const mean = cells.reduce((a, b) => a + b, 0) / cells.length;
  console.log(`[heist-level] ${label}: luminance ${mean.toFixed(1)} (cells ${cells.map((c) => c.toFixed(0)).join(" ")})`);
  const spots = SPOTS[label];
  if (spots) console.log(`[heist-level] ${label}: ${await shares(page, at, spots)}`);
}

/** How far round a spot its brightness is taken (m): a square this far each way, so a floor's grain and a roof's beams average out. */
const SPOT_HALF = 0.8;

/** Each spot's brightness in the frame now, as a share of white (and its colour, 0..255): the mean of the square round where the camera shows it. */
async function shares(page: Page, at: View, spots: Record<string, Spot>): Promise<string> {
  const seen = JSON.parse(
    (await run(
      page,
      `(() => { const g = __scrim.game; g.render(); const c = document.getElementById("view");
        const k = document.createElement("canvas"); k.width = c.width; k.height = c.height; const x = k.getContext("2d"); x.drawImage(c, 0, 0);
        const H = g.camera.view().height, asp = c.width / c.height, [cx, cy, vh] = ${js(at)}, out = {};
        for (const [name, p] of Object.entries(${js(spots)})) {
          const lift = H / (H - (p[2] || 0)), half = Math.max(2, Math.round((${SPOT_HALF} * lift / vh) * c.height));
          const px = Math.round((0.5 + ((p[0] - cx) * lift) / (vh * asp)) * c.width), py = Math.round((0.5 + ((p[1] - cy) * lift) / vh) * c.height);
          const d = x.getImageData(px - half, py - half, 2 * half + 1, 2 * half + 1).data; let r = 0, gr = 0, b = 0;
          for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; }
          out[name] = [r, gr, b].map((v) => Math.round(v / (d.length / 4)));
        }
        return JSON.stringify(out); })()`,
    )) as string,
  ) as Record<string, [number, number, number]>;
  return Object.entries(seen)
    .map(([name, [r, g, b]]) => `${name} ${(((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255) * 100).toFixed(1)}% (${r} ${g} ${b})`)
    .join(" · ");
}

/** One frame drawn and finished by the GPU: how long it took (ms). */
const frameMs = (page: Page): Promise<number> =>
  run(
    page,
    `(() => { const g = __scrim.game; const gl = g.renderer.gl; g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      return Math.round((performance.now() - t) * 10) / 10; })()`,
  ) as Promise<number>;

export const HEIST_LEVEL_SCENARIOS: Scenarios = {
  async "heist-level"(page, shoot) {
    const snap: Snap = process.env.HEIST_DRY ? async () => {} : shoot;
    // The page as the mode opens it (its own map, night and guards), unless the run already asked for it.
    if (new URL(page.url()).searchParams.get("mode") !== "heist") await reopen(page, "mode=heist");
    await hud(page, false);
    // The guards kept at their posts (their flashlights still on): the stills are of the level, each guard where the map posts him.
    await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { godMode: true, fogOfWar: true, botsAi: false }); g.applySettings(); __scrim.camera(null); })()`);
    await hold(page, 0.5);
    await logState(page, "as it opens");

    // The yard, from the dark lane, looking up the drive at the office.
    await stand(page, IN_THE_LANE.x, IN_THE_LANE.y, { x: 36, y: 20 }, 0.8);
    await logState(page, "the yard");
    await still(page, snap, "yard", YARD);

    // The corridor: the thief half way along it, looking toward the safe room's end.
    await stand(page, 47.5, 11, { x: 56, y: 11 }, 0.8);
    await logState(page, "the corridor");
    await still(page, snap, "corridor", CORRIDOR);

    // The safe's room: its door picked (four seconds), the safe cracked (eight), a moment for its door to swing.
    const door = DOORS.safeRoom;
    await stand(page, door.tx + 0.5, door.ty - 0.8, { x: door.tx + 0.5, y: door.ty + 2 });
    await use(page, 4.3);
    await hold(page, 0.2);
    await stand(page, DEPOT_SPOTS.atSafe.x, DEPOT_SPOTS.atSafe.y, DEPOT_SPOTS.safe);
    await use(page, 8.3);
    await hold(page, 1.4);
    await logState(page, "the safe's room");
    await still(page, snap, "safe-room", SAFE_ROOM);

    // The counting house from inside, the thief in its lobby; then the east yard wall to wall (east-plan.ts), no fog.
    await stand(page, 100.5, 20.5, { x: 110, y: 16 }, 1);
    await logState(page, "the counting house");
    await still(page, snap, "counting-house", COUNTING_HOUSE);
    await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: false }); g.applySettings(); })()`);
    await stand(page, DEPOT_SPOTS.streetEast.x - 6, DEPOT_SPOTS.streetEast.y, { x: 110, y: 44 }, 1);
    await run(page, `__scrim.camera(${js({ x: EAST_YARD[0], y: EAST_YARD[1], viewHeight: EAST_YARD[2] })})`);
    await logState(page, "the east yard");
    await still(page, snap, "east", EAST_YARD);
    await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: true }); g.applySettings(); __scrim.camera(null); })()`);

    // The fuse box pulled (two and a half seconds), then the same yard.
    await stand(page, DEPOT_SPOTS.atFuseBox.x, DEPOT_SPOTS.atFuseBox.y, DEPOT_SPOTS.fuseBox);
    await use(page, 2.8);
    await stand(page, IN_THE_LANE.x, IN_THE_LANE.y, { x: 36, y: 20 }, 1.2);
    await logState(page, "the yard, the power cut");
    await still(page, snap, "yard-dark", YARD);

    // The whole depot: the power back (a second at the box, then the lamps' stutter), the guards out, no fog of war.
    await stand(page, DEPOT_SPOTS.atFuseBox.x, DEPOT_SPOTS.atFuseBox.y, DEPOT_SPOTS.fuseBox);
    await hold(page, 0.2);
    await use(page, 1.3);
    await run(
      page,
      `(() => { const g = __scrim.game; for (const b of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(b.id);
        Object.assign(g.settings, { fogOfWar: false }); g.applySettings(); })()`,
    );
    await stand(page, DEPOT_SPOTS.start.x, DEPOT_SPOTS.start.y, { x: 30, y: 44.5 }, 3);
    await run(page, `__scrim.camera(${js({ x: OVERVIEW[0], y: OVERVIEW[1], viewHeight: OVERVIEW[2] })})`);
    console.log(`[heist-level] the overview's frame: ${await frameMs(page)} ms`);
    await logState(page, "the overview");
    await still(page, snap, "overview", OVERVIEW);
  },
};
