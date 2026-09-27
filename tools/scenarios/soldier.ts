/**
 * soldier track scenarios (own file): the rigged soldier (PLAN §5, §8 moment 5).
 *
 *  - soldier-look:    both teams with every weapon, close up and at play zoom (noon)
 *  - soldier-teams:   both teams side by side at play zoom, noon / golden hour / night
 *  - soldier-walk:    walk, strafe, backpedal and turn at 0.25× (frame sequences)
 *  - soldier-fire:    a carbine burst (recoil) and a Scattergun pump, 0.25×
 *  - soldier-reload:  Carbine, Scattergun, Longshot and Sidearm reloads
 *  - soldier-switch:  a weapon switch: lower, swap, raise
 *  - soldier-throw:   pin, cock and throw a grenade; the knife's slash and stab
 *  - soldier-hit:     hits (flinch) and a death falling along the killing shot; dummies fall and stand up
 *  - soldier-night:   the tunnel at night with flashlights
 *
 * Every scenario switches the bots' AI off (they stand where they are put).
 */
import type { Page } from "playwright-core";
import { BUTTON } from "../../src/sim/command";
import { fail, run, type Scenarios } from "./common";

const js = (v: unknown) => JSON.stringify(v);

type Weapon = "carbine" | "scattergun" | "longshot" | "sidearm" | "knife" | "he" | "flash" | "smoke";

/** Bots still, fog of war as asked, the hour, and the soldiers' ids ([0] = the player). */
async function stage(page: Page, time: string | number, fog = true): Promise<number[]> {
  await run(page, `(() => { const g = __echo.game; g.settings.botsAi = false; g.settings.fogOfWar = ${fog}; g.applySettings(); })()`);
  await run(page, `__echo.timeOfDay(${js(time)})`);
  return (await run(page, `__echo.game.sim.state.soldiers.map((s) => s.id)`)) as number[];
}

/** Put soldier `id` at (x, y) facing `aim` with `weapon` in hand (the sandbox's own sim, no draw time). */
async function place(page: Page, id: number, x: number, y: number, aim: number, weapon: Weapon = "carbine"): Promise<void> {
  await run(
    page,
    `(() => {
      const s = __echo.game.sim.soldier(${id});
      const w = ${js(weapon)};
      const slot = w === "sidearm" ? 1 : w === "knife" ? 2 : ["he", "flash", "smoke"].includes(w) ? 3 : 0;
      if (slot === 0) s.slots[0] = { id: w, mag: w === "carbine" ? 30 : w === "scattergun" ? 7 : 5, reserve: 90 };
      if (slot === 3) s.grenadeKind = w;
      s.activeSlot = slot;
      s.drawTimer = 0;
      s.aim = ${aim};
      __echo.teleport(${x}, ${y}, ${id});
    })()`,
  );
}

/** Add a bot of `team` (returns its id). */
async function recruit(page: Page, team: 0 | 1, name: string): Promise<number> {
  return (await run(page, `__echo.game.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true }).id`)) as number;
}

const pin = (x: number, y: number, viewHeight: number) => `__echo.camera(${js({ x, y, viewHeight })})`;

/** Render once and wait for the GPU so the first snapshot does not time out on shader builds. */
async function warmUp(page: Page): Promise<void> {
  const ms = await run(page, `(() => { const g = __echo.game; const gl = g.renderer.gl; const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return Math.round(performance.now() - t); })()`);
  console.log(`[soldier] warm-up frame: ${ms} ms (software GL)`);
}

/** Log what the soldier system drew; fail when nothing was. */
async function stats(page: Page, label: string, minDrawn = 1): Promise<void> {
  const s = (await run(page, `JSON.stringify(__echo.ext.soldier.stats())`)) as string;
  console.log(`[soldier] ${label}: ${s}`);
  if ((JSON.parse(s) as { drawn: number }).drawn < minDrawn) fail(`${label}: fewer than ${minDrawn} soldiers drawn`);
}

