/**
 * Arcana, batch 2 — elements, on Dust Yard (fog of war off, bots still): up to two stills an item.
 *
 *   rime-day:   a Rime Flask broken by the south wall a few seconds ago — its sheet of ice run out over the yard, glazed
 *               blue with a white, ragged rim, rime up the wall's foot — and a soldier sliding across it, ice dust
 *               spraying off his boots
 *   rime-night: the same sheet by night, the lamps and a flashlight streaking across it
 *   tide-fire:  a Tide Orb bursting beside a Molotov's pool — its column and crown of water in the air, its spray
 *               racing out, the fire dying under it in a boil of steam
 *   tide-night: its pool by night, standing dark and mirror-bright, a soaked soldier wading through it
 *   storm-night: the Stormcaller Staff's bolt by night, the tick it strikes — the channel from the staff to the first
 *               of four soldiers and its arcs on through the other three, the yard lit by it
 *   storm-day:  the same by day across a Tide Orb's pool: three soaked soldiers standing in the water, struck from one
 *               end of it to the other
 *   gale-smoke: the Gale Fan beaten at a smoke cloud — the cloud leaning away as it is carried off, smoke torn from
 *               it, streaks of air and dust down the cone
 *   gale-fire:  by night, a Molotov's pool fanned at a soldier — its flames laid over downwind, the soldier shoved back
 *
 * ARCANA_ONLY=rime (…) runs one item's stills; ARCANA_DRY=1 the run and its log, no stills (the shaders built, the
 * systems run: any console error fails it).
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { FIRE, hold, js, stepUntil, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { counted, countEvents, frameAt, put, recruit, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** A thrown thing of `def` at (x, y), `z` up, falling: it breaks (or goes off in `fuse` s) there, soldier `by`'s. */
const drop = (page: Page, by: number, def: string, x: number, y: number, fuse = -1, z = 0.5): Promise<unknown> =>
  run(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${by}); __scrim.ext.projectiles.launch({ soldierId: ${by}, def: ${js(def)}, item: ${js(def)}, owner: ${by}, team: s.team, x: ${x}, y: ${y}, z: ${z}, vx: 0.3, vy: 0.1, vz: 0, fuse: ${fuse}, spinRate: 3 }); })()`,
  );

/** Drive bot `id` with command `cmd` (null: let it go). */
const puppet = (page: Page, id: number, cmd: Record<string, unknown> | null): Promise<unknown> =>
  run(page, cmd ? `__scrim.game.puppets.set(${id}, ${js(cmd)})` : `__scrim.game.puppets.delete(${id})`);

/** What the areas and the soldiers are doing (the run's log). */
async function logState(page: Page, label: string): Promise<void> {
  const s = await run(
    page,
    `JSON.stringify({ areas: __scrim.ext.areas.list().map((a) => ({ def: a.def, age: +a.age.toFixed(2), strength: +a.strength.toFixed(2), r: +a.radius.toFixed(2) })),
      soldiers: __scrim.game.sim.state.soldiers.map((s) => ({ id: s.id, hp: s.hp, x: +s.x.toFixed(1), y: +s.y.toFixed(1), v: +Math.hypot(s.vx, s.vy).toFixed(2), status: s.status.map((i) => i.id + ":" + i.hold.toFixed(2)).join(",") })) })`,
  );
  console.log(`[arcana-elements] ${label}: ${s}`);
}

/** The Rime Flask's stills: its sheet by day with a soldier sliding over it, and by night under a flashlight. */
async function rime(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay(15)`);
  await put(page, me, 31.2, 20.4, 0.5);
  const slider = await recruit(page, 1, "Viper");
  await put(page, slider, 44.5, 23.3, Math.PI);
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  await hold(page, 0.3);
  // On the open sand north of the low wall, its rim on the plaza's paving.
  await drop(page, me, "rime-flask", 37.5, 22.8);
  // The sheet runs out (1.4 s) and sets; then the soldier runs onto it from the east and lets go: it slides on.
  await hold(page, 2.4);
  await puppet(page, slider, { moveX: -1, aimAngle: Math.PI, aimDist: 6 });
  await hold(page, 0.95);
  await puppet(page, slider, { aimAngle: Math.PI, aimDist: 6 });
  await hold(page, 0.3);
  await logState(page, "rime-day");
  await frameAt(page, snap, "rime-day", [37.6, 22.7, 9]);
  await puppet(page, slider, null);
  // By night: a fresh sheet, the player's flashlight across it.
  await run(page, `(() => { __scrim.ext.areas.clear(); __scrim.timeOfDay("night"); })()`);
  await put(page, me, 32.6, 23.0, 0);
  await put(page, slider, 39.2, 22.2, Math.PI * 0.9);
  await drop(page, me, "rime-flask", 37.5, 22.8);
  await run(page, `(() => { const s = __scrim.game.sim.soldier(${me}); if (!s.flashlight) { s.flashlight = true; } })()`);
  await hold(page, 2.6);
  await logState(page, "rime-night");
  await frameAt(page, snap, "rime-night", [36.6, 22.7, 9]);
  await run(page, `(() => { __scrim.game.sim.soldier(${me}).flashlight = false; __scrim.ext.areas.clear(); __scrim.game.sim.removeSoldier(${slider}); })()`);
}

