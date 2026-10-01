/**
 * The feedback round's scenarios (lead; docs/tracks/feedback.md): the five
 * things the user asked for after playing main, each shown in frames.
 *
 * - `fb-carve`: bullets carve a tunnel through a smoke cloud (CS2): the hole
 *   forming along the bullet's line, the fog of war opening down it (an enemy
 *   behind the cloud shows while it is open), then refilling; the GPU's eye
 *   row is checked against the sim's line of sight all along.
 *
 * - `fb-he-smoke`: an HE thrown into a cloud blows a big hole in it (the smoke
 *   blown outward, the fog of war opening), which fills back in over 3 s.
 *
 * - `fb-push`: an HE goes off by Viper's body, his dropped carbine and the
 *   player's brass: the body slides and spins away, the carbine skitters,
 *   the brass flies; they settle (the blood pool stays).
 *
 * - `fb-throw`: one throw, aimed at the cursor: at 4, 9 and 15 m the drawn
 *   arc (its shadow on the floor) ends in its ring on the crosshair and the
 *   grenade stops (or goes off) there; one aimed past a wall banks off it,
 *   as drawn.
 * - `fb-arc`: the held grenade's arc at golden hour, noon and night, near,
 *   far and over a low wall, pin out and in: its dots' shadows cast along
 *   the sun (close under the arc at noon, only near the landing at golden
 *   hour, none at night).
 * - `fb-flash`: a flashbang pops in front of one bot and beside another, AI
 *   on: the one facing it is blinded (forearm over its eyes, head turned,
 *   backing off, a star on its tag), sprays wild at most, then fights again;
 *   the side-on one keeps fighting, badly. Their state is logged over time.
 * - `fb-vision`: fair bot vision, AI on: a bot 11 m away (on the player's
 *   screen) fights; one 21 m away (off it) never fires, though both have a
 *   clear line.
 *
 * - `fb-live` (feedback-live.ts): all five together in the real-time loop.
 *
 * Bots are puppets or stand still unless a scenario says otherwise, so the
 * stills are the same every run.
 */
import { fail, run, type Scenarios } from "./common";
import { arm, FIRE, grenadeInHand, hold, stepUntil, warmUp } from "./effects-kit";
import { bodyAndDrop, botState, countShots, gpuSightCheck, report, smokeAt, throwAt } from "./feedback-kit";
import { FEEDBACK_LIVE_SCENARIOS } from "./feedback-live";
import { countEvents, expectCounts, frameAt, js, put, recruit, stage } from "./signature-kit";

