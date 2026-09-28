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
 * Bots are puppets or stand still unless a scenario says otherwise, so the
 * stills are the same every run.
 */
import { fail, run, type Scenarios } from "./common";
import { arm, FIRE, grenadeInHand, hold, stepUntil, warmUp } from "./effects-kit";
import { bodyAndDrop, gpuSightCheck, report, smokeAt } from "./feedback-kit";
import { countEvents, expectCounts, frameAt, js, put, stage } from "./signature-kit";

export const FEEDBACK_SCENARIOS: Scenarios = {
  async "fb-carve"(page, snap) {
    const [me, viper] = await stage(page, { time: "noon", keepBots: 1, ai: false, god: true });
    // The player on courtyard sand, a cloud east of him, Viper behind it.
    await put(page, me!, 22.5, 13.5, 0);
    await put(page, viper!, 36.5, 13.6, Math.PI);
    // Viper must live through the burst (the rounds pass just north of him).
    await run(page, `__echo.game.sim.soldier(${viper}).hp = 1e5`);
    await run(page, "__echo.setAim(36.5, 13.1)");
    await smokeAt(page, 29.5, 13.5);
    await hold(page, 0.3);
    await warmUp(page);
    const wide: [number, number, number] = [29.5, 14.5, 15];
    const close: [number, number, number] = [30, 13.8, 8];
    await report(page, "before a shot");
    if ((await run(page, "__echo.game.visibility.canSee(36.5, 13.6)")) as boolean) fail("Viper shows through the smoke before any shot");
    await frameAt(page, snap, "00-smoke-hides-viper", wide);
    await arm(page, "carbine");
    await stepUntil(page, "(fx().events.shot || 0) >= 1", 0.5, { buttons: FIRE });
    await hold(page, 0.05);
    await report(page, "one shot");
    if (!((await run(page, "__echo.game.visibility.canSee(36.5, 13.6)")) as boolean)) fail("the tunnel does not show Viper");
    await gpuSightCheck(page, "one tunnel");
    await frameAt(page, snap, "01-one-tunnel", wide);
    await frameAt(page, snap, "02-one-tunnel-close", close);
    await run(page, "__echo.setAim(36.5, 12.4)");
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
    if ((await run(page, "__echo.game.visibility.canSee(36.5, 13.6)")) as boolean) fail("the tunnel never closed");
    await frameAt(page, snap, "07-closed", wide);
  },

  async "fb-push"(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true });
    await put(page, me!, 24.5, 13.5, 0);
    await put(page, viper!, 28.5, 13.5, Math.PI);
    // Viper falls to the first round and stays down for the scene.
    await run(page, `(() => { __echo.game.sim.soldier(${viper}).hp = 1; __echo.game.sim.state.rules.botRespawnDelay = 60; })()`);
    await run(page, "__echo.setAim(28.5, 13.5)");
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
    await run(page, "__echo.setAim(27.4, 14.3)");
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

  async "fb-he-smoke"(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true });
    await put(page, me!, 21.5, 13.5, 0);
    await put(page, viper!, 34.5, 14.5, Math.PI);
    await run(page, `__echo.game.sim.soldier(${viper}).hp = 1e5`);
    await smokeAt(page, 29.5, 13.5);
    await run(page, "__echo.setAim(29.8, 13.2)");
    await grenadeInHand(page, "he");
    await hold(page, 0.3);
    await warmUp(page);
    const view: [number, number, number] = [28.5, 14, 13];
    await frameAt(page, snap, "00-cloud", view);
    // Pull the pin, then let go: the grenade flies to the cursor, in the cloud, and goes off there.
    await hold(page, 0.2, { buttons: FIRE });
    await stepUntil(page, "(fx().events.explode || 0) >= 1", 4);
    await report(page, "blast");
    const clear = (await run(page, "__echo.game.visibility.canSee(29.5, 13.5)")) as boolean;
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
    if ((await run(page, "__echo.game.visibility.canSee(33, 13.5)")) as boolean) fail("the blast's hole never closed");
    await frameAt(page, snap, "05-closed", view);
  },
};
