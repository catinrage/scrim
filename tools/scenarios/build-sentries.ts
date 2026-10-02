/**
 * The sentries' scenario (docs/plan/milestones/buildings.md, batch 2: guns that think for themselves), on Dust Yard:
 *
 * - `build-sentries`: the Sentry Turret by night in the grenade yard — its spotlight on an enemy, its aim laser, a
 *   burst going out: the muzzle's light, the tracers — and by day, close: one as it is built, one bare and at rest,
 *   one with every module fitted and firing, one hurt, and a wreck.
 *   The Flame Sentry inside a doorway at dusk, pouring on whoever comes through it, its patches burning either side;
 *   and by day, close: as it is built, at rest with its pilot lit, hurt, and its wreck burning.
 *   The Spotter Mortar in the courtyard: its shell coming down on an enemy the player has spotted, the warning
 *   ring closing under it, the tube still laid on it; and close, as it fires — beside one going up, one hurt, a wreck.
 *   The Interceptor at dusk, three grenades thrown at it: its tracers going up, the bursts in the air short of it;
 *   and close by day: one going up, one at work on a grenade, one hurt, a wreck.
 *   The Tesla Coil by night, a file of enemies walking into it: its bolt and the arcs chaining on down the file;
 *   and close by day: one going up, one charged and spitting, one hurt, a wreck.
 *   `SENTRIES_ONLY` (comma-separated: sentry-night, sentry-day, flame-door, flame-day, mortar-shell, mortar-day,
 *   interceptor-burst, interceptor-day, coil-arcs, coil-day) runs a part of it.
 *
 * The page is Dust Yard's: the player is a raider (team 0), and the sentries are its own.
 */
