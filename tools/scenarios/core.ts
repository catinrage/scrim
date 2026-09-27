/**
 * Core scenarios (lead): the M0 skeleton — camera, walls, movement, the live
 * loop, and `custom` (SHOT_SCRIPT). Tracks add theirs in their own files.
 */
import { fail, holdUntil, log, run, viewport, type Scenarios } from "./common";

export const CORE_SCENARIOS: Scenarios = {
  /** The yard from the spawn, then aimed four ways (the camera leans toward the aim). */
  async basic(page, snap) {
    await run(page, "__echo.setAim(30, 10.5)");
    await run(page, "__echo.debugStep(1.0)");
    await snap("spawn-aim-east");
    await run(page, "__echo.setAim(12, 4)");
    await run(page, "__echo.debugStep(1.0)");
    await snap("aim-north-west");
    await run(page, "__echo.setAim(20, 20)");
    await run(page, "__echo.debugStep(1.0)");
    await snap("aim-south");
    await log(page, "soldier");
  },
  /** Walls of three heights near the screen edges: they must lean away from the centre. */
  async walls(page, snap) {
    for (const [x, y, label] of [
      [15, 9, "tall-block"],
      [30, 5, "room"],
      [22, 15, "low-and-crates"],
      [10, 15, "arcade"],
    ] as const) {
      await run(page, `__echo.teleport(${x}, ${y})`);
      await run(page, `__echo.setAim(${x + 0.01}, ${y})`);
      await run(page, "__echo.debugStep(0.5)");
      await snap(label);
    }
  },
  /** Deterministic movement: commands forced through the sim, snapshots along the way. */
  async move(page, snap) {
    await run(page, "__echo.setAim(30, 10.5)");
    await run(page, "__echo.debugStep(0.3)");
    await snap("start");
    await run(page, "__echo.debugStep(0.8, 60, { moveX: 1, moveY: 0 })");
    await log(page, "after D");
    await snap("moved-east");
    await run(page, "__echo.debugStep(0.6, 60, { moveX: 0, moveY: -1 })");
    await log(page, "after W");
    await snap("moved-north");
    await run(page, "__echo.setAim(10, 16)");
    await run(page, "__echo.debugStep(1.2, 60, { moveX: -0.7071, moveY: 0.7071 })");
    await log(page, "after S+A, aiming south-west");
    await snap("moved-south-west");
    await run(page, "__echo.debugStep(3, 60, { moveX: 1, moveY: 0 })");
    await log(page, "into the crates");
    await snap("blocked-by-crates");
  },
  /** Real-time smoke test through the live loop: WASD on the keyboard, aim with the mouse. */
  async live(page, snap) {
    const { w, h } = viewport();
    await page.mouse.move(w * 0.8, h * 0.5);
    await page.waitForTimeout(800);
    await snap("idle-aim-right");
    await log(page, "idle");
    // Hold each key until the soldier has covered the distance: slow software frames must not drop the press.
    await holdUntil(page, "KeyD", "__echo.soldier().x > 21.5");
    await log(page, "after D");
    await snap("walked-right");
    await page.mouse.move(w * 0.3, h * 0.15);
    await holdUntil(page, "KeyW", "__echo.soldier().y < 9");
    await log(page, "after W, aiming up-left");
    await snap("walked-up-aim-up-left");
    await page.mouse.move(w * 0.5, h * 0.95);
    await page.waitForTimeout(600);
    await log(page, "aiming down");
    await snap("aim-down");
    // Chorded mouse buttons: hold right (scope), then click left (fire) — both must register.
    const held = "[__echo.game.input.isDown('fire'), __echo.game.input.isDown('alt')]";
    await page.mouse.down({ button: "right" });
    await page.mouse.down({ button: "left" });
    const both = (await run(page, held)) as boolean[];
    await page.mouse.up({ button: "right" });
    const fireOnly = (await run(page, held)) as boolean[];
    await page.mouse.up({ button: "left" });
    const none = (await run(page, held)) as boolean[];
    console.log(`chord: right+left ${JSON.stringify(both)}, left only ${JSON.stringify(fireOnly)}, none ${JSON.stringify(none)}`);
    if (!(both[0] && both[1] && fireOnly[0] && !fireOnly[1] && !none[0] && !none[1])) fail("chorded mouse buttons");
  },
  async custom(page, snap) {
    const script = process.env.SHOT_SCRIPT ?? "";
    for (const line of script.split(";;")) {
      const cmd = line.trim();
      if (!cmd) continue;
      if (cmd.startsWith("snap ")) {
        await snap(cmd.slice(5).trim());
        continue;
      }
      if (cmd.startsWith("wait ")) {
        await page.waitForTimeout(Number(cmd.slice(5)));
        continue;
      }
      const out = await run(page, cmd);
      if (out !== undefined) console.log(`=> ${typeof out === "string" ? out : JSON.stringify(out)}`);
    }
  },
};
