/**
 * effects track scenarios (own file), on Dust Yard with the bots still
 * (helpers in effects-kit.ts). Frames are taken right after the event they
 * show (stepUntil), so a 60 ms flash is in them; each scenario fails the run
 * if an effect it expects never happened.
 *
 * - `fx-burst`: the golden-hour carbine burst across the courtyard (PLAN §8
 *   moment 1), with close-ups of the far wall and of the brass.
 * - `fx-guns`: the Scattergun's pellet fan and the Longshot's bright round,
 *   its bolt casing, and the scope mask.
 * - `fx-impacts`: a crate, the range's metal backstop, the floor, a dummy and
 *   a body; the reload's dropped magazine.
 * - `fx-he`: an HE bank shot rolling into the grenade yard's corner (§8
 *   moment 2): the arc while held, the throw, and frames across the blast.
 * - `fx-flash`: a flashbang popped in front of the player: whiteout,
 *   afterimage, recovery.
 * - `fx-smoke`: a smoke cloud swelling, holding, drifting and thinning, sized
 *   by smokeExtent().
 * - `fx-death`: a kill and the blood pool spreading under the body.
 * - `fx-steps`: running over sand: dust and footprints that fade.
 * - `fx-soak`: a 3 v 3 bot firefight with two HEs, checking every budget.
 * - `fx-night`: a night shot lighting the arcade (§8 moment 4), and one in
 *   the open yard whose flash light throws a crate stack's shadow.
 * - `fx-tracer`: the tracer frame by frame, day and night, at 1× and 0.25×
 *   (effects-tracer.ts).
 * - `blood-walls`: blood on the wall behind a body — a sandstone wall, a crate
 *   stack and a low wall, three guns, day and night (effects-blood.ts).
 * - `blood-pools`: a pool spreading smoothly and baked unseen, and a corpse an
 *   HE throws: the smear, the drops, the new pool (effects-pools.ts).
 */
import { fail, log, run, type Scenarios } from "./common";
import { bloodWalls } from "./effects-blood";
import { bloodPools } from "./effects-pools";
import { soak } from "./effects-soak";
import { tracer } from "./effects-tracer";
import { ALT, FIRE, RELOAD, arm, eventCount, expectEvents, findThrow, fireShots, grenadeInHand, hitMe, hold, js, pin, postState, stats, stepUntil, still, unpin, warmUp } from "./effects-kit";