import type { Page } from "playwright-core";
import { fail, run, warmUp, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

/** Open sand in the courtyard's south-west, in the afternoon sun. */
const SUNNY = { x: 17.5, y: 15.5 } as const;
const AFTERNOON = 15.5;
/** The grenade yard (south-east): walls, crate stacks and low walls on sand. Its west gate, and its middle. */
const YARD = { x: 47.5, y: 39.5, mid: { x: 54.8, y: 40.2 } } as const;

/** The way into the grenade yard from the north: the gap (three tiles wide) between two wall posts at x 55 and x 59. */
const DOOR = { x: 57.5, y: 37.5 } as const;

interface Listed {
  id: number;
  def: string;
  progress: number;
  hp: number;
  work: Record<string, number | boolean>[];
  mounts: { yaw: number; mag: number; mode: number; sinceShot: number; charge: number }[];
}

/** Step `seconds` tick by tick, then render. */
const hold = (page: Page, seconds: number): Promise<unknown> => run(page, `(() => { const g = __scrim.game; for (let t = 0; t < ${seconds} - 1e-9; t += 1 / 64) g.advance(1 / 64, false); g.render(); })()`);

/** A still yard: no bots, the player unhurt, nothing built, the hour. */
async function still(page: Page, time: string | number, settings: Record<string, unknown> = {}): Promise<void> {
  await run(
    page,
    `(() => { const g = __scrim.game; g.restart(); for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); g.puppets.clear(); Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: false, infiniteAmmo: false, moonlight: 1, ...${js(settings)} }); g.applySettings(); __scrim.timeOfDay(${js(time)}); __scrim.ext.build.clear(); __scrim.ext.build.menu(false); __scrim.ext.build.plan(null); __scrim.camera(null); __scrim.setAim(null); })()`,
  );
}

/** A soldier of `team` standing at (x, y) facing `aim`: its id. */
const stand = (page: Page, name: string, team: number, x: number, y: number, aim: number): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; const s = g.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true, x: ${x}, y: ${y}, aim: ${aim} }); g.puppets.set(s.id, { aimAngle: ${aim}, aimDist: 4 }); return s.id; })()`);

const place = (page: Page, def: string, x: number, y: number, turn = 0, progress = 1): Promise<number> => run(page, `__scrim.ext.build.place(${js(def)}, ${x}, ${y}, ${turn}, ${progress})`) as Promise<number>;
const fit = (page: Page, id: number, times = 1): Promise<unknown> => run(page, `__scrim.ext.build.fit(${id}, ${times})`);
const hurt = (page: Page, id: number, damage: number): Promise<unknown> => run(page, `__scrim.ext.build.hurt(${id}, ${damage}, 0.6)`);
const listed = async (page: Page): Promise<Listed[]> => JSON.parse((await run(page, "JSON.stringify(__scrim.ext.build.list())")) as string);
const one = async (page: Page, id: number): Promise<Listed | undefined> => (await listed(page)).find((b) => b.id === id);

/** Step tick by tick until building `id`'s gun has fired `rounds` rounds in a row (at most `seconds`): true when it did. */
async function untilFiring(page: Page, id: number, rounds: number, seconds: number): Promise<boolean> {
  let seen = 0;
  for (let t = 0; t < seconds; t += 1 / 64) {
    await hold(page, 1 / 64);
    const b = await one(page, id);
    if (b?.mounts[0]?.sinceShot === 0 && ++seen >= rounds) return true;
  }
  return false;
}

async function sentryNight(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "night", { moonlight: 0.5 });
  await run(page, `__scrim.teleport(${YARD.x - 0.4}, ${YARD.y + 2.6})`);
  await run(page, `__scrim.setAim(${YARD.x + 6}, ${YARD.y + 1})`);
  await run(page, `__scrim.camera(${js({ x: YARD.x + 5.2, y: YARD.y + 0.6, viewHeight: 13 })})`);
  await hold(page, 0.3);
  await warmUp(page);
  // The player's turret in the gate, every module on it; an enemy crosses the yard into its beam.
  const id = await place(page, "sentry-turret", YARD.x, YARD.y, 0);
  await fit(page, id, 3);
  await stand(page, "Trooper", 1, YARD.x + 8.4, YARD.y + 1.3, Math.PI);
  await stand(page, "Trooper", 1, YARD.x + 10.6, YARD.y - 2.2, 2.6);
  const fired = await untilFiring(page, id, 3, 10);
  const b = await one(page, id);
  console.log(`[build-sentries] the turret by night: ${js(b?.work[0])}, its gun ${js(b?.mounts[0])}; lights in the frame ${await run(page, "__scrim.game.stats.lights")}`);
  if (!fired) fail("the turret should have found the enemy in its beam and fired within 10 s");
  await snap("sentry-night-firing");
}

async function sentryDay(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, AFTERNOON);
  const x = SUNNY.x;
  const y = SUNNY.y;
  await run(page, `__scrim.teleport(${x - 3.2}, ${y + 3.4})`);
  await run(page, `__scrim.setAim(${x}, ${y})`);
  // As it is built; bare, at rest; every module on, firing; hurt; wrecked.
  // (Only the fitted one faces the enemy: the rest look west and north, away from it.)
  await place(page, "sentry-turret", x - 3, y - 1.5, 9, 0.82);
  await place(page, "sentry-turret", x - 0.5, y - 1.5, 11);
  const full = await place(page, "sentry-turret", x + 2.5, y - 1.5, 0);
  await fit(page, full, 3);
  const worn = await place(page, "sentry-turret", x - 2, y + 1.5, 7);
  await hurt(page, worn, 100);
  const dead = await place(page, "sentry-turret", x + 1.5, y + 2, 2);
  await stand(page, "Trooper", 1, x + 7.4, y - 0.4, Math.PI);
  await run(page, `__scrim.camera(${js({ x: x + 1.4, y: y + 0.2, viewHeight: 8.4 })})`);
  await hold(page, 0.1);
  await warmUp(page);
  await hurt(page, dead, 100000);
  const fired = await untilFiring(page, full, 2, 6);
  const all = await listed(page);
  console.log(`[build-sentries] by day: ${all.length} standing; the fitted one ${js(all.find((b) => b.id === full)?.work[0])}; the hurt one's hit points ${all.find((b) => b.id === worn)?.hp}`);
  if (!fired) fail("the fitted turret should be firing at the enemy in its arc");
  await snap("sentry-day-close");
}

async function flameDoor(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, 19.3);
  // Inside the grenade yard, facing its way in from the north — the gap between two posts (DOOR): whoever comes
  // through it burns.
  await run(page, `__scrim.teleport(${DOOR.x + 4}, ${DOOR.y + 5})`);
  await run(page, `__scrim.setAim(${DOOR.x}, ${DOOR.y})`);
  await run(page, `__scrim.camera(${js({ x: DOOR.x, y: DOOR.y + 1.3, viewHeight: 9.5 })})`);
  await hold(page, 0.3);
  await warmUp(page);
  const id = await place(page, "flame-sentry", DOOR.x, DOOR.y + 3, 12);
  await hold(page, 0.4);
  await stand(page, "Trooper", 1, DOOR.x + 0.2, DOOR.y - 1.2, Math.PI / 2);
  const pouring = await untilFiring(page, id, 14, 6);
  const b = await one(page, id);
  const patches = await run(page, `__scrim.game.sim.state.entities.filter((e) => e.kind === "area").length`);
  console.log(`[build-sentries] the flame sentry at the doorway: ${js(b?.work[0])}, its tank ${b?.mounts[0]?.mag}; areas burning ${patches}`);
  if (!pouring) fail("the flame sentry should pour on whoever comes through the doorway");
  await snap("flame-doorway");
}