export const FEEDBACK_SCENARIOS: Scenarios = {
  ...FEEDBACK_LIVE_SCENARIOS,
  async "fb-carve"(page, snap) {
    const [me, viper] = await stage(page, { time: "noon", keepBots: 1, ai: false, god: true });
    // The player on courtyard sand, a cloud east of him, Viper behind it.
    await put(page, me!, 22.5, 13.5, 0);
    await put(page, viper!, 36.5, 13.6, Math.PI);
    // Viper must live through the burst (the rounds pass just north of him).
    await run(page, `__scrim.game.sim.soldier(${viper}).hp = 1e5`);
    await run(page, "__scrim.setAim(36.5, 13.1)");
    await smokeAt(page, 29.5, 13.5);
    await hold(page, 0.3);
    await warmUp(page);
    const wide: [number, number, number] = [29.5, 14.5, 15];
    const close: [number, number, number] = [30, 13.8, 8];
    await report(page, "before a shot");
    if ((await run(page, "__scrim.game.visibility.canSee(36.5, 13.6)")) as boolean) fail("Viper shows through the smoke before any shot");
    await frameAt(page, snap, "00-smoke-hides-viper", wide);
    await arm(page, "carbine");
    await stepUntil(page, "(fx().events.shot || 0) >= 1", 0.5, { buttons: FIRE });
    await hold(page, 0.05);
    await report(page, "one shot");
    if (!((await run(page, "__scrim.game.visibility.canSee(36.5, 13.6)")) as boolean)) fail("the tunnel does not show Viper");
    await gpuSightCheck(page, "one tunnel");
    await frameAt(page, snap, "01-one-tunnel", wide);
    await frameAt(page, snap, "02-one-tunnel-close", close);
    await run(page, "__scrim.setAim(36.5, 12.4)");
    await stepUntil(page, "(fx().events.shot || 0) >= 5", 1, { buttons: FIRE });
    await hold(page, 0.05);
    await report(page, "a burst");
    await gpuSightCheck(page, "a burst");
    await frameAt(page, snap, "03-burst", wide);
    await frameAt(page, snap, "04-burst-close", close);
    await hold(page, 0.7);
    await report(page, "refilling");
    await gpuSightCheck(page, "refilling");
    await frameAt(page, snap, "05-refilling", wide);
    await frameAt(page, snap, "06-refilling-close", close);
    await hold(page, 1.3);
    await report(page, "closed");
    if ((await run(page, "__scrim.game.visibility.canSee(36.5, 13.6)")) as boolean) fail("the tunnel never closed");
    await frameAt(page, snap, "07-closed", wide);
  },

  async "fb-push"(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true });
    await put(page, me!, 24.5, 13.5, 0);
    await put(page, viper!, 28.5, 13.5, Math.PI);
    // Viper falls to the first round and stays down for the scene.
    await run(page, `(() => { __scrim.game.sim.soldier(${viper}).hp = 1; __scrim.game.sim.dispatch({ type: "setRules", rules: { botRespawnDelay: 60 } }); })()`);
    await run(page, "__scrim.setAim(28.5, 13.5)");
    await hold(page, 0.3);
    await warmUp(page);
    await countEvents(page, ["death", "push", "explode"]);
    // Three rounds: Viper falls, his carbine drops, brass lies round the player.
    await stepUntil(page, "(fx().events.shot || 0) >= 3", 1, { buttons: FIRE });
    await hold(page, 1.2);
    const view: [number, number, number] = [27.2, 13.8, 9];
    await frameAt(page, snap, "00-before", view);
    const before = await bodyAndDrop(page, viper!);
    await grenadeInHand(page, "he");
    await run(page, "__scrim.setAim(27.4, 14.3)");
    await hold(page, 0.2, { buttons: FIRE });
    await stepUntil(page, "(fx().events.explode || 0) >= 1", 4);
    await frameAt(page, snap, "01-blast", view);
    await hold(page, 0.15);
    await frameAt(page, snap, "02-flying", view);
    await hold(page, 0.35);
    await frameAt(page, snap, "03-landing", view);
    await hold(page, 2);
    await frameAt(page, snap, "04-settled", view);
    const after = await bodyAndDrop(page, viper!);
    console.log(`[fb] push: body ${js(before.body)} -> ${js(after.body)}, carbine ${js(before.drop)} -> ${js(after.drop)}`);
    await expectCounts(page, { death: 1, explode: 1, push: 1 }, "push");
    if (!before.body || !after.body || after.body.x - before.body.x < 0.4) fail("the blast did not shove Viper's body east");
    if (!before.drop || !after.drop || Math.hypot(after.drop.x - before.drop.x, after.drop.y - before.drop.y) < 0.5) fail("the blast did not shove the carbine");
  },

  async "fb-throw"(page, snap) {
    const [me] = await stage(page, { time: "noon", keepBots: 0, ai: false, god: true });
    await put(page, me!, 14.5, 17.5, 0);
    await hold(page, 0.3);
    await warmUp(page);
    // Three lanes, so one blast's smoke does not hide the next throw.
    for (const [d, y] of [
      [4, 17.5],
      [9, 16.2],
      [15, 18.8],
    ] as const) {
      await throwAt(page, snap, `${String(d).padStart(2, "0")}m`, { x: 14.5 + d, y }, "he", [14.5 + d * 0.55, 17.5, Math.max(9, d + 5)]);
    }
    await put(page, me!, 33.5, 15.5, 0);
    await throwAt(page, snap, "banked-off-a-wall", { x: 41, y: 12.8 }, "he", [36.5, 14, 11], true);
  },

  async "fb-arc"(page, snap) {
    const [me] = await stage(page, { time: "golden", keepBots: 0, ai: false, god: true });
    for (const time of ["golden", "noon", "night"] as const) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      // Open ground, east: a near and a far throw, the pin out.
      await put(page, me!, 14.5, 17.5, 0);
      await grenadeInHand(page, "he");
      await run(page, "__scrim.setAim(23.5, 17.2)");
      await hold(page, 0.3, { buttons: FIRE });
      await warmUp(page);
      await frameAt(page, snap, `${time}-09m`, [19.5, 17.5, 10]);
      await run(page, "__scrim.setAim(29.5, 18.2)");
      await frameAt(page, snap, `${time}-15m`, [22, 17.5, 14]);
      // Over the low wall (18–21, 18–19), north: the shadow climbs onto its top and drops off it.
      await put(page, me!, 19.4, 20.5, -Math.PI / 2);
      await grenadeInHand(page, "flash");
      await run(page, "__scrim.setAim(19.6, 13.5)");
      await hold(page, 0.3, { buttons: FIRE });
      await frameAt(page, snap, `${time}-over-a-low-wall`, [19.5, 16.5, 10]);
      // The pin back in (nothing thrown): the arc is faint, its shadows fainter.
      await grenadeInHand(page, "smoke");
      await hold(page, 0.05);
      await frameAt(page, snap, `${time}-pin-in`, [19.5, 16.5, 10]);
    }
  },

  async "fb-flash"(page, snap) {
    const [me, a, second] = await stage(page, { time: "noon", keepBots: 2, ai: true, god: true });
    const b = second ?? (await recruit(page, 1, "Kestrel"));
    await put(page, me!, 21.5, 13.5, 0);
    // Viper faces the flash's spot head on; the second bot has it square off his right shoulder.
    await put(page, a!, 32.5, 13.5, Math.PI);
    await put(page, b, 29.5, 17.5, Math.PI);
    await run(page, `(() => { const g = __scrim.game; g.puppets.set(${a}, { aimAngle: Math.PI }); g.puppets.set(${b}, { aimAngle: Math.PI }); })()`);
    await hold(page, 0.3);
    await warmUp(page);
    const view: [number, number, number] = [27.5, 15, 11];
    await grenadeInHand(page, "flash");
    await run(page, "__scrim.setAim(29.5, 13.5)");
    await hold(page, 0.2, { buttons: FIRE });
    // Thrown: the player turns his back on it (as in CS) — at 8 m in the open its reflected glare leaves him only a
    // faint whiteout (sim/projectiles/flash.ts) —, while the bots facing it are blinded.
    await hold(page, 0.05);
    await run(page, "__scrim.setAim(12, 13.5)");
    await stepUntil(page, "(fx().events.flash || 0) >= 1", 3);
    // The pop: the bots think for themselves from here; the player turns back to watch.
    await run(page, `(() => { const g = __scrim.game; g.puppets.delete(${a}); g.puppets.delete(${b}); })()`);
    await run(page, "__scrim.setAim(31, 15)");
    const mine = (await run(page, `__scrim.game.sim.soldier(${me}).status.find((i) => i.id === "blinded")?.amount ?? 0`)) as number;
    console.log(`[fb] the player's own blindness: ${mine.toFixed(2)}`);
    await botState(page, [a!, b], "pop");
    await hold(page, 0.12);
    await frameAt(page, snap, "00-pop", view);
    for (const [t, label] of [
      [0.35, "01-covering"],
      [0.6, "02-panic"],
      [1.0, "03-backing-off"],
      [1.2, "04-recovering"],
      [1.5, "05-fighting-again"],
    ] as const) {
      await hold(page, t);
      await botState(page, [a!, b], label);
      await frameAt(page, snap, label, view);
    }
  },

  async "fb-vision"(page, snap) {
    const [me, near, far] = await stage(page, { time: "noon", keepBots: 1, ai: true, god: true });
    const second = far ?? (await recruit(page, 1, "Kestrel"));
    await put(page, me!, 14.5, 17.5, 0);
    await put(page, near!, 25.5, 17.5, Math.PI);
    await put(page, second, 35.5, 16.8, Math.PI);
    await run(page, "__scrim.setAim(25.5, 17.5)");
    await hold(page, 0.1);
    await warmUp(page);
    await countShots(page);
    await hold(page, 1.4);
    const shots = (await run(page, "JSON.stringify(window.__shots)")) as string;
    console.log(`[fb] vision: shots by bot in 1.4 s: ${shots}`);
    const by = JSON.parse(shots) as Record<string, number>;
    if (!(by[near!] ?? 0)) fail("the bot on the player's screen never fired");
    if (by[second] ?? 0) fail("the bot off the player's screen fired");
    await frameAt(page, snap, "00-player-view", null);
    await frameAt(page, snap, "01-both-bots-wide", [25, 17.5, 22]);
  },

  async "fb-he-smoke"(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true });
    await put(page, me!, 21.5, 13.5, 0);
    await put(page, viper!, 34.5, 14.5, Math.PI);
    await run(page, `__scrim.game.sim.soldier(${viper}).hp = 1e5`);
    await smokeAt(page, 29.5, 13.5);
    await run(page, "__scrim.setAim(29.8, 13.2)");
    await grenadeInHand(page, "he");
    await hold(page, 0.3);
    await warmUp(page);
    const view: [number, number, number] = [28.5, 14, 13];
    await frameAt(page, snap, "00-cloud", view);
    // Pull the pin, then let go: the grenade flies to the cursor, in the cloud, and goes off there.
    await hold(page, 0.2, { buttons: FIRE });
    await stepUntil(page, "(fx().events.explode || 0) >= 1", 4);
    await report(page, "blast");
    const clear = (await run(page, "__scrim.game.visibility.canSee(29.5, 13.5)")) as boolean;
    if (!clear) fail("the blast did not clear the cloud's heart");
    await frameAt(page, snap, "01-blast", view);
    await hold(page, 0.25);
    await gpuSightCheck(page, "blown open");
    await frameAt(page, snap, "02-blown-open", view);
    await hold(page, 1.0);
    await report(page, "refilling");
    await frameAt(page, snap, "03-refilling", view);
    await hold(page, 1.0);
    await frameAt(page, snap, "04-closing", view);
    await hold(page, 1.0);
    await report(page, "closed");
    if ((await run(page, "__scrim.game.visibility.canSee(33, 13.5)")) as boolean) fail("the blast's hole never closed");
    await frameAt(page, snap, "05-closed", view);
  },
};
