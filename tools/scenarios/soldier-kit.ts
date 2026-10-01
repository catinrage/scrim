/**
 * Helpers for the soldier track's shot scenarios (tools/scenarios/soldier.ts):
 * staging soldiers, pinning the camera, filming frame sequences.
 */
import type { Page } from "playwright-core";
import { BUTTON } from "../../src/sim/command";
import { fail, reopen, run } from "./common";

export const js = (v: unknown) => JSON.stringify(v);

export type Weapon = "carbine" | "scattergun" | "longshot" | "sidearm" | "knife" | "he" | "flash" | "smoke";

/**
 * The soldier scenarios are staged on Dust Yard (its courtyard, walls and palms): reopen on it unless the page is
 * already (Dust Valley is the default map; SHOT_QUERY="map=dust-yard" skips the reload).
 */
export async function onDustYard(page: Page): Promise<void> {
  if (((await run(page, `__scrim.game.sim.map.data.def.id`)) as string) !== "dust-yard") await reopen(page, "map=dust-yard");
}

/** On Dust Yard: bots still, fog of war as asked, the hour, and the soldiers' ids ([0] = the player). */
export async function stage(page: Page, time: string | number, fog = true): Promise<number[]> {
  await onDustYard(page);
  await run(page, `(() => { const g = __scrim.game; g.settings.botsAi = false; g.settings.fogOfWar = ${fog}; g.applySettings(); })()`);
  await run(page, `__scrim.timeOfDay(${js(time)})`);
  return (await run(page, `__scrim.game.sim.state.soldiers.map((s) => s.id)`)) as number[];
}

/** Put soldier `id` at (x, y) facing `aim` with `weapon` in hand (the sandbox's own sim, no draw time). */
export async function place(page: Page, id: number, x: number, y: number, aim: number, weapon: Weapon = "carbine"): Promise<void> {
  await run(
    page,
    `(() => {
      const s = __scrim.game.sim.soldier(${id});
      const w = ${js(weapon)};
      // A primary comes fresh (full, 90 spare); the sidearm, the knife and a grenade are the ones carried.
      if (["sidearm", "knife", "he", "flash", "smoke"].includes(w)) __scrim.pick(w, ${id});
      else __scrim.stow(w, { reserve: 90 }, ${id}) && __scrim.pick(w, ${id});
      s.drawTimer = 0;
      s.aim = ${aim};
      __scrim.teleport(${x}, ${y}, ${id});
    })()`,
  );
}

/** Add a bot of `team` (returns its id). */
export async function recruit(page: Page, team: 0 | 1, name: string): Promise<number> {
  return (await run(page, `__scrim.game.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true }).id`)) as number;
}

export const pin = (x: number, y: number, viewHeight: number) => `__scrim.camera(${js({ x, y, viewHeight })})`;

/** Render once and wait for the GPU so the first snapshot does not time out on shader builds. */
export async function warmUp(page: Page): Promise<void> {
  const ms = await run(page, `(() => { const g = __scrim.game; const gl = g.renderer.gl; const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return Math.round(performance.now() - t); })()`);
  console.log(`[soldier] warm-up frame: ${ms} ms (software GL)`);
}

/** Log what the soldier system drew; fail when nothing was. */
export async function stats(page: Page, label: string, minDrawn = 1): Promise<void> {
  const s = (await run(page, `JSON.stringify(__scrim.ext.soldier.stats())`)) as string;
  console.log(`[soldier] ${label}: ${s}`);
  if ((JSON.parse(s) as { drawn: number }).drawn < minDrawn) fail(`${label}: fewer than ${minDrawn} soldiers drawn`);
}

/** Both teams in a row, one weapon each, facing east: soldiers [player, Viper, ...recruits]. */
export async function lineup(page: Page, x: number, y: number, weapons: readonly Weapon[]): Promise<number[]> {
  const ids = (await run(page, `__scrim.game.sim.state.soldiers.map((s) => s.id)`)) as number[];
  while (ids.length < weapons.length * 2) ids.push(await recruit(page, (ids.length % 2) as 0 | 1, `R${ids.length}`));
  const byTeam = (await run(page, `__scrim.game.sim.state.soldiers.map((s) => [s.id, s.team])`)) as [number, number][];
  const team = new Map(byTeam);
  const raiders = ids.filter((id) => team.get(id) === 0);
  const force = ids.filter((id) => team.get(id) === 1);
  for (let i = 0; i < weapons.length; i++) {
    await place(page, raiders[i]!, x + i * 1.6, y, 0, weapons[i]);
    await place(page, force[i]!, x + i * 1.6, y + 1.5, 0, weapons[i]);
  }
  return ids;
}

