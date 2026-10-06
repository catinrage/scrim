/**
 * Arcana, batch 5 — sound, on Dust Yard (fog of war on: what the stills show through walls is what the items show;
 * bots still): up to two stills an item.
 *
 *   bell-day:   the Echo Bell rung in the south of the courtyard, its wave mid-sweep — the gold ring on the sand,
 *               riding over the wall east of the ringer and over the roofs to the south — and the echo of the enemy it
 *               has just passed, behind that wall
 *   bell-night: the same by night, a moment later and from further off: three echoes behind cover, the ring thinning
 *               toward its reach
 *   whisper-mine:  a Whisper Stone lying on the sand in front of its thrower, awake and mid-burst: its glow and its
 *               motes, its voice thrown as a thread to where the shots seem to come from, and their rings there —
 *               cold and struck through: false, for the thrower's side
 *   whisper-foe:   the same stone by night through the eyes of an enemy behind a wall: the rings of the shots he
 *               cannot see the maker of — warm, plain, the rings of any sound (its footsteps are heard, never drawn)
 *   horn-day:   the Banshee Horn blown east across the north of the courtyard at two soldiers, a fallen body and a
 *               grenade lying on the sand, a third of a second in: its fronts racing down the cone in a fan with the
 *               tears among them, the dust lifted, the picture bent along its rings — the corner of the wall north of
 *               the road cutting the fan's left side off — and what stood in it on its way back
 *   horn-night: by night, a grenade thrown at the blower caught in the scream and batted back: the fan in its own
 *               pale light, the grenade going home
 *
 * ARCANA_ONLY=bell (…) runs one item's stills; ARCANA_DRY=1 the run and its log, no stills (the shaders built, the
 * systems run: any console error fails it).
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { FIRE, hold, js, stepUntil, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { counted, countEvents, frameAt, put, recruit, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** Bots of team 1 standing at `spots`, each facing its `aim`; their ids. */
async function foes(page: Page, spots: readonly (readonly [number, number, number])[]): Promise<number[]> {
  const ids: number[] = [];
  for (const [x, y, aim] of spots) {
    const id = await recruit(page, 1, "Viper");
    await put(page, id, x, y, aim);
    ids.push(id);
  }
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  return ids;
}

/** What the soldiers wear and what the world holds (the run's log). */
async function logState(page: Page, label: string): Promise<void> {
  const s = await run(
    page,
    `JSON.stringify({ counts: window.__sig || {},
      soldiers: __scrim.game.sim.state.soldiers.map((s) => ({ id: s.id, team: s.team, x: +s.x.toFixed(1), y: +s.y.toFixed(1), status: s.status.map((i) => i.id + ":" + i.hold.toFixed(2)).join(",") })),
      kinds: __scrim.game.sim.state.entities.reduce((m, e) => { m[e.kind] = (m[e.kind] || 0) + 1; return m; }, {}) })`,
  );
  console.log(`[arcana-sound] ${label}: ${s}`);
}

/** One ring of the bell in the local player's hand, then `after` s of its wave's sweep. */
async function ringBell(page: Page, after: number, label: string): Promise<void> {
  await countEvents(page, ["pulse", "echo", "noise"]);
  await stepUntil(page, `window.__sig.pulse >= 1`, 1.5, { buttons: FIRE, aimAngle: 0, aimDist: 5 });
  await hold(page, after, { aimAngle: 0, aimDist: 5 });
  console.log(`[arcana-sound] ${label}: ${js(await counted(page))}`);
}

