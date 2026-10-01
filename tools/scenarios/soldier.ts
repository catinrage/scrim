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
 *  - soldier-read:    readability at play zoom: both teams on sand, paving, in wall shade and under the arcade
 *                     roof, noon / golden hour / night, plus the following camera over the player
 *
 * Every scenario switches the bots' AI off (they stand where they are put). The team skins' scenarios
 * (skins-*) are in skins.ts, the falls short of walls and the fallen seen where they lie in soldier-fall.ts, the
 * playtest round's aim punch and idle breathing (feel-*) in feel.ts.
 */
import { BUTTON } from "../../src/sim/command";
import { fail, run, type Scenarios } from "./common";
import { FEEL_SCENARIOS } from "./feel";
import { SKINS_SCENARIOS } from "./skins";
import { FALL_SCENARIOS } from "./soldier-fall";
import { film, frames, js, lineup, pin, place, press, ready, recruit, stage, stats, warmUp, WEAPONS, type Weapon } from "./soldier-kit";

export const SOLDIER_SCENARIOS: Scenarios = {
  ...SKINS_SCENARIOS,
  ...FALL_SCENARIOS,
  ...FEEL_SCENARIOS,
  async "soldier-look"(page, snap) {
    await stage(page, "noon", false);
    await lineup(page, 27.5, 20.8, WEAPONS);
    await run(page, `__scrim.setAim(45, 20.8)`);
    await run(page, `__scrim.debugStep(0.6)`);
    await warmUp(page);
    await run(page, pin(29.1, 21.55, 3.2));
    await run(page, `__scrim.debugStep(0.05)`);
    await snap("close-carbine-scattergun");
    await run(page, pin(33.9, 21.55, 3.2));
    await run(page, `__scrim.debugStep(0.05)`);
    await snap("close-sidearm-knife-grenade");
    await run(page, pin(31.5, 21.55, 15));
    await run(page, `__scrim.debugStep(0.05)`);
    await snap("play-zoom");
    await stats(page, "lineup", 12);
  },

  /** PLAN §7 M2 "done when": walking, strafing, backpedalling and turning at 0.25×, frame by frame. */
  async "soldier-walk"(page, snap) {
    const ids = await stage(page, "golden", false);
    await place(page, ids[1]!, 40, 6, 0);
    await run(page, `__scrim.slowMotion(0.25)`);
    await run(page, `__scrim.debugStep(0.2)`);
    await warmUp(page);
    await film(page, snap, "run", { from: [28.5, 21.5], move: [1, 0], aim: [45, 21.5], frames: 10, every: 0.2 });
    await film(page, snap, "strafe", { from: [33.5, 19.5], move: [0, 1], aim: [45, 21.5], frames: 10, every: 0.2 });
    await film(page, snap, "backpedal", { from: [35.5, 21.5], move: [-1, 0], aim: [45, 21.5], frames: 10, every: 0.2 });
    await film(page, snap, "walk", { from: [29.5, 22.5], move: [0.7071, -0.7071], aim: [29.5, 10], frames: 8, every: 0.3, walk: true });
    await film(page, snap, "turn", { from: [33.5, 21.5], move: [0, 0], aim: [40, 21.5], frames: 8, every: 0.3, spinAim: Math.PI * 1.2 });
    await run(page, `__scrim.slowMotion(1)`);
    await stats(page, "walk");
  },

  /** Recoil: a carbine burst (the gun kicks back, the shoulders roll), then a Scattergun shot and its pump, 0.25×. */
  async "soldier-fire"(page, snap) {
    const ids = await stage(page, "golden", false);
    await place(page, ids[1]!, 40, 6, 0);
    await ready(page, 29.5, 21.5, "carbine");
    await warmUp(page);
    await run(page, `__scrim.slowMotion(0.25)`);
    await frames(page, snap, "burst", 10, 0.06, { buttons: BUTTON.Fire });
    await frames(page, snap, "settle", 2, 0.4);
    await ready(page, 29.5, 21.5, "scattergun");
    await press(page, { buttons: BUTTON.Fire });
    await frames(page, snap, "pump", 8, 0.25);
    await run(page, `__scrim.slowMotion(1)`);
    await stats(page, "fire");
  },

  /** Keyframed reloads: Carbine (mag out, fetch, mag in, charging handle), Scattergun shells and pump, Longshot bolt, Sidearm slide. */
  async "soldier-reload"(page, snap) {
    const ids = await stage(page, "noon", false);
    await place(page, ids[1]!, 40, 6, 0);
    const me = await ready(page, 29.5, 21.5, "carbine");
    await warmUp(page);
    const drain = (mag: number) => run(page, `__scrim.held(${me}).instance.mag = ${mag}`);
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
    await run(page, `__scrim.slowMotion(0.25)`);
    await press(page, { slot: 1 });
    await frames(page, snap, "to-sidearm", 7, 0.22);
    await press(page, { slot: 0 });
    await frames(page, snap, "to-carbine", 8, 0.45);
    await run(page, `__scrim.slowMotion(1)`);
  },

  /** Hits make the torso and head flinch; the killing shot drops the soldier along it; dummies fall and stand up. */
  async "soldier-hit"(page, snap) {
    const ids = await stage(page, "golden", false);
    const foe = ids[1]!;
    await place(page, foe, 33.5, 21.5, Math.PI, "carbine");
    await ready(page, 29.5, 21.5, "carbine");
    await run(page, `__scrim.setAim(33.5, 21.5)`);
    await run(page, `__scrim.debugStep(0.3)`);
    await warmUp(page);
    await run(page, `__scrim.slowMotion(0.25)`);
    await press(page, { buttons: BUTTON.Fire });
    await frames(page, snap, "flinch", 6, 0.12, {}, 3.2, foe);
    await run(page, `__scrim.slowMotion(1)`);
    await run(page, `__scrim.debugStep(0.5)`);
    // Fire until the second-to-last shot, then film the killing one.
    let alive = true;
    for (let i = 0; i < 40 && alive; i++) {
      const hp = (await run(page, `__scrim.game.sim.soldier(${foe}).hp`)) as number;
      if (hp <= 34) break;
      await press(page, { buttons: BUTTON.Fire });
      await run(page, `__scrim.debugStep(0.2)`);
      alive = (await run(page, `__scrim.game.sim.soldier(${foe}).alive`)) as boolean;
    }
    await run(page, `__scrim.slowMotion(0.25)`);
    for (let i = 0; i < 20 && ((await run(page, `__scrim.game.sim.soldier(${foe}).alive`)) as boolean); i++) await press(page, { buttons: BUTTON.Fire });
    if ((await run(page, `__scrim.game.sim.soldier(${foe}).alive`)) as boolean) fail("the foe did not die");
    await frames(page, snap, "death", 10, 0.3, {}, 3.6, [33.9, 21.5]);
    await run(page, `__scrim.slowMotion(1)`);
    await run(page, `__scrim.debugStep(2)`);
    await stats(page, "after the kill");
    // The range: a dummy at 5 m wobbles, falls, and stands back up.
    await ready(page, 4.5, 37.5, "carbine");
    await run(page, `__scrim.setAim(9.5, 37.5)`);
    await run(page, `__scrim.debugStep(0.3)`);
    await frames(page, snap, "dummy-ready", 1, 0.1, {}, 3.2, [9.5, 37.5]);
    await press(page, { buttons: BUTTON.Fire });
    await frames(page, snap, "dummy-wobble", 3, 0.08, {}, 3.2, [9.5, 37.5]);
    await run(page, `__scrim.debugStep(1.2, 60, { buttons: ${BUTTON.Fire} })`);
    await frames(page, snap, "dummy-down", 2, 0.4, {}, 3.2, [9.5, 37.5]);
    await run(page, `__scrim.debugStep(2.6)`);
    await frames(page, snap, "dummy-up", 4, 0.15, {}, 3.2, [9.5, 37.5]);
  },

  /** Both teams side by side at play zoom (15 tiles), at noon, golden hour and night: they must read at a glance. */
  async "soldier-teams"(page, snap) {
    await stage(page, "noon", false);
    await lineup(page, 28.5, 20.8, ["carbine", "longshot", "sidearm"]);
    await run(page, `__scrim.setAim(45, 20.8)`);
    await run(page, `__scrim.debugStep(0.6)`);
    await warmUp(page);
    for (const time of ["noon", "golden", "night"]) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      await run(page, pin(31, 21.55, 15));
      await run(page, `__scrim.debugStep(0.6)`);
      await snap(`${time}-play`);
      await run(page, pin(30.1, 21.55, 5));
      await run(page, `__scrim.debugStep(0.05)`);
      await snap(`${time}-near`);
    }
    await run(page, `__scrim.camera(null)`);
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
    for (const id of [me, mate, foe]) await run(page, `__scrim.game.sim.soldier(${id}).flashlight = true`);
    await run(page, `__scrim.setAim(30, 30.5)`);
    await run(page, `__scrim.debugStep(0.8)`);
    await warmUp(page);
    await snap("tunnel-play");
    await run(page, pin(24.5, 30.8, 7));
    await run(page, `__scrim.debugStep(0.05)`);
    await snap("tunnel-near");
    for (const id of [me, mate, foe]) await run(page, `__scrim.game.sim.soldier(${id}).flashlight = false`);
    await run(page, `__scrim.debugStep(0.05)`);
    await snap("tunnel-lights-off");
    await run(page, `__scrim.camera(null)`);
    const s = JSON.parse((await run(page, `JSON.stringify(__scrim.ext.soldier.stats())`)) as string) as { drawn: number };
    console.log(`[soldier] night: ${JSON.stringify(s)}`);
    if (s.drawn < 2) fail("night: the player and the teammate must be drawn");
  },

  /** A grenade: pin pulled, arm cocked, thrown, the next raised; the knife's slash and stab (0.25×). */
  async "soldier-throw"(page, snap) {
    const ids = await stage(page, "golden", false);
    await place(page, ids[1]!, 40, 6, 0);
    await ready(page, 29.5, 21.5, "he");
    await warmUp(page);
    await run(page, `__scrim.slowMotion(0.25)`);
    await frames(page, snap, "pin-cock", 5, 0.25, { buttons: BUTTON.Fire });
    await frames(page, snap, "throw", 6, 0.25);
    await ready(page, 29.5, 21.5, "knife");
    await press(page, { buttons: BUTTON.Fire });
    await frames(page, snap, "slash", 6, 0.2);
    await frames(page, snap, "rest", 1, 1);
    await press(page, { buttons: BUTTON.Alt });
    await frames(page, snap, "stab", 6, 0.3);
    await run(page, `__scrim.slowMotion(1)`);
  },

  /**
   * PLAN §10 "SDF soldiers are hard to read at small size": three of each team
   * spread over sun-baked sand, the paving, a wall's shadow and the arcade's
   * shade, seen at play zoom (15 tiles tall) at noon, golden hour and night,
   * then the following camera over the player as the game shows it.
   */
  async "soldier-read"(page, snap) {
    const ids = await stage(page, "golden", false);
    const raiders = [ids[0]!, await recruit(page, 0, "R1"), await recruit(page, 0, "R2")];
    const force = [ids[1]!, await recruit(page, 1, "F1"), await recruit(page, 1, "F2")];
    const spots: [number, number, number, number, Weapon][] = [
      [raiders[0]!, 24.5, 15.5, 0.2, "carbine"],
      [raiders[1]!, 35.5, 17.4, -0.6, "scattergun"],
      [raiders[2]!, 21.5, 6.6, 0.4, "sidearm"],
      [force[0]!, 38.5, 12.5, 2.9, "carbine"],
      [force[1]!, 29.5, 6.4, 2.2, "longshot"],
      [force[2]!, 41.6, 15.6, -2.6, "carbine"],
    ];
    for (const [id, x, y, aim, w] of spots) await place(page, id, x, y, aim, w);
    await run(page, `__scrim.setAim(32, 12)`);
    await run(page, `__scrim.debugStep(0.5)`);
    await warmUp(page);
    for (const time of ["noon", "golden", "night"]) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      await run(page, pin(31, 12, 15));
      await run(page, `__scrim.debugStep(0.3)`);
      await snap(`${time}-yard`);
    }
    await run(page, `__scrim.timeOfDay("golden")`);
    await run(page, `__scrim.camera(null)`);
    await run(page, `__scrim.setAim(34, 14)`);
    await run(page, `__scrim.debugStep(0.6)`);
    await snap("golden-follow");
    await stats(page, "read", 6);
  },
};