/** The Tide Orb's stills: a Molotov's pool going out under its burst by day, and its pool by night with a soaked soldier wading it. */
async function tide(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay(15)`);
  await put(page, me, 31.2, 20.4, 0.5);
  const wader = await recruit(page, 1, "Viper");
  await put(page, wader, 41.6, 21.2, Math.PI);
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  await hold(page, 0.3);
  // A Molotov burning on the open sand; then the orb breaks beside it and its water runs under the fire.
  await drop(page, me, "molotov", 38.1, 22.9);
  await hold(page, 2.4);
  await drop(page, me, "tide-orb", 36.5, 22.5);
  await stepUntil(page, `__scrim.ext.areas.list().some((a) => a.def === "tide-pool")`, 2);
  await hold(page, 0.4);
  await logState(page, "tide-fire");
  await frameAt(page, snap, "tide-fire", [37.2, 22.7, 9]);
  // By night: the pool standing, the soldier soaked by a second orb running through it.
  await run(page, `(() => { __scrim.ext.areas.clear(); __scrim.timeOfDay("night"); })()`);
  await put(page, me, 32.6, 23.0, 0);
  await put(page, wader, 39.4, 22.4, Math.PI);
  await drop(page, me, "tide-orb", 37.5, 22.8);
  await run(page, `(() => { const s = __scrim.game.sim.soldier(${me}); if (!s.flashlight) { s.flashlight = true; } })()`);
  await hold(page, 2.2);
  await puppet(page, wader, { moveX: -1, aimAngle: Math.PI, aimDist: 6 });
  await hold(page, 0.5);
  await logState(page, "tide-night");
  await frameAt(page, snap, "tide-night", [36.6, 22.7, 9]);
  await puppet(page, wader, null);
  await run(page, `(() => { __scrim.game.sim.soldier(${me}).flashlight = false; __scrim.ext.areas.clear(); __scrim.game.sim.removeSoldier(${wader}); })()`);
}

/** Bots of team 1 standing at `spots`, facing west; their ids. */
async function line(page: Page, spots: readonly (readonly [number, number])[]): Promise<number[]> {
  const ids: number[] = [];
  for (const [x, y] of spots) {
    const id = await recruit(page, 1, "Viper");
    await put(page, id, x, y, Math.PI);
    ids.push(id);
  }
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  return ids;
}

/** One bolt from the local player along `aim`: stepped to the tick it strikes (the frame then shows its first stroke). */
async function castBolt(page: Page, aim: number, dist: number, label: string): Promise<void> {
  await countEvents(page, ["beam", "arc"]);
  await stepUntil(page, `window.__sig.beam >= 1`, 1.5, { buttons: FIRE, aimAngle: aim, aimDist: dist });
  console.log(`[arcana-elements] ${label}: ${js(await counted(page))}`);
}

/** The Stormcaller Staff's stills: its chain by night, and by day across a pool of water. */
async function storm(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("night")`);
  await put(page, me, 33, 22.9, 0, "stormcaller-staff");
  // A struck first, then the arcs: to B (the nearest), on to D, back down to C; E stands out of reach.
  const foes = await line(page, [[37.4, 22.9], [39.4, 21.4], [41, 23.4], [40.6, 20], [44.6, 25.6]]);
  await hold(page, 0.4);
  await castBolt(page, 0, 4.4, "storm-night");
  await logState(page, "storm-night");
  await frameAt(page, snap, "storm-night", [38, 22.3, 9]);
  await hold(page, 1.6);
  await run(page, `(() => { for (const id of ${js(foes)}) __scrim.game.sim.removeSoldier(id); })()`);
  // By day, across water: three in a Tide Orb's pool, soaked, 2.9 m apart — further than a dry arc would be asked to go
  // with the pool between them — and the bolt in from the west.
  await run(page, `__scrim.timeOfDay(15)`);
  await put(page, me, 32.6, 22.8, 0, "stormcaller-staff");
  const wet = await line(page, [[36.2, 22.8], [39.1, 22.2], [41.9, 23.2]]);
  await drop(page, me, "tide-orb", 39, 22.7);
  await hold(page, 2.4);
  await castBolt(page, 0, 3.6, "storm-day");
  await logState(page, "storm-day");
  await frameAt(page, snap, "storm-day", [37.6, 22.6, 9]);
  await hold(page, 0.5);
  await run(page, `(() => { __scrim.ext.areas.clear(); for (const id of ${js(wet)}) __scrim.game.sim.removeSoldier(id); })()`);
}