/** Both teams in a row, one weapon each, facing east: soldiers [player, Viper, ...recruits]. */
async function lineup(page: Page, x: number, y: number, weapons: readonly Weapon[]): Promise<number[]> {
  const ids = (await run(page, `__echo.game.sim.state.soldiers.map((s) => s.id)`)) as number[];
  while (ids.length < weapons.length * 2) ids.push(await recruit(page, (ids.length % 2) as 0 | 1, `R${ids.length}`));
  const byTeam = (await run(page, `__echo.game.sim.state.soldiers.map((s) => [s.id, s.team])`)) as [number, number][];
  const team = new Map(byTeam);
  const raiders = ids.filter((id) => team.get(id) === 0);
  const force = ids.filter((id) => team.get(id) === 1);
  for (let i = 0; i < weapons.length; i++) {
    await place(page, raiders[i]!, x + i * 1.6, y, 0, weapons[i]);
    await place(page, force[i]!, x + i * 1.6, y + 1.5, 0, weapons[i]);
  }
  return ids;
}

const WEAPONS: readonly Weapon[] = ["carbine", "scattergun", "longshot", "sidearm", "knife", "he"];

/**
 * Film the player moving (`move`: a world direction, `walk`: Shift) at 0.25×
 * while aiming at a point (or turning the aim through `spinAim` radians),
 * `frames` shots `every` real seconds apart, the camera held close over the
 * soldier (`view` metres tall).
 */
async function film(page: Page, snap: (n: string) => Promise<void>, label: string, o: { from: [number, number]; move: [number, number]; aim: [number, number]; frames: number; every: number; walk?: boolean; view?: number; spinAim?: number }): Promise<void> {
  const start = Math.atan2(o.aim[1] - o.from[1], o.aim[0] - o.from[0]);
  await place(page, (await run(page, `__echo.game.localId`)) as number, o.from[0], o.from[1], start);
  await run(page, `__echo.setAim(${o.aim[0]}, ${o.aim[1]})`);
  await run(page, `__echo.debugStep(0.4)`);
  const cmd = { moveX: o.move[0], moveY: o.move[1], buttons: o.walk ? BUTTON.Walk : 0 };
  for (let i = 0; i < o.frames; i++) {
    const me = (await run(page, `__echo.soldier()`)) as { x: number; y: number };
    if (o.spinAim) {
      const a = start + (o.spinAim * i) / o.frames;
      await run(page, `__echo.setAim(${me.x + Math.cos(a) * 5}, ${me.y + Math.sin(a) * 5})`);
    }
    await run(page, `__echo.debugStep(${o.every}, 60, ${js(cmd)})`);
    const now = (await run(page, `__echo.soldier()`)) as { x: number; y: number };
    await run(page, `${pin(now.x, now.y, o.view ?? 3.2)}; __echo.game.render()`);
    await snap(`${label}-${String(i).padStart(2, "0")}`);
  }
  await run(page, `__echo.camera(null)`);
}

/**
 * Snap `n` frames `every` real seconds apart holding `cmd`, the camera over
 * the player (or over `at`: a soldier id, or a fixed point).
 */
async function frames(page: Page, snap: (n: string) => Promise<void>, label: string, n: number, every: number, cmd: Record<string, number> = {}, view = 3.2, at?: number | [number, number]): Promise<void> {
  for (let i = 0; i < n; i++) {
    await run(page, `__echo.debugStep(${every}, 60, ${js(cmd)})`);
    const c = Array.isArray(at) ? { x: at[0], y: at[1] } : ((await run(page, `__echo.soldier(${at ?? ""})`)) as { x: number; y: number });
    await run(page, `${pin(c.x + (at === undefined ? 0.3 : 0), c.y, view)}; __echo.game.render()`);
    await snap(`${label}-${String(i).padStart(2, "0")}`);
  }
}

/** Press (one tick's worth at any slow motion) then let go. */
async function press(page: Page, cmd: Record<string, number>): Promise<void> {
  await run(page, `__echo.debugStep(${await tickTime(page)}, 60, ${js(cmd)})`);
}