export const EFFECTS_SCENARIOS: Scenarios = {
  /** A bot firefight (?ai=1&bots=3v3) with two HEs in it: budgets, NaN, the blasts' fire, CPU time (effects-soak.ts). */
  "fx-soak": soak,
  /** The tracer at its speed, frame by frame, day and night, at 1× and 0.25× (effects-tracer.ts). */
  "fx-tracer": tracer,
  /** Blood on the wall behind a body: three walls, three guns, day and night (effects-blood.ts). */
  "blood-walls": bloodWalls,
  /** The pool under the dead: smooth growth, an unseen bake, a corpse thrown by an HE (effects-pools.ts). */
  "blood-pools": bloodPools,

  /** PLAN §8 moment 1: a carbine emptied across the golden-hour courtyard. */
  async "fx-burst"(page, snap) {
    await still(page);
    await run(page, "__scrim.teleport(27.5, 18.5)");
    await run(page, "__scrim.setAim(39.4, 13.5)");
    await run(page, "__scrim.debugStep(0.4)");
    await warmUp(page);
    await snap("before");
    await fireShots(page, 5);
    await snap("mid-burst");
    await hold(page, 2 / 64, { buttons: FIRE });
    await fireShots(page, 3);
    // One tick on: at 300 m/s a round is in the air for a few frames only.
    await hold(page, 1 / 64, { buttons: FIRE });
    await snap("tracers");
    await fireShots(page, 6);
    await run(page, "__scrim.debugStep(0.7)");
    await snap("after-burst");
    const s = await stats(page);
    console.log(`[fx] after the burst: ${js(s)}`);
    expectEvents(s, { shot: 14, bullet: 14, impact: 10 }, "burst");
    if (s.wallMarks < 5) fail(`only ${s.wallMarks} bullet holes on the wall`);
    // Close-ups: the far wall's faces (seen from the west, as the shooter sees them), the brass on the paving.
    await pin(page, 35.6, 15.8, 5);
    await run(page, "__scrim.debugStep(0.02)");
    await snap("wall-close");
    await pin(page, 28.3, 20, 3.5);
    await run(page, "__scrim.debugStep(0.02)");
    await snap("casings-close");
    // A second burst seen closer, the flash and tracers large.
    await pin(page, 31, 16.5, 8);
    await fireShots(page, 4);
    await snap("close-flash");
    await hold(page, 1 / 64, { buttons: FIRE });
    await snap("close-tracers");
    await unpin(page);
  },

  /** The Scattergun's fan of pellets and the Longshot's round, bolt and scope. */
  async "fx-guns"(page, snap) {
    await still(page);
    await run(page, "__scrim.teleport(24.5, 13.5)");
    await run(page, "__scrim.setAim(34, 11.5)");
    await arm(page, "scattergun");
    await run(page, "__scrim.debugStep(0.3)");
    await warmUp(page);
    await pin(page, 28, 13, 9);
    await fireShots(page, 1);
    await snap("scattergun-flash");
    await hold(page, 1 / 64);
    await snap("scattergun-pellets");
    await hold(page, 0.6);
    await snap("scattergun-shell");
    await arm(page, "longshot");
    await run(page, "__scrim.setAim(36, 12.5)");
    await hold(page, 0.3);
    await pin(page, 31, 13, 11);
    await fireShots(page, 1);
    await snap("longshot-flash");
    await hold(page, 1 / 64);
    await snap("longshot-round");
    await hold(page, 0.8);
    await unpin(page);
    await hold(page, 0.1, { buttons: ALT });
    await hold(page, 0.5);
    await snap("scoped");
    const p = await postState(page);
    console.log(`[fx] scoped post: ${js(p)}`);
    if (!(p.scope! > 0.9)) fail("the scope mask did not show");
    expectEvents(await stats(page), { shot: 2, bullet: 13 }, "guns");
  },

  /** Impacts by surface, a body hit and a dummy, and a reload's dropped magazine. */
  async "fx-impacts"(page, snap) {
    await still(page);
    // The range: the 5 m dummy, down its lane from the plank platform.
    await run(page, "__scrim.teleport(4.5, 37.5)");
    await run(page, "__scrim.setAim(9.5, 37.5)");
    await arm(page, "carbine");
    await run(page, "__scrim.debugStep(0.3)");
    await warmUp(page);
    await pin(page, 7.5, 37.5, 6);
    await fireShots(page, 2);
    await hold(page, 3 / 64);
    await snap("dummy-straw");
    // The sandbag berm, from the end of the lane (past the dummies): what a bullet strikes shows when its
    // tracer gets there.
    await run(page, "__scrim.teleport(37.5, 41.5)");
    await run(page, "__scrim.setAim(44.5, 41.5)");
    await hold(page, 0.2);
    await pin(page, 41.5, 41.5, 6);
    await fireShots(page, 3);
    await hold(page, 6 / 64);
    await snap("sandbag-spurts");
    // A crate stack in the courtyard: splinters.
    await unpin(page);
    await run(page, "__scrim.teleport(12.5, 16.5)");
    await run(page, "__scrim.setAim(15.9, 13.9)");
    await hold(page, 0.3);
    await pin(page, 14.2, 15, 5);
    await fireShots(page, 3);
    await hold(page, 5 / 64);
    await snap("crate-splinters");
    // A body: the Viper bot, placed in the open.
    await run(page, `(() => { const b = __scrim.game.sim.state.soldiers.find((s) => s.isBot); b.x = 16.5; b.y = 16.5; b.vx = 0; b.vy = 0; __scrim.game.interp.reset(); })()`);
    await run(page, "__scrim.setAim(16.5, 16.5)");
    await hold(page, 0.2);
    await pin(page, 15.5, 16.5, 5);
    await fireShots(page, 2);
    await hold(page, 5 / 64);
    await snap("body-hit");
    await hold(page, 0.8);
    await snap("blood-landed");
    // Reload: the magazine falls and stays.
    await unpin(page);
    await hold(page, 0.05, { buttons: RELOAD });
    await pin(page, 12.6, 16.6, 3);
    await hold(page, 0.8);
    await snap("mag-dropped");
    await unpin(page);
    const s = await stats(page);
    console.log(`[fx] impacts: ${js(s)}`);
    expectEvents(s, { impact: 4, hit: 2, magOut: 1 }, "impacts");
    // A blow from the east (it travels west): the damage arc stands on the right edge of the screen.
    await hitMe(page, Math.PI, 30);
    await hold(page, 2 / 64);
    await snap("damage-from-east");
    const p = await postState(page);
    console.log(`[fx] damage post: ${js(p)}`);
    if (!(p.damage! > 0.3) || Math.abs(Math.atan2(Math.sin(p.damageDir!), Math.cos(p.damageDir!))) > 0.1) fail("the damage arc does not point east");
    // Low HP: the world drains of colour.
    await run(page, "__scrim.game.sim.soldier(__scrim.game.localId).hp = 16");
    await hold(page, 1);
    await snap("low-hp");
    if (!((await postState(page)).lowHp! > 0.4)) fail("no low-HP drain at 16 HP");
    await run(page, "__scrim.game.sim.soldier(__scrim.game.localId).hp = 100");
  },

  /** PLAN §8 moment 2: an HE banked into the corner of the grenade yard's L wall, then the blast; one more in the open. */
  async "fx-he"(page, snap) {
    await still(page);
    await run(page, "__scrim.teleport(48.5, 36.5)");
    await grenadeInHand(page, "he");
    await run(page, "__scrim.debugStep(0.3)");
    await warmUp(page);
    const aim = await findThrow(page, [53.3, 37.3, 55, 39], [50, 34.5, 62, 42], 2);
    console.log(`[fx] bank shot aim: ${js(aim)}`);
    if (!aim) fail("no throw ends in the corner");
    await run(page, `__scrim.setAim(${aim?.x ?? 56}, ${aim?.y ?? 38})`);
    await pin(page, 53, 38.5, 9);
    await hold(page, 0.3, { buttons: FIRE });
    await snap("arc");
    const dots = (await stats(page)).arcDots;
    if (dots < 5) fail(`the predicted arc drew ${dots} dots`);
    const before = await eventCount(page, "bounce");
    await stepUntil(page, "__scrim.game.sim.state.entities.some((e) => e.kind === 'projectile')", 0.5);
    // The next grenade's arc would sit over the blast: carry the rifle while it goes off.
    await arm(page, "carbine");
    await hold(page, 0.3);
    await snap("in-flight");
    await stepUntil(page, "(fx().events.explode || 0) > 0", 3);
    console.log(`[fx] bounces before the blast: ${(await eventCount(page, "bounce")) - before}`);
    await snap("boom");
    await hold(page, 3 / 64);
    await snap("fireball");
    await hold(page, 0.12);
    await snap("shockwave");
    await hold(page, 0.35);
    await snap("smoke-and-dust");
    await hold(page, 2.5);
    await snap("aftermath");
    // In the open: the dust ring racing out over the sand.
    await run(page, "__scrim.teleport(50.5, 41.5)");
    await grenadeInHand(page, "he");
    await run(page, "__scrim.setAim(56.5, 41.5)");
    await pin(page, 54.5, 41.5, 9);
    await hold(page, 0.3, { buttons: FIRE });
    await stepUntil(page, "__scrim.game.sim.state.entities.some((e) => e.kind === 'projectile')", 0.5);
    await arm(page, "carbine");
    await stepUntil(page, "(fx().events.explode || 0) > 1", 3);
    await hold(page, 4 / 64);
    await snap("open-fireball");
    await hold(page, 0.25);
    await snap("open-ring");
    await hold(page, 0.9);
    await snap("open-smoke");
    const s = await stats(page);
    console.log(`[fx] he: ${js(s)}`);
    expectEvents(s, { explode: 2, bounce: 2 }, "he");
    await unpin(page);
  },

  /** A flashbang thrown a few metres ahead while facing it: whiteout, the afterimage, recovery. */
  async "fx-flash"(page, snap) {
    await still(page);
    await run(page, "__scrim.teleport(24.5, 13.5)");
    await run(page, "__scrim.setAim(29.5, 13.5)");
    await grenadeInHand(page, "flash");
    await run(page, "__scrim.debugStep(0.3)");
    await warmUp(page);
    await hold(page, 0.3, { buttons: FIRE });
    await snap("throw-arc");
    await stepUntil(page, "(fx().events.flash || 0) > 0", 3);
    await snap("pop");
    const p0 = await postState(page);
    await hold(page, 1.2);
    await snap("whiteout");
    await hold(page, 1.6);
    await snap("afterimage");
    const p1 = await postState(page);
    await hold(page, 2.5);
    await snap("recovered");
    console.log(`[fx] flash post at the pop ${js(p0)}, later ${js(p1)}`);
    if (!(p0.whiteout! > 0.5)) fail("no whiteout at the pop");
    if (!(p1.afterimage! > 0)) fail("no afterimage while the whiteout fades");
  },

  /** A smoke grenade: the cloud swells for 2 s, holds, drifts, thins and ends; its size follows smokeExtent. */
  async "fx-smoke"(page, snap) {
    await still(page);
    await run(page, "__scrim.teleport(22.5, 17.5)");
    await run(page, "__scrim.setAim(26.5, 13.5)");
    await grenadeInHand(page, "smoke");
    await run(page, "__scrim.debugStep(0.3)");
    await warmUp(page);
    await pin(page, 25, 15, 13);
    await hold(page, 0.3, { buttons: FIRE });
    await stepUntil(page, "(fx().events.smoke || 0) > 0", 3);
    await hold(page, 0.5);
    await snap("swelling-0.5s");
    await hold(page, 1.0);
    await snap("swelling-1.5s");
    await hold(page, 2.5);
    await snap("full-4s");
    const size = (await run(page, `JSON.stringify(__scrim.game.sim.world.sightBlockers().map((c) => ({ age: c.age, radius: c.radius })))`)) as string;
    console.log(`[fx] clouds: ${size}; puffs drawn ${(await stats(page)).smokePuffs}`);
    await hold(page, 9);
    await snap("holding-13s");
    await hold(page, 2.2);
    await snap("thinning-15s");
    await hold(page, 1.5);
    await snap("gone");
    expectEvents(await stats(page), { smoke: 1 }, "smoke");
    await unpin(page);
  },

  /** A kill: the blood pool spreads under the body. */
  async "fx-death"(page, snap) {
    await still(page);
    await run(page, `(() => { const b = __scrim.game.sim.state.soldiers.find((s) => s.isBot); b.x = 30.5; b.y = 13.5; b.vx = 0; b.vy = 0; __scrim.game.interp.reset(); })()`);
    await run(page, "__scrim.teleport(24.5, 13.5)");
    await run(page, "__scrim.setAim(30.5, 13.5)");
    await arm(page, "carbine");
    await run(page, "__scrim.debugStep(0.3)");
    await warmUp(page);
    await pin(page, 29.5, 13.5, 5);
    await stepUntil(page, "(fx().events.death || 0) > 0", 3, { buttons: FIRE });
    await snap("kill");
    await hold(page, 1);
    await snap("pool-1s");
    await hold(page, 2.5);
    await snap("pool-3.5s");
    await hold(page, 2);
    await snap("pool-5.5s");
    expectEvents(await stats(page), { death: 1 }, "death");
    await unpin(page);
  },

  /** Running over sand: dust puffs and footprints, fading away. */
  async "fx-steps"(page, snap) {
    await still(page);
    await run(page, "__scrim.teleport(18.5, 13.5)");
    await run(page, "__scrim.setAim(30, 13.5)");
    await run(page, "__scrim.debugStep(0.3)");
    await warmUp(page);
    await hold(page, 1.2, { moveX: 1, moveY: 0 });
    await hold(page, 0.8, { moveX: 0.6, moveY: 0.8 });
    await pin(page, 22, 14.5, 6);
    await hold(page, 0.05);
    await snap("running");
    await hold(page, 1.2);
    await snap("footprints");
    await hold(page, 12);
    await snap("fading-13s");
    await hold(page, 8);
    await snap("gone-21s");
    const s = await stats(page);
    console.log(`[fx] steps: ${js(s.events)} prints ${s.decals.prints}`);
    expectEvents(s, { step: 6 }, "steps");
    await unpin(page);
  },

  /** PLAN §8 moment 4: at night one shot lights the arcade for a frame. */
  async "fx-night"(page, snap) {
    await still(page, "night");
    await run(page, "__scrim.teleport(25.5, 6.5)");
    await run(page, "__scrim.setAim(33.5, 7.5)");
    await arm(page, "carbine");
    await run(page, "__scrim.debugStep(1.2)");
    await warmUp(page);
    await snap("dark");
    await fireShots(page, 1);
    await snap("shot-lights-the-room");
    await hold(page, 4 / 64, { buttons: FIRE });
    await fireShots(page, 1);
    await snap("second-shot");
    await hold(page, 0.4);
    await snap("after");
    await log(page, "night");
    // In the open yard by a crate stack: the flash light throws the stack's shadow across the dark sand.
    await run(page, "__scrim.teleport(13.0, 14.5)");
    await run(page, "__scrim.setAim(17, 12.5)");
    await hold(page, 0.4);
    await pin(page, 15, 13.5, 7);
    await hold(page, 0.05);
    await snap("yard-dark");
    await fireShots(page, 1);
    await snap("yard-flash-shadow");
    await hold(page, 1 / 64);
    await snap("yard-tracer");
    await unpin(page);
  },
};