/** `beats` beats of the fan from the local player along `aim`, then `after` s on (the fan still raised). */
async function beatFan(page: Page, aim: number, beats: number, after: number, label: string): Promise<void> {
  await countEvents(page, ["gust"]);
  await stepUntil(page, `window.__sig.gust >= ${beats}`, 4, { buttons: FIRE, aimAngle: aim, aimDist: 5 });
  await hold(page, after, { aimAngle: aim, aimDist: 5 });
  console.log(`[arcana-elements] ${label}: ${js(await counted(page))}`);
}

/** The Gale Fan's stills: a smoke cloud blown off by day, and a Molotov's pool fanned at a soldier by night. */
async function gale(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay(15)`);
  await put(page, me, 34.2, 22.8, 0, "gale-fan");
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  // A smoke grenade's cloud, swollen; then two beats of the fan from its west edge.
  await drop(page, me, "smoke", 38.2, 22.7, 0.2);
  await hold(page, 4.5);
  await beatFan(page, 0, 2, 0.3, "gale-smoke");
  await logState(page, "gale-smoke");
  await frameAt(page, snap, "gale-smoke", [38.4, 22.5, 9.5]);
  await hold(page, 0.5);
  // By night: a Molotov burning between the fanner and a soldier, fanned at him.
  await run(page, `(() => { __scrim.ext.areas.clear(); __scrim.timeOfDay("night"); })()`);
  await put(page, me, 34.2, 22.9, 0, "gale-fan");
  const [foe] = await line(page, [[41.2, 22.6]]);
  await drop(page, me, "molotov", 37.4, 22.8);
  await hold(page, 1.6);
  await beatFan(page, 0, 2, 0.12, "gale-fire");
  await logState(page, "gale-fire");
  await frameAt(page, snap, "gale-fire", [38, 22.6, 9]);
  await run(page, `(() => { __scrim.ext.areas.clear(); __scrim.game.sim.removeSoldier(${foe}); })()`);
}

/** The items' stills, in the order they are taken (the storm last: it leaves a fallen soldier's rifle on the sand). */
const ITEMS: Readonly<Record<string, (page: Page, snap: Snap, me: number) => Promise<void>>> = { rime, tide, gale, storm };

export const ARCANA_ELEMENTS_SCENARIOS: Scenarios = {
  async "arcana-elements"(page, shoot) {
    const snap: Snap = process.env.ARCANA_DRY ? async () => {} : shoot;
    const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: true });
    await hud(page, false);
    await warmUp(page);
    const only = process.env.ARCANA_ONLY;
    for (const [name, stills] of Object.entries(ITEMS)) {
      if (only && only !== name) continue;
      await stills(page, snap, me!);
      // What it left on the ground — ice thinning, water draining — is gone before the next item's stills.
      await run(page, `__scrim.ext.areas.clear()`);
      await hold(page, 6.5);
    }
  },
};