export const WEAPONS: readonly Weapon[] = ["carbine", "scattergun", "longshot", "sidearm", "knife", "he"];

/**
 * Film the player moving (`move`: a world direction, `walk`: Shift) at 0.25×
 * while aiming at a point (or turning the aim through `spinAim` radians),
 * `frames` shots `every` real seconds apart, the camera held close over the
 * soldier (`view` metres tall).
 */
export async function film(page: Page, snap: (n: string) => Promise<void>, label: string, o: { from: [number, number]; move: [number, number]; aim: [number, number]; frames: number; every: number; walk?: boolean; view?: number; spinAim?: number }): Promise<void> {
  const start = Math.atan2(o.aim[1] - o.from[1], o.aim[0] - o.from[0]);
  await place(page, (await run(page, `__scrim.game.localId`)) as number, o.from[0], o.from[1], start);
  await run(page, `__scrim.setAim(${o.aim[0]}, ${o.aim[1]})`);
  await run(page, `__scrim.debugStep(0.4)`);
  const cmd = { moveX: o.move[0], moveY: o.move[1], buttons: o.walk ? BUTTON.Walk : 0 };
  for (let i = 0; i < o.frames; i++) {
    const me = (await run(page, `__scrim.soldier()`)) as { x: number; y: number };
    if (o.spinAim) {
      const a = start + (o.spinAim * i) / o.frames;
      await run(page, `__scrim.setAim(${me.x + Math.cos(a) * 5}, ${me.y + Math.sin(a) * 5})`);
    }
    await run(page, `__scrim.debugStep(${o.every}, 60, ${js(cmd)})`);
    const now = (await run(page, `__scrim.soldier()`)) as { x: number; y: number };
    await run(page, `${pin(now.x, now.y, o.view ?? 3.2)}; __scrim.game.render()`);
    await snap(`${label}-${String(i).padStart(2, "0")}`);
  }
  await run(page, `__scrim.camera(null)`);
}

/**
 * Snap `n` frames `every` real seconds apart holding `cmd`, the camera over
 * the player (or over `at`: a soldier id, or a fixed point).
 */
export async function frames(page: Page, snap: (n: string) => Promise<void>, label: string, n: number, every: number, cmd: Record<string, number> = {}, view = 3.2, at?: number | [number, number]): Promise<void> {
  for (let i = 0; i < n; i++) {
    await run(page, `__scrim.debugStep(${every}, 60, ${js(cmd)})`);
    const c = Array.isArray(at) ? { x: at[0], y: at[1] } : ((await run(page, `__scrim.soldier(${at ?? ""})`)) as { x: number; y: number });
    await run(page, `${pin(c.x + (at === undefined ? 0.3 : 0), c.y, view)}; __scrim.game.render()`);
    await snap(`${label}-${String(i).padStart(2, "0")}`);
  }
}

/** Press (one tick's worth at any slow motion) then let go. */
export async function press(page: Page, cmd: Record<string, number>): Promise<void> {
  await run(page, `__scrim.debugStep(${await tickTime(page)}, 60, ${js(cmd)})`);
}

/** Real seconds that surely hold one sim tick at the current slow motion. */
export async function tickTime(page: Page): Promise<number> {
  const scale = (await run(page, `__scrim.game.settings.slowMotion`)) as number;
  return Math.max(1 / 60, (1.5 / 64) / scale);
}

/** The player: at (x, y) aiming east with `weapon`, still, ready. */
export async function ready(page: Page, x: number, y: number, weapon: Weapon): Promise<number> {
  const id = (await run(page, `__scrim.game.localId`)) as number;
  await place(page, id, x, y, 0, weapon);
  await run(page, `__scrim.setAim(${x + 8}, ${y})`);
  await run(page, `__scrim.debugStep(0.5)`);
  return id;
}

