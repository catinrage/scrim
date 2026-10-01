/**
 * The playtest round's feel (docs/ROADMAP.md Phase 0b), on Dust Yard at noon, bots' AI off:
 *
 *  - feel-punch: the player aims east; Viper, 4 m to its right, puts one AK round into it (god mode: no harm)
 *                at 0.25×: the crosshair and the body jolt left as the round lands and ease back (sim/punch.ts,
 *                client/shown-punch.ts). The camera holds still over the player and its aim point.
 *  - feel-idle:  soldiers standing still breathe (client/rig/breath.ts), a close camera: stills a second apart,
 *                crouched and standing; with SHOT_VIDEO=1 a real-time video of the same.
 */
import { BUTTON } from "../../src/sim/command";
import { fail, run, type Scenarios } from "./common";
import { js, pin, place, stage, warmUp } from "./soldier-kit";

/** Where the player stands and aims (the open ground south of the pool, clear of the palms), and Viper 4 m to its right. */
const ME = { x: 28.5, y: 22.5 };
const AIM = { x: 36.5, y: 22.5 };
const VIPER = { x: 28.5, y: 26.5 };

/** Step `seconds` of real time (60 fps), pin the camera and render. */
async function stepAndPin(page: Parameters<Scenarios[string]>[0], seconds: number, at: { x: number; y: number }, view: number): Promise<void> {
  await run(page, `__scrim.debugStep(${seconds})`);
  await run(page, `${pin(at.x, at.y, view)}; __scrim.game.render()`);
}

export const FEEL_SCENARIOS: Scenarios = {
  async "feel-punch"(page, snap) {
    const [me, viper] = await stage(page, "noon", false);
    await run(page, `(() => { const g = __scrim.game; g.settings.godMode = true; g.settings.hitFlash = false; g.applySettings(); })()`);
    await place(page, me!, ME.x, ME.y, 0, "carbine");
    await place(page, viper!, VIPER.x, VIPER.y, -Math.PI / 2, "carbine");
    await run(page, `__scrim.arm("ak47", {}, ${viper})`);
    await run(page, `__scrim.setAim(${AIM.x}, ${AIM.y})`);
    const centre = { x: (ME.x + AIM.x) / 2, y: ME.y + 1.2 };
    await stepAndPin(page, 0.6, centre, 7.5);
    await warmUp(page);
    await snap("before");
    await run(page, `__scrim.slowMotion(0.25)`);
    // One round, north, across the player's facing from its right.
    await run(page, `__scrim.game.puppets.set(${viper}, ${js({ aimAngle: -Math.PI / 2, buttons: BUTTON.Fire })})`);
    await run(page, `__scrim.debugStep(${1.5 / 64 / 0.25})`);
    await run(page, `__scrim.game.puppets.set(${viper}, ${js({ aimAngle: -Math.PI / 2 })})`);
    const punch = (await run(page, `__scrim.game.sim.soldier(${me}).punch`)) as number;
    console.log(`[feel] the sim's punch after the hit: ${((punch * 180) / Math.PI).toFixed(2)}°`);
    if (!(punch < 0)) fail(`the round from the right should punch the aim left (−), got ${punch}`);
    for (let i = 0; i < 12; i++) {
      await stepAndPin(page, 0.1, centre, 7.5);
      const shown = (await run(page, `__scrim.ext.soldier.pose(${me}).aim`)) as number;
      await snap(`t${String(i).padStart(2, "0")}-${((shown * 180) / Math.PI).toFixed(2)}deg`);
    }
    await run(page, `__scrim.slowMotion(1)`);
  },

  async "feel-idle"(page, snap) {
    const ids = await stage(page, "noon", false);
    const [me, viper] = ids;
    await place(page, me!, ME.x, ME.y, 0, "carbine");
    await place(page, viper!, ME.x + 1.6, ME.y + 0.2, 0.3, "carbine");
    await run(page, `__scrim.arm("ak47", {}, ${viper})`);
    await run(page, `__scrim.setAim(${AIM.x}, ${AIM.y})`);
    const at = { x: ME.x + 0.8, y: ME.y + 0.3 };
    await stepAndPin(page, 1, at, 2.6);
    await warmUp(page);
    // Frames 1/8 s apart (ffmpeg -framerate 8 plays them in real time): standing 8 s, then crouched 4 s.
    for (let i = 0; i < 64; i++) {
      await stepAndPin(page, 0.125, at, 2.6);
      await snap(`standing-${String(i).padStart(2, "0")}`);
    }
    const breathing = (await run(page, `[${me}, ${viper}].map((id) => __scrim.ext.soldier.breathing(id))`)) as number[];
    console.log(`[feel] breathing: ${breathing.map((b) => b.toFixed(2)).join(", ")}`);
    if (breathing.some((b) => b < 0.9)) fail("soldiers standing still should breathe");
    await run(page, `__scrim.hold(${js({ buttons: BUTTON.Crouch })})`);
    await stepAndPin(page, 1.2, at, 2.6);
    for (let i = 0; i < 32; i++) {
      await stepAndPin(page, 0.125, at, 2.6);
      await snap(`crouched-${String(i).padStart(2, "0")}`);
    }
    await run(page, `__scrim.hold(null)`);
  },
};