/** The Echo Bell's stills: its wave mid-sweep by day with an echo behind a wall, and by night with two. */
async function bell(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay(15)`);
  // West of the short wall in the south of the courtyard (x 42, y 24–26); the roofs of the south buildings below.
  await put(page, me, 38.5, 24.6, 0, "echo-bell");
  // One behind that wall, one behind the crates further east, one in the open to the north-west.
  const ids = await foes(page, [
    [44.3, 25.3, Math.PI],
    [49.4, 23.9, Math.PI],
    [33.2, 20.2, 0.6],
  ]);
  await hold(page, 0.4);
  await ringBell(page, 0.53, "bell-day");
  await logState(page, "bell-day");
  await frameAt(page, snap, "bell-day", [40.9, 24.4, 10]);
  // By night: the toll gathered again, rung, and caught a moment later in its sweep.
  await run(page, `__scrim.timeOfDay("night")`);
  await hold(page, 9.4);
  await ringBell(page, 0.98, "bell-night");
  await logState(page, "bell-night");
  await frameAt(page, snap, "bell-night", [41.6, 23.9, 14.5]);
  await run(page, `(() => { for (const id of ${js(ids)}) __scrim.game.sim.removeSoldier(id); })()`);
}

/** A thrown thing of `def` at (x, y), `z` up, falling: it comes to rest there, soldier `by`'s. */
const drop = (page: Page, by: number, def: string, x: number, y: number, z = 0.4): Promise<unknown> =>
  run(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${by}); __scrim.ext.projectiles.launch({ soldierId: ${by}, def: ${js(def)}, item: ${js(def)}, owner: ${by}, team: s.team, x: ${x}, y: ${y}, z: ${z}, vx: 0.2, vy: 0.05, vz: 0, spinRate: 3 }); })()`,
  );

/** Count the sounds with no body to them from now on, by what each sounds as (`window.__snd`). */
const countSounds = (page: Page): Promise<unknown> =>
  run(page, `(() => { window.__snd = { shot: 0, step: 0, reload: 0 }; if (!window.__sndOn) { window.__sndOn = true; __scrim.game.sim.events.on("sound", (e) => { window.__snd[e.of]++; }); } })()`);

/** The Whisper Stone's stills: awake and mid-burst for its thrower by day, and its rings through an enemy's eyes by night. */
async function whisper(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay(15)`);
  await put(page, me, 35.3, 22.7, 0, "whisper-stone");
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  await hold(page, 0.3, { aimAngle: 0, aimDist: 5 });
  await drop(page, me, "whisper-stone", 39.4, 22.9);
  await countSounds(page);
  // Its run up, then its first burst: caught three rounds in.
  await stepUntil(page, `window.__snd.shot >= 3`, 5, { aimAngle: 0, aimDist: 5 });
  await hold(page, 0.08, { aimAngle: 0, aimDist: 5 });
  await logState(page, "whisper-mine");
  console.log(`[arcana-sound] whisper-mine: ${js(await run(page, "JSON.stringify(window.__snd)"))}`);
  await frameAt(page, snap, "whisper-mine", [38.6, 22.7, 8]);
  await run(page, `(() => { for (const e of __scrim.game.sim.state.entities.filter((e) => e.kind === "decoy")) __scrim.game.sim.world.remove(e, "removed"); })()`);
  // By night, through an enemy's eyes: he stands behind the short wall (x 42), the stone speaks on its far side.
  await run(page, `__scrim.timeOfDay("night")`);
  await put(page, me, 33.2, 21.4, 0.4, "carbine");
  const [foe] = await foes(page, [[44.4, 25.2, Math.PI]]);
  await hold(page, 0.3);
  await drop(page, me, "whisper-stone", 39.6, 25.3);
  await run(page, `__scrim.game.takeControl(${foe})`);
  await countSounds(page);
  await stepUntil(page, `window.__snd.shot >= 2`, 5, { aimAngle: Math.PI, aimDist: 5 });
  await hold(page, 0.1, { aimAngle: Math.PI, aimDist: 5 });
  await logState(page, "whisper-foe");
  await frameAt(page, snap, "whisper-foe", [41.6, 24.8, 9]);
  await run(page, `(() => { __scrim.game.takeControl(${me}); for (const e of __scrim.game.sim.state.entities.filter((e) => e.kind === "decoy")) __scrim.game.sim.world.remove(e, "removed"); __scrim.game.sim.removeSoldier(${foe}); })()`);
}

/** Kill soldier `id` where it stands, the blow travelling along `angle` (the sim's state and its death event). */
const kill = (page: Page, id: number, angle: number): Promise<unknown> =>
  run(
    page,
    `(() => { const g = __scrim.game; const s = g.sim.soldier(${id}); s.hp = 0; s.alive = false; s.respawnTimer = 99; s.deaths++;
      g.sim.events.emit("death", { victimId: s.id, victimKind: "soldier", killerId: g.localId, source: "carbine", x: s.x, y: s.y, angle: ${angle}, headshot: false }); })()`,
  );

/** A projectile of `def` at (x, y, z) flying at (vx, vy, vz), soldier `by`'s, its fuse `fuse` s. */
const fling = (page: Page, by: number, def: string, at: readonly [number, number, number], v: readonly [number, number, number], fuse: number): Promise<unknown> =>
  run(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${by}); __scrim.ext.projectiles.launch({ soldierId: ${by}, def: ${js(def)}, item: ${js(def)}, owner: ${by}, team: s.team, x: ${at[0]}, y: ${at[1]}, z: ${at[2]}, vx: ${v[0]}, vy: ${v[1]}, vz: ${v[2]}, fuse: ${fuse}, spinRate: 9 }); })()`,
  );