async function flameDay(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, AFTERNOON);
  const x = SUNNY.x;
  const y = SUNNY.y;
  await run(page, `__scrim.teleport(${x - 3.4}, ${y + 3.2})`);
  await run(page, `__scrim.setAim(${x}, ${y})`);
  // As it is built; whole, at rest, its pilot lit; hurt; wrecked, its tank gone up.
  await place(page, "flame-sentry", x - 2.5, y - 1, 9, 0.8);
  await place(page, "flame-sentry", x, y - 1, 14);
  const worn = await place(page, "flame-sentry", x + 2.5, y - 1, 1);
  await hurt(page, worn, 110);
  const dead = await place(page, "flame-sentry", x + 0.5, y + 2, 2);
  await run(page, `__scrim.camera(${js({ x: x + 0.2, y: y + 0.3, viewHeight: 7.6 })})`);
  await hold(page, 0.2);
  await warmUp(page);
  await hurt(page, dead, 100000);
  await hold(page, 2.2);
  console.log(`[build-sentries] flame sentries by day: ${(await listed(page)).length} standing`);
  await snap("flame-day-close");
}

/** The shells of `def` in the air: each one's height and how fast it climbs (m, m/s). */
const shells = async (page: Page, def: string): Promise<{ z: number; vz: number }[]> =>
  JSON.parse((await run(page, `JSON.stringify(__scrim.game.sim.state.entities.filter((e) => e.kind === "projectile" && e.def === ${js(def)}).map((e) => ({ z: e.z, vz: e.vz })))`)) as string);

async function mortarShell(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, AFTERNOON, { infiniteAmmo: true });
  // The player, ten metres off, has the trooper in sight: its team's radar shows it, and the mortar shells it.
  // (The picture is centred on where it lands: what is high is drawn out from the view's middle.)
  const target = { x: 36.5, y: 19.5 };
  await run(page, `__scrim.teleport(${target.x - 10}, ${target.y + 1})`);
  await run(page, `__scrim.setAim(${target.x}, ${target.y})`);
  await run(page, `__scrim.camera(${js({ x: target.x, y: target.y, viewHeight: 11.5 })})`);
  await hold(page, 0.3);
  await warmUp(page);
  const id = await place(page, "spotter-mortar", target.x + 7.6, target.y - 3.2, 2);
  await stand(page, "Trooper", 1, target.x, target.y, Math.PI);
  // Until its first shell is in its last metres, the ring almost closed under it.
  let down = false;
  for (let t = 0; t < 9 && !down; t += 1 / 64) {
    await hold(page, 1 / 64);
    down = (await shells(page, "spotter-shell")).some((p) => p.vz < 0 && p.z < 12);
  }
  const b = await one(page, id);
  console.log(`[build-sentries] the mortar's shell: ${js(await shells(page, "spotter-shell"))}; its brain ${js(b?.work[0])}, shells left ${b?.mounts[0]?.mag}`);
  if (!down) fail("the mortar should have shelled the enemy the player sees within 9 s");
  await snap("mortar-shell");
}

async function mortarDay(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, AFTERNOON, { infiniteAmmo: false });
  // Open ground north of the well; what they shell is 35 m off in the grenade yard, where a raider has it in sight.
  const x = 34;
  const y = 14.5;
  await run(page, `__scrim.teleport(${x - 4.4}, ${y + 3.6})`);
  await run(page, `__scrim.setAim(${x + 6}, ${y})`);
  // As it is built; whole; hurt; wrecked, its shells spilled.
  await place(page, "spotter-mortar", x - 2.8, y - 1, 0, 0.78);
  const whole = await place(page, "spotter-mortar", x, y - 1, 0);
  const worn = await place(page, "spotter-mortar", x + 2.8, y - 1, 1);
  await hurt(page, worn, 125);
  const dead = await place(page, "spotter-mortar", x - 0.6, y + 2.4, 2);
  await run(page, `__scrim.camera(${js({ x: x - 0.1, y: y + 0.5, viewHeight: 7.4 })})`);
  await hold(page, 0.2);
  await warmUp(page);
  await hurt(page, dead, 100000);
  // (Its wreck burns out before the picture.)
  await hold(page, 9);
  await stand(page, "Raider", 0, YARD.x, YARD.y + 1.3, 0);
  await stand(page, "Trooper", 1, YARD.x + 8.4, YARD.y + 1.3, Math.PI);
  // Their tubes laid on it, a moment before the first shell goes.
  await hold(page, 1.3);
  const all = await listed(page);
  const brain = all.find((b) => b.id === whole)?.work[0];
  console.log(`[build-sentries] mortars by day: ${all.length} standing; the whole one ${js(brain)}, shells left ${all.find((b) => b.id === whole)?.mounts[0]?.mag}`);
  if (brain?.target === -1) fail("the mortar should be laid on the enemy its side sees");
  await snap("mortar-day-close");
}

