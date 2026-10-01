/**
 * `fx-tracer` (effects track): the tracer at its speed (client/tracer.ts,
 * 300 m/s), frame by frame. A carbine fired along the courtyard's open row at
 * Viper 24 m away, by day and by night, at 1× (a streak crossing the view in a
 * few frames) and at 0.25× (the sandbox's slow motion, to admire it); then a
 * burst. Every frame after the trigger is saved, at 60 fps, with the camera
 * pinned over the whole flight; the log says when the hit showed.
 */
import type { Page } from "playwright-core";
import { fail, run } from "./common";
import { arm, fireShots, js, pin, still, unpin, warmUp } from "./effects-kit";

/** Where the shooter stands and where Viper stands, 24 m due east along the open row y = 20.5. */
const FROM = { x: 14.5, y: 20.5 };
const TARGET = { x: 38.5, y: 20.5 };

/** Advance one 60 fps frame (slow motion scales it), render it and save it. */
async function frame(page: Page, snap: (name: string) => Promise<void>, label: string): Promise<void> {
  await run(page, "__scrim.game.advance(1 / 60)");
  await snap(label);
}

/** Viper's hit feedback as shown: its health on the HUD's books (the tag) and in the sim. */
const viper = (page: Page): Promise<{ sim: number; shown: number }> =>
  run(page, `(() => { const v = __scrim.game.sim.state.soldiers.find((s) => s.isBot); return { sim: v.hp, shown: __scrim.ext.ui.vitals(v.id).hp }; })()`) as Promise<{ sim: number; shown: number }>;

/** Viper back on its mark (up again if a burst felled it) with `hp` health. */
async function placeViper(page: Page, hp: number): Promise<void> {
  await run(page, `(() => { const v = __scrim.game.sim.state.soldiers.find((s) => s.isBot); if (!v.alive) v.respawnTimer = 0; })()`);
  await run(page, "__scrim.debugStep(0.05)");
  await run(page, `(() => { const v = __scrim.game.sim.state.soldiers.find((s) => s.isBot); __scrim.teleport(${TARGET.x}, ${TARGET.y}, v.id); v.hp = ${hp}; })()`);
}

/** One shot at `scale` (slow motion), then `frames` frames saved; logs the frame at which Viper's shown health dropped. */
async function oneShot(page: Page, snap: (name: string) => Promise<void>, tag: string, frames: number, scale = 1): Promise<void> {
  await run(page, "__scrim.slowMotion(1)");
  await placeViper(page, 100);
  // The spread settles at full speed first, so the one round goes where it is aimed.
  await run(page, "__scrim.slowMotion(1)");
  await run(page, "__scrim.debugStep(0.6)");
  await run(page, `__scrim.slowMotion(${scale})`);
  await fireShots(page, 1);
  await snap(`${tag}-trigger`);
  let landed = -1;
  for (let i = 1; i <= frames; i++) {
    await frame(page, snap, `${tag}-f${String(i).padStart(2, "0")}`);
    const hp = await viper(page);
    if (landed < 0 && hp.shown < 100) landed = i;
  }
  const hp = await viper(page);
  console.log(`[fx-tracer] ${tag}: Viper sim hp ${hp.sim}, shown ${hp.shown}; the hit showed at frame ${landed}`);
  if (hp.sim >= 100) fail(`${tag}: the round never hit Viper`);
  if (landed < 0) fail(`${tag}: the hit never showed`);
}

/** Hold the trigger for four rounds at `scale`, then keep holding it `frames` frames, each saved. */
async function burst(page: Page, snap: (name: string) => Promise<void>, tag: string, scale: number, frames: number): Promise<void> {
  await run(page, "__scrim.slowMotion(1)");
  // Viper soaks the burst (a bot is not spared by god mode).
  await placeViper(page, 5000);
  await run(page, "__scrim.debugStep(0.6)");
  await run(page, `__scrim.slowMotion(${scale})`);
  await fireShots(page, 4);
  await snap(tag);
  for (let i = 1; i <= frames; i++) {
    await run(page, `(() => { const g = __scrim.game; g.forced = { buttons: 1 }; g.advance(1 / 60); g.forced = null; })()`);
    await snap(`${tag}-f${i}`);
  }
}

export async function tracer(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "golden");
  await run(page, `__scrim.teleport(${FROM.x}, ${FROM.y})`);
  await run(page, `(() => { const v = __scrim.game.sim.state.soldiers.find((s) => s.isBot); __scrim.teleport(${TARGET.x}, ${TARGET.y}, v.id); })()`);
  await run(page, `__scrim.setAim(${TARGET.x}, ${TARGET.y})`);
  await arm(page, "carbine");
  await pin(page, (FROM.x + TARGET.x) / 2, FROM.y, 15);
  await run(page, "__scrim.debugStep(0.5)");
  await warmUp(page);
  await snap("day-before");
  // 24 m at 300 m/s: 80 ms, five frames at 60 fps.
  await oneShot(page, snap, "day-1x", 6);
  await oneShot(page, snap, "day-quarter", 22, 0.25);
  await run(page, "__scrim.slowMotion(1)");
  // A burst at 1× (one or two rounds in the air at a time) and at 0.25× (the bolts follow one another).
  await burst(page, snap, "day-burst", 1, 3);
  await burst(page, snap, "day-burst-quarter", 0.25, 8);
  await run(page, `__scrim.timeOfDay(${js("night")})`);
  await run(page, "__scrim.debugStep(1.5)");
  await snap("night-before");
  await oneShot(page, snap, "night-1x", 6);
  await oneShot(page, snap, "night-quarter", 22, 0.25);
  await burst(page, snap, "night-burst", 1, 3);
  await burst(page, snap, "night-burst-quarter", 0.25, 8);
  await run(page, "__scrim.slowMotion(1)");
  await unpin(page);
}