/** One scream of the horn in the local player's hands along `aim`, then `after` s of it. */
async function blowHorn(page: Page, aim: number, after: number, label: string): Promise<void> {
  await countEvents(page, ["scream", "bat", "status", "field"]);
  await stepUntil(page, `window.__sig.scream >= 1`, 1.5, { buttons: FIRE, aimAngle: aim, aimDist: 5 });
  await hold(page, after, { aimAngle: aim, aimDist: 5 });
  console.log(`[arcana-sound] ${label}: ${js(await counted(page))}`);
}

/** The way the horn is blown in its stills (rad): east, a little south. */
const HORN_AIM = 0.1;

/** The Banshee Horn's stills: its cone by day with what stood in it thrown back, and a grenade batted home by night. */
async function horn(page: Page, snap: Snap, me: number): Promise<void> {
  const aim = { aimAngle: HORN_AIM, aimDist: 5 };
  await run(page, `__scrim.timeOfDay(15)`);
  // In the north of the courtyard, blowing east: the wall's corner north of the road (x 38–40, y 13–15) stands in
  // the left of the cone, 4–5 m out; the rest of it runs free over the sand and the road.
  await put(page, me, 33.5, 15.5, HORN_AIM, "banshee-horn");
  const ids = await foes(page, [
    [37.3, 16.3, Math.PI],
    [39.8, 17.3, Math.PI],
    [36.6, 15.3, Math.PI],
  ]);
  // One of them down already, lying in the cone; a grenade on the sand beside the first.
  await kill(page, ids[2]!, 0.3);
  await fling(page, ids[1]!, "he", [36.9, 16.0, 0.1], [0, 0, 0], 30);
  await hold(page, 1.6, aim);
  await blowHorn(page, HORN_AIM, 0.3, "horn-day");
  await logState(page, "horn-day");
  await frameAt(page, snap, "horn-day", [39.4, 15.9, 10.5]);
  await hold(page, 1.5, aim);
  // By night: a grenade coming in along the cone, the scream meeting it four metres out.
  await run(page, `(() => { __scrim.timeOfDay("night"); for (const p of __scrim.game.sim.state.entities.filter((e) => e.kind === "projectile")) __scrim.game.sim.world.remove(p, "removed"); })()`);
  await put(page, ids[0]!, 44.6, 16.6, Math.PI);
  await put(page, ids[1]!, 43.6, 17.9, Math.PI);
  await hold(page, 2.6, aim);
  await fling(page, ids[0]!, "he", [44.0, 16.5, 1.5], [-12.9, -1.2, 2.2], 4);
  await hold(page, 0.42, aim);
  await blowHorn(page, HORN_AIM, 0.27, "horn-night");
  await logState(page, "horn-night");
  await frameAt(page, snap, "horn-night", [39.6, 15.9, 12]);
  await run(page, `(() => { for (const id of ${js(ids)}) __scrim.game.sim.removeSoldier(id); })()`);
}

/** The items' stills, in the order they are taken. */
const ITEMS: Readonly<Record<string, (page: Page, snap: Snap, me: number) => Promise<void>>> = { bell, whisper, horn };

export const ARCANA_SOUND_SCENARIOS: Scenarios = {
  async "arcana-sound"(page, shoot) {
    const snap: Snap = process.env.ARCANA_DRY ? async () => {} : shoot;
    const [me] = await stage(page, { time: "golden", ai: false, fog: true, god: true });
    await hud(page, false);
    await warmUp(page);
    const only = process.env.ARCANA_ONLY;
    for (const [name, stills] of Object.entries(ITEMS)) {
      if (only && only !== name) continue;
      await stills(page, snap, me!);
      await hold(page, 3);
    }
  },
};
