/**
 * The flashlight as a lamp on the shoulder (sim/lamp.ts; its look client/looks/equipment/flashlight.ts, its light
 * client/rig/lamp-light.ts) and the soft cones every light now has (core/light-cone.ts): stills at night, each with
 * what the sim says of it (`[flashlight] ok: …`; a check that fails fails the run).
 *
 *   1-shoulder  Dust Yard at night, the moon low: the player's light on, from the lamp on its left shoulder — the pool
 *               starting ahead of its feet, stretching out as an ellipse —, an enemy standing lit in it
 *   2-crouched  the same, the player crouched: the lamp lower, its pool nearer
 *   3-edge      the beam's side close up: its edge a soft gradient, no line
 *   4-lamp      the lamp close up, its light on: the lens burning, a faint glare
 *   5-ground    the flashlight taken off with K, lying on the sand (by day, to be seen)
 *   6-smoke     the beam into a smoke cloud: the cloud lit where the beam enters it
 *   6-mist      the beam in a night's mist: the shaft it lights through the air (weather-mist.ts, the same soft cone)
 *   7-car       Dust Valley at night: a pickup's headlamps from their own bulbs down the road
 *   7-car-mist  the same in a mist: the headlamps' shafts down the road
 *   8-heist     Heist's depot at night: the guards' duty lights across the yard, on its asphalt
 *   8-room      the depot's lobby with its lamps cut: the lobby guard's beam across the dark room, the thief in it
 *   9-nightfall Nightfall at midnight on the Depot: the survivors' lights
 *
 * FLASH_ONLY=1-shoulder,7-car: only those stills (and only the pages they need are opened). Every still is written
 * whatever the run's checks say; a check that fails fails the run.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { noSmoke, oneCloud } from "./smoke-lights";
import { frameAt, js, put, stage } from "./signature-kit";
import { weatherNow } from "./weather";

type Snap = (n: string) => Promise<void>;

/** Button bits (sim/command.ts BUTTON): F, crouch, E. */
const F = 1 << 5;
const CROUCH = 1 << 11;
const USE = 1 << 3;
/** "The moon low": a sliver. */
const MOON_LOW = 0.15;
/** Where the player stands (Dust Yard's courtyard: clear sand east of it) and where its foe does, in its beam. */
const ME = { x: 21.5, y: 12.5 } as const;
const FOE = { x: 28, y: 13.6 } as const;

const wanted = (label: string): boolean => {
  const only = process.env.FLASH_ONLY?.split(",").map((n) => n.trim());
  return !only || only.includes(label);
};
const anyOf = (...labels: string[]): boolean => labels.some(wanted);