/** Something of projectile `def` sent flying, soldier `owner`'s (the `projectiles.launch` debug operation). */
const fling = (page: Page, def: string, owner: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): Promise<unknown> =>
  run(page, `(() => { const s = __scrim.game.sim.soldier(${owner}); return __scrim.ext.projectiles.launch({ soldierId: ${owner}, def: ${js(def)}, item: ${js(def)}, owner: ${owner}, team: s.team, x: ${x}, y: ${y}, z: ${z}, vx: ${vx}, vy: ${vy}, vz: ${vz}, spinRate: 9 }); })()`);
/** Count what is shot out of the air from now on (`window.__shotDown`). */
const countShotDown = (page: Page): Promise<unknown> => run(page, `(() => { window.__shotDown = 0; __scrim.game.sim.events.on("intercepted", () => window.__shotDown++); })()`);
const shotDown = (page: Page): Promise<number> => run(page, "window.__shotDown") as Promise<number>;

async function interceptorBurst(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, 19.7, { infiniteAmmo: true });
  const x = 33.5;
  const y = 16.5;
  await run(page, `__scrim.teleport(${x - 3.5}, ${y + 3.8})`);
  await run(page, `__scrim.setAim(${x + 6}, ${y})`);
  await run(page, `__scrim.camera(${js({ x: x + 4.6, y: y - 0.2, viewHeight: 11 })})`);
  await hold(page, 0.3);
  await warmUp(page);
  const id = await place(page, "interceptor", x, y, 0);
  const thrower = (await stand(page, "Trooper", 1, x + 16.5, y + 0.5, Math.PI)) as number;
  await hold(page, 0.5);
  await countShotDown(page);
  // Three grenades, one after another, from three places: it takes them in turn, each short of it.
  const throws: readonly (readonly [number, number, number])[] = [
    [0, -1.6, 0.9],
    [0.16, 1.9, -1.1],
    [0.34, 0.2, 0.1],
  ];
  let thrown = 0;
  let hits = 0;
  for (let t = 0; t < 3 && hits < 2; t += 1 / 64) {
    while (thrown < throws.length && throws[thrown]![0] <= t) {
      const [, dy, vy] = throws[thrown]!;
      await fling(page, "he", thrower, x + 15, y + dy, 1.4, -13.5, vy, 5);
      thrown++;
    }
    await hold(page, 1 / 64);
    hits = await shotDown(page);
  }
  // A tick on: the second struck, the first rolling into smoke, the rest of its burst going on through.
  await hold(page, 2 / 64);
  const b = await one(page, id);
  console.log(`[build-sentries] the interceptor at dusk: shot down ${await shotDown(page)} of ${thrown}; ${js(b?.work[0])}, its belt ${b?.mounts[0]?.mag}; lights ${await run(page, "__scrim.game.stats.lights")}`);
  if (hits < 2) fail("the interceptor should have shot two grenades out of the air");
  await snap("interceptor-burst");
}

async function interceptorDay(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, AFTERNOON, { infiniteAmmo: true });
  const x = 34;
  const y = 14.5;
  await run(page, `__scrim.teleport(${x - 4.4}, ${y + 3.6})`);
  await run(page, `__scrim.setAim(${x + 6}, ${y})`);
  // As it is built; whole, at work; hurt; wrecked.
  await place(page, "interceptor", x - 2.8, y - 1, 0, 0.8);
  const whole = await place(page, "interceptor", x, y - 1, 0);
  const worn = await place(page, "interceptor", x + 2.8, y - 1, 1);
  await hurt(page, worn, 130);
  const dead = await place(page, "interceptor", x - 0.6, y + 2.4, 2);
  await run(page, `__scrim.camera(${js({ x: x - 0.1, y: y + 0.5, viewHeight: 7.4 })})`);
  await hold(page, 0.2);
  await warmUp(page);
  await hurt(page, dead, 100000);
  await hold(page, 9);
  // A grenade lobbed high at them from the south: the whole one's gun goes up at it first.
  const thrower = (await stand(page, "Trooper", 1, x - 1.5, y + 11, -Math.PI / 2)) as number;
  await fling(page, "he", thrower, x - 1.5, y + 10.5, 1.4, 0, -9.5, 7.5);
  const fired = await untilFiring(page, whole, 1, 3);
  // Two ticks into its burst.
  await hold(page, 2 / 64);
  const all = await listed(page);
  console.log(`[build-sentries] interceptors by day: ${all.length} standing; the whole one ${js(all.find((b) => b.id === whole)?.work[0])}`);
  if (!fired) fail("the interceptor should be firing at the grenade lobbed at it");
  await snap("interceptor-day-close");
}

