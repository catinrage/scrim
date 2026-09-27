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

export const SOLDIER_SCENARIOS: Scenarios = {
  async "soldier-look"(page, snap) {
    await stage(page, "noon", false);
    await lineup(page, 22.5, 13, WEAPONS);
    await run(page, `__echo.setAim(40, 13)`);
    await run(page, `__echo.debugStep(0.6)`);
    await warmUp(page);
    await run(page, pin(24.1, 13.75, 3.2));
    await run(page, `__echo.debugStep(0.05)`);
    await snap("close-carbine-scattergun");
    await run(page, pin(28.9, 13.75, 3.2));
    await run(page, `__echo.debugStep(0.05)`);
    await snap("close-sidearm-knife-grenade");
    await run(page, pin(26.5, 13.75, 15));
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
};