function check(ok: boolean, label: string): void {
  console.log(`[flashlight] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** A still, when it is wanted: the camera pinned at `at` (x, y, view height) or following. */
async function still(page: Page, snap: Snap, label: string, at: [number, number, number] | null): Promise<void> {
  if (wanted(label)) await frameAt(page, snap, label, at);
}

/** Press F once (a tick down, a tick up): the light switched as a player switches it. */
async function pressF(page: Page): Promise<void> {
  await hold(page, 1 / 64, { buttons: F });
  await hold(page, 1 / 64, { buttons: 0 });
}

/** What the sim says of soldier `id`: its light, lit, exposure, crouch, and its lamp's place (sim/lamp.ts). */
const facts = (page: Page, id: number) =>
  get<{ flashlight: boolean; lit: boolean; exposure: number; crouch: number; items: string[] }>(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${id}); return { flashlight: s.flashlight, lit: s.lit, exposure: Math.round(s.exposure * 100) / 100, crouch: s.crouch, items: s.items.map((i) => i.def) }; })()`,
  );

/** Dust Yard at night: the player and one foe, everyone else gone, the AI off, the moon low. */
async function yardNight(page: Page): Promise<[number, number]> {
  const id = await run(page, `__scrim.game.sim.map.data.def.id`);
  if (id !== "dust-yard") await reopen(page, "map=dust-yard");
  const [me, foe] = (await stage(page, { time: "night", keepBots: 1, ai: false, god: true })) as [number, number];
  await run(page, `(() => { const g = __scrim.game; g.settings.moonlight = ${MOON_LOW}; g.applySettings(); })()`);
  await put(page, foe!, FOE.x, FOE.y, Math.PI);
  await put(page, me, ME.x, ME.y, 0);
  await run(page, `(() => { const g = __scrim.game; for (const id of ${js([me, foe])}) { const s = g.sim.soldier(id); s.flashlight = false; s.spawnGuard = 0; } g.puppets.set(${foe}, {}); })()`);
  await run(page, `__scrim.setAim(${ME.x + 12}, ${ME.y})`);
  await hold(page, 0.4);
  return [me, foe!];
}

async function yard(page: Page, snap: Snap): Promise<void> {
  const [me, foe] = await yardNight(page);
  const view: [number, number, number] = [ME.x + 5, ME.y, 13];
  await pressF(page);
  await hold(page, 0.3);
  await warmUp(page);
  const mine = await facts(page, me);
  const theirs = await facts(page, foe);
  console.log(`[flashlight] the player: ${js(mine)}; the foe: ${js(theirs)}`);
  check(mine.flashlight && mine.items.includes("flashlight"), "the player wears the flashlight and its light is on (F)");
  check(theirs.lit, "the foe standing 6.6 m down the beam is lit");
  await still(page, snap, "1-shoulder", view);
  await still(page, snap, "3-edge", [ME.x + 4.2, ME.y + 2.4, 6]);
  await still(page, snap, "4-lamp", [ME.x + 0.15, ME.y - 0.15, 2.2]);

  // Crouched: the lamp lower, the pool nearer.
  if (wanted("2-crouched")) {
    await hold(page, 0.5, { buttons: CROUCH });
    const low = await facts(page, me);
    console.log(`[flashlight] crouched: ${js(low)}`);
    check(low.crouch > 0.95, "the player crouched");
    await still(page, snap, "2-crouched", view);
    await hold(page, 0.4, { buttons: 0 });
  }

  // The beam into a smoke cloud.
  if (wanted("6-smoke")) {
    await oneCloud(page, ME.x + 6.5, ME.y, 2.6);
    await put(page, foe, 40, 30, 0);
    await hold(page, 0.2);
    await still(page, snap, "6-smoke", [ME.x + 5, ME.y, 13]);
    await noSmoke(page);
  }

  // The beam in the mist: its shaft through the air.
  if (wanted("6-mist")) {
    await put(page, foe, 40, 30, 0);
    await weatherNow(page, "mist");
    await still(page, snap, "6-mist", [ME.x + 5, ME.y, 13]);
    await weatherNow(page, "clear");
  }

  // Taken off with K (the drop-gear key: Command.dropGear, the shoulder's slot), lying on the sand at dusk.
  if (wanted("5-ground")) {
    await run(page, `__scrim.timeOfDay("noon")`);
    await hold(page, 1 / 64, { dropGear: 3 });
    await hold(page, 0.8, { buttons: 0 });
    const after = await facts(page, me);
    const at = await get<{ x: number; y: number } | null>(
      page,
      `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); for (const id of g.sim.world.near(me.x, me.y, 4, 0x7fffffff, [])) { const e = g.sim.world.get(id); if (e && e.item && e.item.def === "flashlight") return { x: e.x, y: e.y }; } return null; })()`,
    );
    console.log(`[flashlight] dropped: ${js(after)}, lying at ${js(at)}`);
    check(!after.flashlight && !after.items.includes("flashlight"), "K took the flashlight off: its light is out");
    check(at !== null, "the flashlight lies on the sand");
    await run(page, `__scrim.teleport(${ME.x - 1.5}, ${ME.y + 1.2})`);
    await hold(page, 0.1);
    if (at) await still(page, snap, "5-ground", [at.x, at.y, 2.4]);
  }
}

/** Dust Valley at night: a pickup with the player at its wheel, its headlamps on down the road. */
async function car(page: Page, snap: Snap): Promise<void> {
  // (The highway's straight east of the base: tools/scenarios/vehicles.ts ROAD.)
  const ROAD = { x: 84, y: 66.5 } as const;
  await reopen(page, "map=dust-valley");
  await run(page, `(() => { const g = __scrim.game; g.restart(); for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: false }); g.applySettings(); g.sim.removeVehicles(); __scrim.timeOfDay("night"); g.settings.moonlight = ${MOON_LOW}; g.applySettings(); })()`);
  await run(page, `__scrim.game.sim.spawnVehicle("pickup", ${ROAD.x}, ${ROAD.y}, 0)`);
  await run(page, `__scrim.teleport(${ROAD.x + 0.25}, ${ROAD.y - 1.6})`);
  await hold(page, 0.1);
  await hold(page, 1 / 64, { buttons: USE });
  await hold(page, 0.3, { buttons: 0 });
  const seat = await get<number>(page, `__scrim.game.sim.soldier(__scrim.game.localId).seat`);
  check(seat >= 0, "the player is at the pickup's wheel");
  await hold(page, 0.3);
  await warmUp(page);
  await still(page, snap, "7-car", [ROAD.x + 8, ROAD.y, 20]);
  // The same in a night's mist, the street's lamps cut: the shafts the headlamps light down the road.
  if (wanted("7-car-mist")) {
    await run(page, `(() => { const st = __scrim.game.sim.state; st.lamps = st.lamps.map(() => 2); })()`);
    await weatherNow(page, "mist");
    await still(page, snap, "7-car-mist", [ROAD.x + 8, ROAD.y, 20]);
    await weatherNow(page, "clear");
  }
}

/** Heist's depot at night: the yard from the dark lane, the guards' lights on. */
async function heist(page: Page, snap: Snap): Promise<void> {
  await reopen(page, "mode=heist&map=depot");
  await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { godMode: true, fogOfWar: true, botsAi: false }); g.applySettings(); __scrim.camera(null); })()`);
  await hold(page, 0.6);
  const guards = await get<{ id: number; x: number; y: number; flashlight: boolean; aim: number }[]>(
    page,
    `__scrim.game.sim.state.soldiers.filter((s) => s.isBot).map((s) => ({ id: s.id, x: Math.round(s.x * 10) / 10, y: Math.round(s.y * 10) / 10, flashlight: s.flashlight, aim: Math.round(s.aim * 100) / 100 }))`,
  );
  console.log(`[flashlight] the guards: ${js(guards)}`);
  check(guards.length > 0 && guards.every((g) => g.flashlight), "every guard's flashlight is on at night");
  // The thief in the dark lane west of the drive, looking up the yard at the office (tools/scenarios/heist-level.ts).
  await run(page, `(() => { __scrim.teleport(28.5, 32.5); __scrim.setAim(36, 20); })()`);
  await hold(page, 0.8);
  await warmUp(page);
  await still(page, snap, "8-heist", [33, 27.5, 20]);
  if (!wanted("8-room")) return;
  // The lobby (x 35–40, y 10–17) with its lamps cut: the lobby guard turned to look up the room, the thief in its corner.
  const lobby = guards.reduce((b, g) => (Math.hypot(g.x - 37.5, g.y - 15) < Math.hypot(b.x - 37.5, b.y - 15) ? g : b));
  await run(
    page,
    `(() => { const g = __scrim.game; const st = g.sim.state; st.lamps = st.lamps.map(() => 2); g.puppets.set(${lobby.id}, { aimAngle: ${-Math.PI / 2 - 0.25} }); __scrim.teleport(36, 11.2); __scrim.setAim(39, 16); })()`,
  );
  await hold(page, 0.8);
  const room = await get<{ lit: boolean; exposure: number; x: number; y: number }>(page, `(() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); return { lit: s.lit, exposure: Math.round(s.exposure * 100) / 100, x: s.x, y: s.y }; })()`);
  console.log(`[flashlight] the thief in the dark lobby: ${js(room)}`);
  await still(page, snap, "8-room", [37.5, 13.5, 9]);
}

/** Nightfall at midnight on the Depot: the survivors' lights in the dark. */
async function nightfall(page: Page, snap: Snap): Promise<void> {
  await reopen(page, "mode=nightfall&map=depot&bots=7v0");
  await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: true, botsAi: true, botsFire: true }); g.applySettings(); __scrim.camera(null); __scrim.setAim(null); })()`);
  await hold(page, 3);
  await run(page, `(() => { const g = __scrim.game; const n = g.sim.state.mode.state; n.startedAt = g.sim.state.time - 0.55 * n.length; })()`);
  await hold(page, 4);
  // The player among the survivors — on open ground (no roof over it) near where most of them are —, its own light on,
  // looking out where the nearest of them looks.
  const near = await get<{ x: number; y: number; aim: number; cx: number; cy: number } | null>(
    page,
    `(() => { const g = __scrim.game; const m = g.sim.map; const us = g.sim.state.soldiers.filter((s) => s.alive && s.team === 0 && s.isBot && s.flashlight);
      if (us.length === 0) return null;
      const cx = us.reduce((a, s) => a + s.x, 0) / us.length, cy = us.reduce((a, s) => a + s.y, 0) / us.length;
      const s = us.reduce((b, s) => (Math.hypot(s.x - cx, s.y - cy) < Math.hypot(b.x - cx, b.y - cy) ? s : b));
      for (let r = 1.5; r < 8; r += 0.5) for (let k = 0; k < 16; k++) { const x = s.x + Math.cos(k * 0.39) * r, y = s.y + Math.sin(k * 0.39) * r;
        if (m.isWalkable(Math.floor(x), Math.floor(y)) && !m.isCovered(Math.floor(x), Math.floor(y))) return { x, y, aim: s.aim, cx, cy }; }
      return { x: s.x, y: s.y, aim: s.aim, cx, cy }; })()`,
  );
  if (near) {
    await run(page, `(() => { __scrim.teleport(${near.x}, ${near.y}); __scrim.setAim(${near.x + Math.cos(near.aim) * 10}, ${near.y + Math.sin(near.aim) * 10}); })()`);
    await pressF(page);
    await hold(page, 0.3);
  }
  const beams = await get<number>(page, `__scrim.game.sim.state.soldiers.filter((s) => s.alive && s.team === 0 && s.flashlight).length`);
  const hour = await get<number>(page, `Math.round(__scrim.game.sim.state.env.hour * 100) / 100`);
  console.log(`[flashlight] nightfall: ${beams} survivors' lights on at ${hour}`);
  check(beams >= 3, "the survivors' lights are on at midnight");
  await warmUp(page);
  const me = await get<{ x: number; y: number }>(page, `(() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); return { x: s.x, y: s.y }; })()`);
  await still(page, snap, "9-nightfall", [near ? (near.cx + me.x) / 2 : me.x, near ? (near.cy + me.y) / 2 : me.y, 22]);
}

export const FLASHLIGHT_SCENARIOS: Scenarios = {
  async flashlight(page, snap) {
    if (anyOf("1-shoulder", "2-crouched", "3-edge", "4-lamp", "5-ground", "6-smoke", "6-mist")) await yard(page, snap);
    if (anyOf("7-car", "7-car-mist")) await car(page, snap);
    if (anyOf("8-heist", "8-room")) await heist(page, snap);
    if (wanted("9-nightfall")) await nightfall(page, snap);
  },
};