async function coilArcs(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "night", { moonlight: 0.55 });
  const x = 34.5;
  const y = 16.5;
  await run(page, `__scrim.teleport(${x - 3.4}, ${y + 3.2})`);
  await run(page, `__scrim.setAim(${x + 5}, ${y})`);
  await run(page, `__scrim.camera(${js({ x: x + 5.2, y: y - 0.1, viewHeight: 10.5 })})`);
  await hold(page, 0.3);
  await warmUp(page);
  const id = await place(page, "tesla-coil", x, y, 0);
  // Its charge full, its top spitting.
  await hold(page, 0.6);
  await run(page, `(() => { window.__bolts = 0; __scrim.game.sim.events.on("beam", (e) => { if (e.mountId === ${id}) window.__bolts++; }); })()`);
  // A file of four: the first inside its reach, each of the rest within an arc of the one before.
  for (const [dx, dy] of [[3.6, 0.1], [6.2, -1.5], [8.4, 0.5], [11, -0.5]] as const) await stand(page, "Trooper", 1, x + dx, y + dy, Math.PI);
  let bolts = 0;
  for (let t = 0; t < 2 && bolts === 0; t += 1 / 64) {
    await hold(page, 1 / 64);
    bolts = (await run(page, "window.__bolts")) as number;
  }
  // (The frame after it leaves: its first stroke.)
  await hold(page, 1 / 64);
  const b = await one(page, id);
  console.log(`[build-sentries] the coil by night: bolts ${bolts}; ${js(b?.work[0])}; lights ${await run(page, "__scrim.game.stats.lights")}`);
  if (bolts === 0) fail("the coil should have let go at the first of the file within 2 s");
  await snap("coil-arcs");
}

async function coilDay(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, AFTERNOON);
  const x = 34;
  const y = 14.5;
  await run(page, `__scrim.teleport(${x - 4.4}, ${y + 3.6})`);
  await run(page, `__scrim.setAim(${x + 6}, ${y})`);
  // As it is built; whole, charged; hurt; wrecked.
  await place(page, "tesla-coil", x - 2.8, y - 1, 0, 0.8);
  await place(page, "tesla-coil", x, y - 1, 0);
  const worn = await place(page, "tesla-coil", x + 2.8, y - 1, 1);
  await hurt(page, worn, 120);
  const dead = await place(page, "tesla-coil", x - 0.6, y + 2.4, 2);
  await run(page, `__scrim.camera(${js({ x: x - 0.1, y: y + 0.5, viewHeight: 7.4 })})`);
  await hold(page, 0.2);
  await warmUp(page);
  await hurt(page, dead, 100000);
  await hold(page, 9);
  console.log(`[build-sentries] coils by day: ${(await listed(page)).length} standing`);
  await snap("coil-day-close");
}

const PARTS: Readonly<Record<string, (page: Page, snap: (name: string) => Promise<void>) => Promise<void>>> = {
  "sentry-night": sentryNight,
  "sentry-day": sentryDay,
  "flame-door": flameDoor,
  "flame-day": flameDay,
  "mortar-shell": mortarShell,
  "mortar-day": mortarDay,
  "interceptor-burst": interceptorBurst,
  "interceptor-day": interceptorDay,
  "coil-arcs": coilArcs,
  "coil-day": coilDay,
};

export const BUILD_SENTRIES_SCENARIOS: Scenarios = {
  async "build-sentries"(page, snap) {
    const only = (process.env.SENTRIES_ONLY ?? "").split(",").filter(Boolean);
    for (const [name, part] of Object.entries(PARTS)) {
      if (only.length > 0 && !only.includes(name)) continue;
      await part(page, snap);
    }
    await run(page, "__scrim.camera(null)");
  },
};
