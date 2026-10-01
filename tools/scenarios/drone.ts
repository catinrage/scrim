/**
 * The drone's scenario (docs/tracks/drone.md), on Dust Valley:
 *
 * - `launch`: the base's drone station at noon — the table with its quad charging on the pad; E, the soldier behind
 *   the table, the quad lifting off it, the camera gliding over as the feed comes up; the feed over the base at noon,
 *   golden hour and night; let go, the drone flying home to the pad.
 * `DRONE_ONLY` (comma-separated part names) shoots a part of it.
 *
 * The page is Dust Valley's: the player is a raider (team 0)... the task force (team 1) holds the west, where its
 * station is (42.5, 91.5, beside the ops hut by the helipad).
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, warmUp, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

/** The task force's station (sim placement at 42.5, 91.5, facing north). */
const STATION = { x: 42.5, y: 91.5 } as const;

const USE = 8;
const FIRE = 1;
const NEXT = 1 << 6;
const PREV = 1 << 7;

/** Step `seconds` tick by tick with the local player's command forced (null: none), then render. */
const hold = (page: Page, seconds: number, cmd: Record<string, unknown> | null = null): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; const before = g.forced; ${cmd ? `g.forced = { ...before, ...${js(cmd)} };` : ""} try { for (let t = 0; t < ${seconds} - 1e-9; t += 1 / 64) g.advance(1 / 64, false); } finally { g.forced = before; } g.render(); })()`);

async function tap(page: Page, buttons: number): Promise<void> {
  await hold(page, 1 / 64, { buttons });
  await hold(page, 1 / 64, { buttons: 0 });
}

const feed = (page: Page): Promise<Record<string, number | string> | null> => run(page, "__scrim.ext.drone.feed()") as Promise<Record<string, number | string> | null>;

/** A still world on Dust Valley: no bots, no drones out, the AI off, the player unhurt; the hour. */
async function onValley(page: Page, time: string): Promise<void> {
  const id = await run(page, `__scrim.game.sim.map.data.def.id`);
  if (id !== "dust-valley") await reopen(page, "map=dust-valley");
  await run(page, `(() => { const g = __scrim.game; g.puppets.clear(); for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); for (const e of g.sim.state.entities.filter((e) => e.kind === "drone")) g.sim.world.remove(e, "scenario"); for (const st of g.sim.state.entities.filter((e) => e.kind === "drone-station")) Object.assign(st, { docked: true, drone: -1, restock: 0, battery: 75, bombs: 4 }); Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: true }); g.applySettings(); __scrim.timeOfDay(${js(time)}); })()`);
}

/** The drone soldier `id` flies (or last flew): where it is. */
const droneOf = (page: Page, id: number): Promise<{ x: number; y: number; z: number } | undefined> =>
  run(page, `__scrim.ext.drone.drones().find((d) => d.pilot === ${id} || d.owner === ${id})`) as Promise<{ x: number; y: number; z: number } | undefined>;

async function launch(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await run(page, `__scrim.teleport(${STATION.x}, ${STATION.y + 1.6})`);
  await run(page, `__scrim.setAim(${STATION.x}, ${STATION.y - 6})`);
  await hold(page, 0.3);
  await run(page, `__scrim.camera(${js({ x: STATION.x, y: STATION.y + 0.4, viewHeight: 5 })})`);
  await hold(page, 0.05);
  await warmUp(page);
  await snap("station-noon");
  await tap(page, USE);
  const f = await feed(page);
  console.log(`[drone] launched: ${js(f)}`);
  if (!f) fail("E at the station did not launch its drone");
  await run(page, `__scrim.camera(${js({ x: STATION.x, y: STATION.y + 0.3, viewHeight: 6 })})`);
  await hold(page, 0.7);
  await snap("station-liftoff");
  await run(page, "__scrim.camera(null)");
  await hold(page, 1.2);
  await snap("feed-rising");
  await hold(page, 2.5);
  // Out over the base, north-west toward the square.
  await hold(page, 2.2, { moveX: -0.5, moveY: -0.85 });
  await hold(page, 1.2);
  await snap("feed-noon");
  await run(page, `__scrim.timeOfDay("golden")`);
  await hold(page, 0.3);
  await snap("feed-golden");
  await run(page, `__scrim.timeOfDay("night")`);
  await hold(page, 0.3);
  await snap("feed-night");
  await run(page, `__scrim.timeOfDay("noon")`);
  console.log(`[drone] feed: ${js(await feed(page))}`);
  await tap(page, USE);
  await hold(page, 0.6);
  await snap("released");
}

/** A bot of team `team` at (x, y) facing `aim`: its id (a puppet once it is given a command). */
const bot = (page: Page, name: string, team: number, x: number, y: number, aim: number): Promise<number> =>
  run(page, `__scrim.game.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true, x: ${x}, y: ${y}, aim: ${aim} }).id`) as Promise<number>;

/** Give soldier `id` the drone kit, raised. */
const giveKit = (page: Page, id: number): Promise<unknown> => run(page, `__scrim.game.sim.give(${id}, "drone")`);

/** Drive puppet `id` with command `cmd` (null: let it go). */
const puppet = (page: Page, id: number, cmd: Record<string, unknown> | null): Promise<unknown> =>
  run(page, cmd ? `__scrim.game.puppets.set(${id}, ${js(cmd)})` : `__scrim.game.puppets.delete(${id})`);

/** The open ground west of the helipad on Dust Valley, where the kit is launched. */
const FIELD = { x: 29.5, y: 71.5 } as const;

async function kit(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  const me = (await run(page, "__scrim.game.localId")) as number;
  await run(page, `__scrim.teleport(${FIELD.x}, ${FIELD.y})`);
  await run(page, `__scrim.setAim(${FIELD.x + 5}, ${FIELD.y - 1})`);
  await giveKit(page, me);
  await hold(page, 0.6);
  await run(page, `__scrim.camera(${js({ x: FIELD.x + 0.5, y: FIELD.y, viewHeight: 6 })})`);
  await hold(page, 0.45, { buttons: FIRE });
  await snap("kit-setting-down");
  await hold(page, 0.5, { buttons: FIRE });
  await hold(page, 0.2);
  const f = await feed(page);
  console.log(`[drone] kit launched: ${js(f)}`);
  if (!f) fail("the kit did not launch the drone");
  await hold(page, 0.35);
  await snap("kit-liftoff");
  await hold(page, 0.6);
  await snap("kit-climbing");
  await run(page, "__scrim.camera(null)");
  await hold(page, 3);
  await snap("kit-feed");
  await tap(page, USE);
  await hold(page, 0.4);
}

/** A teammate bot flies a kit's drone while the player watches from beside it: the drone seen from outside. */
async function outside(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await run(page, `__scrim.teleport(${FIELD.x - 2}, ${FIELD.y + 2})`);
  await run(page, `__scrim.setAim(${FIELD.x + 3}, ${FIELD.y})`);
  const pilot = await bot(page, "Hawk", 0, FIELD.x, FIELD.y, 0);
  await giveKit(page, pilot);
  await hold(page, 0.6);
  await puppet(page, pilot, { aimAngle: 0, aimDist: 3, buttons: FIRE });
  await hold(page, 1.0);
  await puppet(page, pilot, { aimAngle: 0, aimDist: 12 });
  await hold(page, 1.2);
  await run(page, `__scrim.camera(${js({ x: FIELD.x + 0.7, y: FIELD.y, viewHeight: 5 })})`);
  await hold(page, 0.05);
  await snap("outside-liftoff");
  await hold(page, 3.2);
  // Its pilot kneeling over the controller, the drone climbing away over it.
  await run(page, `__scrim.camera(${js({ x: FIELD.x, y: FIELD.y, viewHeight: 4 })})`);
  await hold(page, 0.05);
  await snap("pilot-kneeling");
  // Flown about: the drone leaning into a push, seen close.
  await puppet(page, pilot, { aimAngle: 0, aimDist: 12, moveX: 1, moveY: -0.2 });
  await hold(page, 0.6);
  const d = (await droneOf(page, pilot))!;
  await run(page, `__scrim.camera(${js({ x: d.x, y: d.y, viewHeight: 4.5 })})`);
  await hold(page, 0.02);
  await snap("outside-close-noon");
  await puppet(page, pilot, { aimAngle: 0, aimDist: 12 });
  await hold(page, 1.2);
  await run(page, `__scrim.timeOfDay("golden")`);
  const g = (await droneOf(page, pilot))!;
  await run(page, `__scrim.camera(${js({ x: g.x + 1, y: g.y + 1, viewHeight: 9 })})`);
  await hold(page, 0.05);
  await snap("outside-golden-shadow");
  await run(page, `__scrim.timeOfDay("night")`);
  await run(page, `__scrim.camera(${js({ x: g.x, y: g.y, viewHeight: 5 })})`);
  for (let i = 0; i < 40; i++) {
    await hold(page, 1 / 64);
    const lit = await run(page, "(() => { const e = __scrim.game.sim.state.entities.find((e) => e.kind === 'drone'); return e ? (__scrim.game.sim.state.time % 1.1) < 0.07 : false; })()");
    if (lit) break;
  }
  await snap("outside-close-night");
  await run(page, "__scrim.camera(null)");
  await puppet(page, pilot, null);
}

/**
 * The camera as an eye and the clamp: over the helipad with three enemies in the open and one in the ops hut — the
 * brackets round those it sees, the radar showing them to the team; a grenade let go, falling, going off.
 */
async function spot(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await run(page, `__scrim.teleport(${STATION.x}, ${STATION.y + 1.6})`);
  await hold(page, 0.2);
  await tap(page, USE);
  // Three of the enemy out on the pad, one in the ops hut (roofed): the camera sees the three.
  await bot(page, "Kite", 1, 39.5, 80.5, 0);
  await bot(page, "Wren", 1, 43.5, 78.5, 2);
  await bot(page, "Rook", 1, 37.5, 76.5, -1);
  await bot(page, "Hidden", 1, 35.5, 91.5, 0);
  await run(page, `__scrim.setAim(${STATION.x - 2}, ${STATION.y - 16})`);
  await hold(page, 3.8);
  await hold(page, 1.1, { moveX: -0.25, moveY: -1 });
  await hold(page, 1.6);
  const d = (await feed(page))!;
  await run(page, `__scrim.setAim(${d.x as number}, ${(d.y as number) - 3})`);
  await hold(page, 0.7);
  const seen = await run(page, `JSON.stringify(__scrim.game.sim.state.sightings.filter((s) => s.team === 0).map((s) => [s.id, s.seen]))`);
  console.log(`[drone] the raiders see: ${seen} from ${js(d)}`);
  await snap("feed-spotted");
  // Let one go: it falls, and goes off.
  const blasts = (await run(page, "__scrim.ext.effects.stats().events.explode ?? 0")) as number;
  await tap(page, FIRE);
  await hold(page, 0.55);
  await snap("drop-falling");
  for (let i = 0; i < 200; i++) {
    await hold(page, 1 / 64);
    if (((await run(page, "__scrim.ext.effects.stats().events.explode ?? 0")) as number) > blasts) break;
  }
  await hold(page, 0.05);
  await snap("drop-blast");
  await hold(page, 1);
  await snap("drop-after");
  await tap(page, USE);
}

/**
 * Shot down: the player flies the station's drone over an enemy with the AI on — its rounds crack into the airframe
 * (the hull's row flashing), it goes down, the feed cuts to snow and back to the soldier; then from outside, a friend's
 * drone brought down by the same enemy: falling in smoke, the crash, the wreck. And the static as the link stretches.
 */
async function shot(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await run(page, `__scrim.teleport(${STATION.x}, ${STATION.y + 1.6})`);
  await hold(page, 0.2);
  await tap(page, USE);
  await run(page, `__scrim.setAim(${STATION.x}, ${STATION.y - 30})`);
  await hold(page, 3.8);
  await hold(page, 1.6, { moveY: -1 });
  await hold(page, 1.4);
  const at = (await feed(page))!;
  // An enemy on the pad under it, its AI on: it sees the drone and shoots it down.
  const gunner = await bot(page, "Kite", 1, (at.x as number) + 5, (at.y as number) - 3, Math.PI);
  await run(page, `(() => { const g = __scrim.game; g.settings.botsAi = true; g.applySettings(); })()`);
  let hit = false;
  for (let i = 0; i < 64 * 6 && !hit; i++) {
    await hold(page, 1 / 64);
    hit = ((await run(page, "__scrim.ext.drone.feed()?.hp ?? 40")) as number) < 40;
  }
  await hold(page, 0.05);
  await snap("shot-hit");
  let lost = false;
  for (let i = 0; i < 64 * 8 && !lost; i++) {
    await hold(page, 1 / 64);
    lost = (await run(page, "__scrim.ext.drone.feed()")) === null;
  }
  console.log(`[drone] shot down: ${lost}`);
  if (!lost) fail("the enemy did not bring the drone down");
  await hold(page, 0.05);
  await snap("shot-down-static");
  await hold(page, 0.9);
  await snap("shot-back-to-soldier");
  await run(page, `(() => { const g = __scrim.game; g.settings.botsAi = false; g.applySettings(); })()`);
  await run(page, `__scrim.game.sim.removeSoldier(${gunner})`);
  // From outside: a friend's drone over the field, the same enemy bringing it down.
  await run(page, `__scrim.teleport(${FIELD.x - 2}, ${FIELD.y + 2})`);
  await run(page, `__scrim.setAim(${FIELD.x + 3}, ${FIELD.y})`);
  const pilot = await bot(page, "Hawk", 0, FIELD.x, FIELD.y, 0);
  await giveKit(page, pilot);
  await hold(page, 0.6);
  await puppet(page, pilot, { aimAngle: 0, aimDist: 3, buttons: FIRE });
  await hold(page, 1.0);
  await puppet(page, pilot, { aimAngle: 0, aimDist: 12 });
  await hold(page, 3.5);
  await puppet(page, pilot, { aimAngle: 0, aimDist: 12, moveX: 1 });
  await hold(page, 1.0);
  await puppet(page, pilot, { aimAngle: 0, aimDist: 12 });
  await hold(page, 1.2);
  const d = (await droneOf(page, pilot))!;
  const shooter = await bot(page, "Kite", 1, d.x + 7, d.y + 4, Math.PI);
  await run(page, `(() => { const g = __scrim.game; g.settings.botsAi = true; g.applySettings(); })()`);
  let falling = false;
  for (let i = 0; i < 64 * 8 && !falling; i++) {
    await hold(page, 1 / 64);
    falling = ((await run(page, `__scrim.ext.drone.drones().find((x) => x.owner === ${pilot})?.mode`)) as string) === "fall";
  }
  await run(page, `(() => { const g = __scrim.game; g.settings.botsAi = false; g.applySettings(); })()`);
  await hold(page, 0.35);
  const f = (await droneOf(page, pilot))!;
  await run(page, `__scrim.camera(${js({ x: f.x, y: f.y, viewHeight: 7 })})`);
  await hold(page, 0.02);
  await snap("outside-falling");
  let crashed = false;
  for (let i = 0; i < 64 * 3 && !crashed; i++) {
    await hold(page, 1 / 64);
    crashed = ((await run(page, `__scrim.ext.drone.drones().find((x) => x.owner === ${pilot})?.mode`)) as string) === "wreck";
  }
  await hold(page, 0.06);
  const w = (await droneOf(page, pilot))!;
  await run(page, `__scrim.camera(${js({ x: w.x, y: w.y, viewHeight: 5 })})`);
  await hold(page, 0.02);
  await snap("outside-crash");
  await hold(page, 2.5);
  await snap("outside-wreck");
  await run(page, "__scrim.camera(null)");
  await run(page, `__scrim.game.sim.removeSoldier(${shooter})`);
}

/** The static rising as the link stretches: the station's drone flown out toward the edge of its reach. */
async function reach(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await run(page, `__scrim.teleport(${STATION.x}, ${STATION.y + 1.6})`);
  await hold(page, 0.2);
  await tap(page, USE);
  await hold(page, 3.8);
  let f = (await feed(page))!;
  for (let i = 0; i < 64 * 12 && (f.static as number) < 0.45; i++) {
    await hold(page, 1 / 64, { moveX: 0.55, moveY: -0.85 });
    f = (await feed(page)) ?? f;
  }
  await run(page, `__scrim.setAim(${(f.x as number) + 2}, ${(f.y as number) - 3})`);
  await hold(page, 0.1);
  console.log(`[drone] at the edge: ${js(await feed(page))}`);
  await snap("feed-static");
  await tap(page, USE);
}

const PARTS: Readonly<Record<string, (page: Page, snap: (name: string) => Promise<void>) => Promise<void>>> = { launch, kit, outside, spot, shot, reach };

export const DRONE_SCENARIOS: Scenarios = {
  async drone(page, snap) {
    const only = (process.env.DRONE_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    for (const [name, part] of Object.entries(PARTS)) if (only.length === 0 || only.includes(name)) await part(page, snap);
  },
};
