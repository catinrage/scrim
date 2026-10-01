/**
 * The feedback round's live check (lead; docs/tracks/feedback.md): the five
 * requests together in the real-time loop, driven by the real mouse and
 * keyboard. It reopens the page on the live loop with three bot teammates and
 * three enemies, AI on (the player in god mode), on Dust Yard; started as
 *
 *   SHOT_LIVE=1 SHOT_QUERY="ai=1&bots=3v3" bun tools/shot.ts fb-live <outDir>
 *
 * it is there already and skips the reload:
 *
 *  1. fair bot vision: every enemy shot at the player, all along, comes from
 *     where the player's screen shows it when looking its way;
 *  2. one throw at the cursor: HEs thrown with the mouse on open sand end
 *     under the cursor, the drawn ring on the crosshair;
 *  3. a flashbang popped in front of an enemy facing the player blinds it: it
 *     panics (mode "blind") and backs off, then fights again;
 *  4. an enemy shot dead, then an HE at its feet: its body and gun are shoved;
 *  5. a smoke thrown, a burst through it: the tunnel shows the enemy behind
 *     it and the fog of war opens down it (checked against the sim); an HE
 *     blows a hole in the cloud.
 */
import type { Page } from "playwright-core";
import { fail, reopenLive, run, type Scenarios } from "./common";
import { bodyAndDrop, gpuSightCheck } from "./feedback-kit";
import { js } from "./effects-kit";
import { LIVE_MONITOR, liveReport, mouseAt, throwWithMouse, until, type Point } from "./feedback-live-kit";

const G = "__scrim.game";
const ME = `${G}.sim.soldier(${G}.localId)`;

/**
 * An enemy bot (the first alive, waiting for one to respawn), put at (x, y)
 * facing `aim` with `hp`, and held there (a puppet: it stands and aims, the
 * AI's staging only; release() lets it think again); its id.
 */
async function stageEnemy(page: Page, x: number, y: number, aim: number, hp = 100): Promise<number> {
  await until(page, `${G}.sim.state.soldiers.some((s) => s.alive && s.team !== ${ME}.team)`, 8000);
  return (await run(
    page,
    `(() => { const g = ${G}; const me = ${ME}; const s = g.sim.state.soldiers.find((f) => f.alive && f.team !== me.team);
      if (!s) return -1; g.teleport(${x}, ${y}, s.id); s.aim = ${aim}; s.hp = ${hp}; g.puppets.set(s.id, { aimAngle: ${aim} }); return s.id; })()`,
  )) as number;
}

/** Let a staged bot think again, with ordinary health. */
const release = (page: Page, id: number): Promise<unknown> =>
  run(page, `(() => { const g = ${G}; g.puppets.delete(${id}); const s = g.sim.soldier(${id}); if (s && s.alive) s.hp = Math.min(s.hp, 100); })()`);

/** Draw a weapon by key (1 carbine … 4 grenade) and wait until it is ready. */
async function draw(page: Page, key: string, slot: number): Promise<void> {
  if (((await run(page, `__scrim.held()?.category ?? -1`)) as number) !== slot) await page.keyboard.press(key);
  await until(page, `__scrim.held()?.category === ${slot} && ${ME}.drawTimer <= 0`, 3000);
}