/** Real seconds that surely hold one sim tick at the current slow motion. */
async function tickTime(page: Page): Promise<number> {
  const scale = (await run(page, `__echo.game.settings.slowMotion`)) as number;
  return Math.max(1 / 60, (1.5 / 64) / scale);
}

/** The player: at (x, y) aiming east with `weapon`, still, ready. */
async function ready(page: Page, x: number, y: number, weapon: Weapon): Promise<number> {
  const id = (await run(page, `__echo.game.localId`)) as number;
  await place(page, id, x, y, 0, weapon);
  await run(page, `__echo.setAim(${x + 8}, ${y})`);
  await run(page, `__echo.debugStep(0.5)`);
  return id;
}

export const SOLDIER_SCENARIOS: Scenarios = {
  async "soldier-look"(page, snap) {
    await stage(page, "noon", false);
    await lineup(page, 27.5, 20.8, WEAPONS);
    await run(page, `__echo.setAim(45, 20.8)`);
    await run(page, `__echo.debugStep(0.6)`);
    await warmUp(page);
    await run(page, pin(29.1, 21.55, 3.2));
    await run(page, `__echo.debugStep(0.05)`);
    await snap("close-carbine-scattergun");
    await run(page, pin(33.9, 21.55, 3.2));
    await run(page, `__echo.debugStep(0.05)`);
    await snap("close-sidearm-knife-grenade");
    await run(page, pin(31.5, 21.55, 15));
    await run(page, `__echo.debugStep(0.05)`);
    await snap("play-zoom");
    await stats(page, "lineup", 12);
  },

  /** PLAN §7 M2 "done when": walking, strafing, backpedalling and turning at 0.25×, frame by frame. */
  async "soldier-walk"(page, snap) {
    const ids = await stage(page, "golden", false);
    await place(page, ids[1]!, 40, 6, 0);
    await run(page, `__echo.slowMotion(0.25)`);
    await run(page, `__echo.debugStep(0.2)`);
    await warmUp(page);
    await film(page, snap, "run", { from: [28.5, 21.5], move: [1, 0], aim: [45, 21.5], frames: 10, every: 0.2 });
    await film(page, snap, "strafe", { from: [33.5, 19.5], move: [0, 1], aim: [45, 21.5], frames: 10, every: 0.2 });
    await film(page, snap, "backpedal", { from: [35.5, 21.5], move: [-1, 0], aim: [45, 21.5], frames: 10, every: 0.2 });
    await film(page, snap, "walk", { from: [29.5, 22.5], move: [0.7071, -0.7071], aim: [29.5, 10], frames: 8, every: 0.3, walk: true });
    await film(page, snap, "turn", { from: [33.5, 21.5], move: [0, 0], aim: [40, 21.5], frames: 8, every: 0.3, spinAim: Math.PI * 1.2 });
    await run(page, `__echo.slowMotion(1)`);
    await stats(page, "walk");
  },

  /** Recoil: a carbine burst (the gun kicks back, the shoulders roll), then a Scattergun shot and its pump, 0.25×. */
  async "soldier-fire"(page, snap) {
    const ids = await stage(page, "golden", false);
    await place(page, ids[1]!, 40, 6, 0);
    await ready(page, 29.5, 21.5, "carbine");
    await warmUp(page);
    await run(page, `__echo.slowMotion(0.25)`);
    await frames(page, snap, "burst", 10, 0.06, { buttons: BUTTON.Fire });
    await frames(page, snap, "settle", 2, 0.4);
    await ready(page, 29.5, 21.5, "scattergun");
    await press(page, { buttons: BUTTON.Fire });
    await frames(page, snap, "pump", 8, 0.25);
    await run(page, `__echo.slowMotion(1)`);
    await stats(page, "fire");
  },

  /** Keyframed reloads: Carbine (mag out, fetch, mag in, charging handle), Scattergun shells and pump, Longshot bolt, Sidearm slide. */
  async "soldier-reload"(page, snap) {
    const ids = await stage(page, "noon", false);
    await place(page, ids[1]!, 40, 6, 0);
    const me = await ready(page, 29.5, 21.5, "carbine");
    await warmUp(page);
    const drain = (mag: number) => run(page, `__echo.game.sim.soldier(${me}).slots[__echo.game.sim.soldier(${me}).activeSlot].mag = ${mag}`);
    await drain(3);
    await press(page, { buttons: BUTTON.Reload });
    await frames(page, snap, "carbine", 9, 0.27);
    await ready(page, 29.5, 21.5, "scattergun");
    await drain(4);
    await press(page, { buttons: BUTTON.Reload });
    await frames(page, snap, "scattergun", 9, 0.22);
    await ready(page, 29.5, 21.5, "longshot");
    await drain(1);
    await press(page, { buttons: BUTTON.Reload });
    await frames(page, snap, "longshot", 8, 0.4);
    await ready(page, 29.5, 21.5, "sidearm");
    await drain(2);
    await press(page, { buttons: BUTTON.Reload });
    await frames(page, snap, "sidearm", 6, 0.3);
    await stats(page, "reload");
  },

  /** A switch lowers the carbine, swaps and raises the sidearm; then back (0.25×). */
  async "soldier-switch"(page, snap) {
    const ids = await stage(page, "golden", false);
    await place(page, ids[1]!, 40, 6, 0);
    await ready(page, 29.5, 21.5, "carbine");
    await warmUp(page);
    await run(page, `__echo.slowMotion(0.25)`);
    await press(page, { slot: 1 });
    await frames(page, snap, "to-sidearm", 7, 0.22);
    await press(page, { slot: 0 });
    await frames(page, snap, "to-carbine", 8, 0.45);
    await run(page, `__echo.slowMotion(1)`);
  },

  /** Hits make the torso and head flinch; the killing shot drops the soldier along it; dummies fall and stand up. */
  async "soldier-hit"(page, snap) {
    const ids = await stage(page, "golden", false);
    const foe = ids[1]!;
    await place(page, foe, 33.5, 21.5, Math.PI, "carbine");
    await ready(page, 29.5, 21.5, "carbine");
    await run(page, `__echo.setAim(33.5, 21.5)`);
    await run(page, `__echo.debugStep(0.3)`);
    await warmUp(page);
    await run(page, `__echo.slowMotion(0.25)`);
    await press(page, { buttons: BUTTON.Fire });
    await frames(page, snap, "flinch", 6, 0.12, {}, 3.2, foe);
    await run(page, `__echo.slowMotion(1)`);
    await run(page, `__echo.debugStep(0.5)`);
    // Fire until the second-to-last shot, then film the killing one.
    let alive = true;
    for (let i = 0; i < 40 && alive; i++) {
      const hp = (await run(page, `__echo.game.sim.soldier(${foe}).hp`)) as number;
      if (hp <= 34) break;
      await press(page, { buttons: BUTTON.Fire });
      await run(page, `__echo.debugStep(0.2)`);
      alive = (await run(page, `__echo.game.sim.soldier(${foe}).alive`)) as boolean;
    }
    await run(page, `__echo.slowMotion(0.25)`);
    for (let i = 0; i < 20 && ((await run(page, `__echo.game.sim.soldier(${foe}).alive`)) as boolean); i++) await press(page, { buttons: BUTTON.Fire });
    if ((await run(page, `__echo.game.sim.soldier(${foe}).alive`)) as boolean) fail("the foe did not die");
    await frames(page, snap, "death", 10, 0.3, {}, 3.6, [33.9, 21.5]);
    await run(page, `__echo.slowMotion(1)`);
    await run(page, `__echo.debugStep(2)`);
    await stats(page, "after the kill");
    // The range: a dummy at 5 m wobbles, falls, and stands back up.
    await ready(page, 4.5, 39.5, "carbine");
    await run(page, `__echo.setAim(9.5, 39.5)`);
    await run(page, `__echo.debugStep(0.3)`);
    await frames(page, snap, "dummy-ready", 1, 0.1, {}, 3.2, [9.5, 39.5]);
    await press(page, { buttons: BUTTON.Fire });
    await frames(page, snap, "dummy-wobble", 3, 0.08, {}, 3.2, [9.5, 39.5]);
    await run(page, `__echo.debugStep(1.2, 60, { buttons: ${BUTTON.Fire} })`);
    await frames(page, snap, "dummy-down", 2, 0.4, {}, 3.2, [9.5, 39.5]);
    await run(page, `__echo.debugStep(2.6)`);
    await frames(page, snap, "dummy-up", 4, 0.15, {}, 3.2, [9.5, 39.5]);
  },

  /** Both teams side by side at play zoom (15 tiles), at noon, golden hour and night: they must read at a glance. */
  async "soldier-teams"(page, snap) {
    await stage(page, "noon", false);
    await lineup(page, 28.5, 20.8, ["carbine", "longshot", "sidearm"]);
    await run(page, `__echo.setAim(45, 20.8)`);
    await run(page, `__echo.debugStep(0.6)`);
    await warmUp(page);
    for (const time of ["noon", "golden", "night"]) {
      await run(page, `__echo.timeOfDay(${js(time)})`);
      await run(page, pin(31, 21.55, 15));
      await run(page, `__echo.debugStep(0.6)`);
      await snap(`${time}-play`);
      await run(page, pin(30.1, 21.55, 5));
      await run(page, `__echo.debugStep(0.05)`);
      await snap(`${time}-near`);
    }
    await run(page, `__echo.camera(null)`);
    await stats(page, "teams", 6);
  },

  /** Night in the tunnel: flashlights throw shadowed cones; the local soldier keeps a rim light in the dark. */
  async "soldier-night"(page, snap) {
    const ids = await stage(page, "night", true);
    const me = ids[0]!;
    const foe = ids[1]!;
    const mate = await recruit(page, 0, "Mate");
    await place(page, me, 21.5, 30.5, 0, "carbine");
    await place(page, mate, 20.3, 31.3, -0.2, "scattergun");
    await place(page, foe, 28.5, 30.4, Math.PI, "carbine");
    for (const id of [me, mate, foe]) await run(page, `__echo.game.sim.soldier(${id}).flashlight = true`);
    await run(page, `__echo.setAim(30, 30.5)`);
    await run(page, `__echo.debugStep(0.8)`);
    await warmUp(page);
    await snap("tunnel-play");
    await run(page, pin(24.5, 30.8, 7));
    await run(page, `__echo.debugStep(0.05)`);
    await snap("tunnel-near");
    for (const id of [me, mate, foe]) await run(page, `__echo.game.sim.soldier(${id}).flashlight = false`);
    await run(page, `__echo.debugStep(0.05)`);
    await snap("tunnel-lights-off");
    await run(page, `__echo.camera(null)`);
    const s = JSON.parse((await run(page, `JSON.stringify(__echo.ext.soldier.stats())`)) as string) as { drawn: number };
    console.log(`[soldier] night: ${JSON.stringify(s)}`);
    if (s.drawn < 2) fail("night: the player and the teammate must be drawn");
  },

  /** A grenade: pin pulled, arm cocked, thrown, the next raised; the knife's slash and stab (0.25×). */
  async "soldier-throw"(page, snap) {
    const ids = await stage(page, "golden", false);
    await place(page, ids[1]!, 40, 6, 0);
    await ready(page, 29.5, 21.5, "he");
    await warmUp(page);
    await run(page, `__echo.slowMotion(0.25)`);
    await frames(page, snap, "pin-cock", 5, 0.25, { buttons: BUTTON.Fire });
    await frames(page, snap, "throw", 6, 0.25);
    await ready(page, 29.5, 21.5, "knife");
    await press(page, { buttons: BUTTON.Fire });
    await frames(page, snap, "slash", 6, 0.2);
    await frames(page, snap, "rest", 1, 1);
    await press(page, { buttons: BUTTON.Alt });
    await frames(page, snap, "stab", 6, 0.3);
    await run(page, `__echo.slowMotion(1)`);
  },
};
