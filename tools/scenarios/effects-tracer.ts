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
  await run(page, "__echo.game.advance(1 / 60)");
  await snap(label);
}

/** Viper's hit feedback as shown: its health on the HUD's books (the tag) and in the sim. */
const viper = (page: Page): Promise<{ sim: number; shown: number }> =>
  run(page, `(() => { const v = __echo.game.sim.state.soldiers.find((s) => s.isBot); return { sim: v.hp, shown: __echo.ext.ui.vitals(v.id).hp }; })()`) as Promise<{ sim: number; shown: number }>;

/** One shot at `scale` (slow motion), then `frames` frames saved; logs the frame at which Viper's shown health dropped. */
async function oneShot(page: Page, snap: (name: string) => Promise<void>, tag: string, frames: number, scale = 1): Promise<void> {
  await run(page, `(() => { const v = __echo.game.sim.state.soldiers.find((s) => s.isBot); v.hp = 100; })()`);
  // The spread settles at full speed first, so the one round goes where it is aimed.
  await run(page, "__echo.slowMotion(1)");
  await run(page, "__echo.debugStep(0.6)");
  await run(page, `__echo.slowMotion(${scale})`);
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

export async function tracer(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "golden");
  await run(page, `__echo.teleport(${FROM.x}, ${FROM.y})`);
  await run(page, `(() => { const v = __echo.game.sim.state.soldiers.find((s) => s.isBot); __echo.teleport(${TARGET.x}, ${TARGET.y}, v.id); })()`);
  await run(page, `__echo.setAim(${TARGET.x}, ${TARGET.y})`);
  await arm(page, "carbine");
  await pin(page, (FROM.x + TARGET.x) / 2, FROM.y, 15);
  await run(page, "__echo.debugStep(0.5)");
  await warmUp(page);
  await snap("day-before");
  // 24 m at 300 m/s: 80 ms, five frames at 60 fps.
  await oneShot(page, snap, "day-1x", 6);
  await oneShot(page, snap, "day-quarter", 22, 0.25);
  await run(page, "__echo.slowMotion(1)");
  // A burst: several rounds in the air at once.
  await fireShots(page, 4);
  await snap("day-burst");
  await frame(page, snap, "day-burst-next");
  await run(page, `__echo.timeOfDay(${js("night")})`);
  await run(page, "__echo.debugStep(1.5)");
  await snap("night-before");
  await oneShot(page, snap, "night-1x", 6);
  await oneShot(page, snap, "night-quarter", 22, 0.25);
  await run(page, "__echo.slowMotion(1)");
  await fireShots(page, 4);
  await snap("night-burst");
  await unpin(page);
}