export const FEEDBACK_LIVE_SCENARIOS: Scenarios = {
  async "fb-live"(page, snap) {
    await reopenLive(page, "ai=1&bots=3v3");
    await run(page, `(() => { Object.assign(${G}.settings, { godMode: true }); ${G}.applySettings(); })()`);
    await run(page, LIVE_MONITOR);
    const roster = (await run(page, `JSON.stringify(${G}.sim.state.soldiers.map((s) => s.name + ":" + s.team))`)) as string;
    console.log(`[live] roster ${roster}`);

    // 1. The fight runs; the player stands in the courtyard looking round. Shots are judged all along.
    await run(page, `${G}.teleport(24.5, 16.5)`);
    for (const [dx, dy] of [
      [10, 0],
      [0, -6],
      [-10, 0],
      [0, 6],
      [8, 4],
    ] as const) {
      await mouseAt(page, 24.5 + dx, 16.5 + dy, 1.2);
      await page.waitForTimeout(2500);
    }
    await liveReport(page, "after 13 s of the fight");
    await snap("fight");

    // 2. HEs thrown with the mouse on open sand, near and far: they end under the cursor.
    await run(page, `${G}.teleport(14.5, 17.5)`);
    for (const [label, target] of [
      ["he-9m", { x: 23.5, y: 16.2 }],
      ["he-15m", { x: 29.5, y: 18.8 }],
    ] as const) {
      await draw(page, "Digit4", 3);
      await throwWithMouse(page, snap, label, "he", target, { rest: 0.5, open: true });
    }

    // 3. A flashbang in front of an enemy that faces the player: it is blinded and panics. It is held facing the
    //    player (a puppet) until the pop, then thinks for itself.
    await run(page, `${G}.teleport(14.5, 17.5)`);
    // Teammates would shoot it down before the pop: it takes no harm until then.
    const viper = await stageEnemy(page, 25.5, 17.5, Math.PI, 1e5);
    await run(page, `(() => { const g = ${G};
      const off = g.sim.events.on("flash", (e) => { const s = g.sim.soldier(${viper}); g.puppets.delete(${viper}); s.hp = 100; off();
        window.__fbl.atPop = { alive: s.alive, x: +s.x.toFixed(2), y: +s.y.toFixed(2), aim: +s.aim.toFixed(2), flash: [+e.x.toFixed(2), +e.y.toFixed(2), +e.z.toFixed(2)] }; }); })()`);
    await draw(page, "Digit4", 3);
    await throwWithMouse(page, snap, "flash", "flash", { x: 21.5, y: 17.3 }, { rest: 0, turnAway: { x: 4, y: 17.5 } });
    const blind = JSON.parse((await run(page, `JSON.stringify(window.__fbl.blinds.filter((b) => b.id === ${viper}))`)) as string) as { amount: number }[];
    const panicked = await until(page, `${G}.sim.soldier(${viper}).bot.mode === "blind"`, 1500);
    await mouseAt(page, 25.5, 17.5, 1.2, false);
    await page.waitForTimeout(300);
    await snap("flash-panic");
    console.log(`[live] flash: the enemy at the pop ${await run(page, "JSON.stringify(window.__fbl.atPop)")}; its blindness ${js(blind.map((b) => +b.amount.toFixed(2)))}, panicked ${panicked}; all ${await run(page, "JSON.stringify(window.__fbl.blinds)")}`);
    if (!blind.some((b) => b.amount >= 0.5)) fail("the flash in front of the enemy did not blind it");
    if (!panicked) fail("the flashed enemy did not panic");
    const recovered = await until(page, `(() => { const s = ${G}.sim.soldier(${viper}); return !s.alive || s.bot.mode !== "blind"; })()`, 6000);
    console.log(`[live] flash: the enemy ${recovered ? "fights again" : "is STILL blind after 6 s"} (${await run(page, `${G}.sim.soldier(${viper}).bot.mode`)})`);
    if (!recovered) fail("the flashed enemy never recovered");

    // 4. An enemy shot dead in front of the player, then an HE at its feet: body and gun shoved.
    await run(page, `${G}.sim.dispatch({ type: "setRules", rules: { botRespawnDelay: 60 } })`);
    await run(page, `${G}.teleport(14.5, 16)`);
    const body = await stageEnemy(page, 21.5, 15.9, Math.PI, 1);
    await draw(page, "Digit1", 0);
    await mouseAt(page, 21.5, 15.9, 1.2);
    await page.mouse.down();
    await until(page, `!${G}.sim.soldier(${body}).alive`, 3000);
    await page.mouse.up();
    await release(page, body);
    await page.waitForTimeout(1500);
    const before = await bodyAndDrop(page, body);
    await snap("push-before");
    await draw(page, "Digit4", 3);
    const pushes = (await run(page, "window.__fbl.events.push || 0")) as number;
    const feet = before.body ? { x: before.body.x - 0.9, y: before.body.y + 0.2 } : { x: 20.6, y: 16.1 };
    await throwWithMouse(page, snap, "push", "he", feet, { rest: 1.5, open: true });
    const after = await bodyAndDrop(page, body);
    const pushed = ((await run(page, "window.__fbl.events.push || 0")) as number) - pushes;
    const moved = (a: Point | null, b: Point | null): number => (a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0);
    console.log(`[live] push: body ${js(before.body)} -> ${js(after.body)} (${moved(before.body, after.body).toFixed(2)} m), gun ${js(before.drop)} -> ${js(after.drop)} (${moved(before.drop, after.drop).toFixed(2)} m), ${pushed} push events`);
    if (moved(before.body, after.body) < 0.3) fail("the HE did not shove the body");
    if (pushed < 1 || moved(before.drop, after.drop) < 0.3) fail("the HE did not shove the gun");
    // Back to the usual delay; whoever died meanwhile comes back soon.
    await run(page, `(() => { const g = ${G}; g.sim.dispatch({ type: "setRules", rules: { botRespawnDelay: 4 } });
      for (const s of g.sim.state.soldiers) if (s.isBot && !s.alive) s.respawnTimer = Math.min(s.respawnTimer, 1); })()`);

    // 5. A smoke, a burst through it: the tunnel shows the enemy behind it, the fog of war opens down it.
    await run(page, `${G}.teleport(14.5, 17.5)`);
    await draw(page, "Digit4", 3);
    await throwWithMouse(page, snap, "smoke", "smoke", { x: 23.5, y: 17.5 }, { rest: 3 });
    const behind = await stageEnemy(page, 29.5, 17.6, Math.PI, 1e5);
    await page.waitForTimeout(200);
    const hidden = !((await run(page, `${G}.visibility.canSeeSoldier(${G}.sim.soldier(${behind}).x, ${G}.sim.soldier(${behind}).y)`)) as boolean);
    await snap("smoke-hides");
    await draw(page, "Digit1", 0);
    await run(page, `${G}.teleport(29.5, 17.6, ${behind})`);
    await mouseAt(page, 29.5, 17.1, 1.2);
    const carves = (await run(page, "window.__fbl.events.smokeCarve || 0")) as number;
    await page.mouse.down();
    await page.waitForTimeout(260);
    await page.mouse.up();
    await page.waitForTimeout(60);
    const tunnels = ((await run(page, "window.__fbl.events.smokeCarve || 0")) as number) - carves;
    const shown = (await run(page, `(() => { const s = ${G}.sim.soldier(${behind}); return ${G}.visibility.canSeeSoldier(s.x, s.y); })()`)) as boolean;
    await snap("tunnel");
    await gpuSightCheck(page, "live tunnel", [19, 13, 30, 22]);
    console.log(`[live] smoke: the enemy behind it hidden before ${hidden}, ${tunnels} tunnels, shown down them ${shown}`);
    if (!hidden) fail("the smoke did not hide the enemy behind it");
    if (tunnels < 1) fail("the burst carved no tunnel");
    if (!shown) fail("the tunnel did not show the enemy behind the smoke");
    await release(page, behind);
    await page.waitForTimeout(1800);
    await snap("tunnel-closed");
    await draw(page, "Digit4", 3);
    const blasts = (await run(page, `window.__fbl.carves.filter((c) => c === "blast").length`)) as number;
    await throwWithMouse(page, snap, "he-into-smoke", "he", { x: 23.5, y: 17.5 }, { rest: 0.3 });
    const blown = ((await run(page, `window.__fbl.carves.filter((c) => c === "blast").length`)) as number) - blasts;
    await gpuSightCheck(page, "live blown open", [19, 13, 30, 22]);
    console.log(`[live] smoke: the HE blew ${blown} hole(s) in it`);
    if (blown < 1) fail("the HE did not blow a hole in the smoke");

    await liveReport(page, "at the end", true);
    await snap("end");
  },
};
