/**
 * sim track scenarios (own file). `gunplay` drives the M3 sim through the real
 * page on the test yard: a carbine burst into the range dummy, a kill, a
 * pickup, the scope, a reload and a respawn — logging the events and failing
 * the run if one of them does not happen. (Tracers, flashes and the rest are
 * drawn by other tracks; here the placeholder discs show dummies and bodies
 * dropping.) Planned: grenade bank shots, a bot skirmish.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";

/** Record every gameplay event of the sim into window.__simLog. */
const HOOK = `(() => {
  window.__simLog = [];
  const types = ["shot", "bullet", "impact", "hit", "death", "drop", "pickup", "reload", "switch", "whizz", "dryfire", "scope", "dummyReset", "spawn"];
  for (const t of types) __echo.game.sim.events.on(t, (e) => window.__simLog.push({ type: t, ...e }));
  return true;
})()`;

const counts = async (page: Page): Promise<Record<string, number>> =>
  JSON.parse(
    (await run(page, `JSON.stringify(window.__simLog.reduce((m, e) => { m[e.type] = (m[e.type] || 0) + 1; return m; }, {}))`)) as string,
  ) as Record<string, number>;

const events = async (page: Page, type: string): Promise<Record<string, unknown>[]> =>
  JSON.parse((await run(page, `JSON.stringify(window.__simLog.filter((e) => e.type === "${type}"))`)) as string) as Record<string, unknown>[];

const clearLog = (page: Page): Promise<unknown> => run(page, "window.__simLog.length = 0");

/** The local soldier's weapon state. */
const me = async (page: Page): Promise<{ slots: ({ id: string; mag: number } | null)[]; activeSlot: number; scope: number; alive: boolean }> =>
  JSON.parse(
    (await run(
      page,
      `(() => { const s = __echo.game.sim.soldier(__echo.game.localId); return JSON.stringify({ slots: s.slots, activeSlot: s.activeSlot, scope: s.scope, alive: s.alive }); })()`,
    )) as string,
  );

const press = (page: Page, button: string, extra = ""): Promise<unknown> =>
  run(page, `__echo.debugStep(0.05, 60, { buttons: __echo.BUTTON.${button}${extra} })`);

export const SIM_SCENARIOS: Scenarios = {
  async gunplay(page, snap) {
    await run(page, HOOK);

    // 1. A carbine burst into the range dummy at 7 m, until it falls.
    await run(page, "__echo.teleport(29.5, 14.5)");
    await run(page, "__echo.setAim(36.5, 14.5)");
    await run(page, "__echo.debugStep(0.3)");
    await snap("aim-at-dummy");
    for (let i = 0; i < 8; i++) {
      await run(page, "__echo.debugStep(0.12, 60, { buttons: __echo.BUTTON.Fire })");
      await run(page, "__echo.debugStep(0.3)");
    }
    await snap("dummy-down");
    const dummyHits = (await events(page, "hit")).filter((e) => e.targetKind === "dummy");
    console.log(`dummy hits: ${dummyHits.map((e) => `${e.damage}@${Number(e.distance).toFixed(1)}m`).join(" ")}`);
    if ((await events(page, "death")).filter((e) => e.victimKind === "dummy").length !== 1) fail("the dummy did not fall");
    console.log(`after the dummy: ${JSON.stringify(await counts(page))}`);

    // 2. Give the bot a Longshot, shoot it down, pick its gun up.
    await clearLog(page);
    await run(page, `(() => { const b = __echo.game.sim.state.soldiers.find((s) => s.isBot); b.slots[0] = { id: "longshot", mag: 4, reserve: 20 }; b.activeSlot = 0; })()`);
    const bot = JSON.parse((await run(page, `JSON.stringify(__echo.game.sim.state.soldiers.find((s) => s.isBot))`)) as string) as { x: number; y: number };
    await run(page, `__echo.teleport(${bot.x - 6}, ${bot.y})`);
    await run(page, `__echo.setAim(${bot.x}, ${bot.y})`);
    for (let i = 0; i < 10; i++) {
      const alive = await run(page, "__echo.game.sim.state.soldiers.find((s) => s.isBot).alive");
      if (!alive) break;
      await press(page, "Fire");
      await run(page, "__echo.debugStep(0.3)");
    }
    await run(page, "__echo.debugStep(1.2)");
    await snap("bot-down");
    const death = (await events(page, "death")).find((e) => e.victimKind === "soldier");
    if (!death) fail("the bot did not die");
    console.log(`kill: ${JSON.stringify(death)}; drop: ${JSON.stringify((await events(page, "drop"))[0] ?? null)}`);
    const drop = JSON.parse((await run(page, `JSON.stringify(__echo.game.sim.state.drops.find((d) => !d.fromRack) ?? null)`)) as string) as {
      x: number;
      y: number;
    } | null;
    if (!drop) fail("no weapon on the floor");
    else {
      await run(page, `__echo.teleport(${drop.x - 0.6}, ${drop.y})`);
      await press(page, "Use");
      await run(page, "__echo.debugStep(1.3)");
      const held = await me(page);
      console.log(`after E: slot 0 = ${JSON.stringify(held.slots[0])}, active ${held.activeSlot}`);
      if (held.slots[0]?.id !== "longshot") fail("E did not pick up the Longshot");
      await snap("picked-up");
    }

    // 3. Scope, fire, reload.
    await press(page, "Alt");
    if ((await me(page)).scope !== 1) fail("Alt did not scope the Longshot");
    await snap("scoped");
    await press(page, "Fire");
    await run(page, "__echo.debugStep(0.3)");
    await press(page, "Reload");
    await run(page, "__echo.debugStep(3.5)");
    const stages = (await events(page, "reload")).map((e) => e.stage).join(" ");
    console.log(`reload: ${stages}`);
    if (!stages.includes("done")) fail("the reload did not finish");

    // 4. The bot is back after its respawn delay.
    await run(page, "__echo.debugStep(1.5)");
    const spawns = await events(page, "spawn");
    if (spawns.length !== 1) fail(`expected the bot to respawn once, saw ${spawns.length}`);
    await run(page, `__echo.setAim(${bot.x}, ${bot.y})`);
    await run(page, "__echo.debugStep(0.2)");
    await snap("bot-respawned");
    console.log(`totals: ${JSON.stringify(await counts(page))}`);
  },
};
