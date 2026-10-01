/**
 * sim track scenarios (own file), driving the sim through the real page on
 * the test yard, logging its events and failing the run when something does
 * not happen:
 *
 * - `gunplay` (M3): a carbine burst into the range dummy, a kill, a pickup,
 *   the scope, a reload and a respawn.
 * - `grenades` (M4): an HE bank shot off a wall, a flashbang at the player's
 *   feet, a smoke that swells, blocks sight and ends.
 * - `skirmish` (M5): three bots a side fight for half a minute, the camera
 *   pulled out over the whole yard; the player sits out (dead, no respawn).
 * - `heights` (the heights round, on Dust Yard): across the grenade yard's
 *   sandbag line (0.95 m), Viper sees the player and fires over it, and the
 *   player's bullets fly over it into Viper; no bullet strikes the sandbags.
 *
 * Tracers, grenades, flashes and smoke are drawn by other tracks; until they
 * land the placeholder discs show soldiers and dummies, and the logs tell the
 * rest.
 *
 * These were written for the M0 test yard; since Dust Yard became the default
 * map (M1) each one reopens the page on `map=test-yard` first (the lead's
 * `fight` scenario shows gunplay, grenades and bots on Dust Yard).
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";

/** Record every gameplay event of the sim into window.__simLog. */
const HOOK = `(() => {
  window.__simLog = [];
  const types = ["shot", "bullet", "impact", "hit", "death", "drop", "pickup", "reload", "switch", "whizz", "dryfire", "scope", "dummyReset", "spawn",
    "pin", "throw", "bounce", "rest", "explode", "flash", "blind", "smoke", "smokeEnd"];
  for (const t of types) __scrim.game.sim.events.on(t, (e) => window.__simLog.push({ type: t, ...e }));
  return true;
})()`;

const counts = async (page: Page): Promise<Record<string, number>> =>
  JSON.parse(
    (await run(page, `JSON.stringify(window.__simLog.reduce((m, e) => { m[e.type] = (m[e.type] || 0) + 1; return m; }, {}))`)) as string,
  ) as Record<string, number>;

const events = async (page: Page, type: string): Promise<Record<string, unknown>[]> =>
  JSON.parse((await run(page, `JSON.stringify(window.__simLog.filter((e) => e.type === "${type}"))`)) as string) as Record<string, unknown>[];

const clearLog = (page: Page): Promise<unknown> => run(page, "window.__simLog.length = 0");

/** The local soldier's weapon state: its primary, the category in hand. */
const me = async (page: Page): Promise<{ primary: { def: string; mag: number } | null; category: number; scope: number; alive: boolean }> =>
  JSON.parse(
    (await run(
      page,
      `(() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); return JSON.stringify({ primary: __scrim.carried(0), category: __scrim.held()?.category ?? -1, scope: s.scope, alive: s.alive }); })()`,
    )) as string,
  );

const press = (page: Page, button: string, extra = ""): Promise<unknown> =>
  run(page, `__scrim.debugStep(0.05, 60, { buttons: __scrim.BUTTON.${button}${extra} })`);

/** Sandbox settings (pushed into the sim rules, as the panel does). */
const settings = (page: Page, fields: Record<string, unknown>): Promise<unknown> =>
  run(page, `(() => { Object.assign(__scrim.game.settings, ${JSON.stringify(fields)}); __scrim.game.applySettings(); })()`);

/** Put a grenade of `kind` in the local player's hand, drawn and ready. */
const grenadeInHand = (page: Page, kind: string): Promise<unknown> =>
  run(page, `void __scrim.arm("${kind}")`);

/** Pin, hold to aim, release: a full throw at the aim point. */
async function throwAt(page: Page, x: number, y: number): Promise<void> {
  await run(page, `__scrim.setAim(${x}, ${y})`);
  await run(page, "__scrim.debugStep(0.35, 60, { buttons: __scrim.BUTTON.Fire })");
  await run(page, "__scrim.debugStep(1 / 60)");
}

/** Every number in the sim state is finite. */
const finiteState = async (page: Page): Promise<boolean> =>
  (await run(
    page,
    `(() => { const ok = (v) => typeof v === "number" ? Number.isFinite(v) : Array.isArray(v) ? v.every(ok) : v && typeof v === "object" ? Object.values(v).every(ok) : true; return ok(__scrim.game.sim.state); })()`,
  )) as boolean;

export const SIM_SCENARIOS: Scenarios = {
  async gunplay(page, snap) {
    await reopen(page, "map=test-yard");
    await run(page, HOOK);
    // The Viper bot stands still for this one (M5 bots fight back).
    await settings(page, { botsAi: false });

    // 1. A carbine burst into the range dummy at 7 m, until it falls.
    await run(page, "__scrim.teleport(29.5, 14.5)");
    await run(page, "__scrim.setAim(36.5, 14.5)");
    await run(page, "__scrim.debugStep(0.3)");
    await snap("aim-at-dummy");
    for (let i = 0; i < 8; i++) {
      await run(page, "__scrim.debugStep(0.12, 60, { buttons: __scrim.BUTTON.Fire })");
      await run(page, "__scrim.debugStep(0.3)");
    }
    await snap("dummy-down");
    const dummyHits = (await events(page, "hit")).filter((e) => e.targetKind === "dummy");
    console.log(`dummy hits: ${dummyHits.map((e) => `${e.damage}@${Number(e.distance).toFixed(1)}m`).join(" ")}`);
    if ((await events(page, "death")).filter((e) => e.victimKind === "dummy").length !== 1) fail("the dummy did not fall");
    console.log(`after the dummy: ${JSON.stringify(await counts(page))}`);

    // 2. Give the bot a Longshot, shoot it down, pick its gun up.
    await clearLog(page);
    await run(page, `(() => { const b = __scrim.game.sim.state.soldiers.find((s) => s.isBot); __scrim.stow("longshot", { mag: 4, reserve: 20 }, b.id); __scrim.pick("longshot", b.id); })()`);
    const bot = JSON.parse((await run(page, `JSON.stringify(__scrim.game.sim.state.soldiers.find((s) => s.isBot))`)) as string) as { x: number; y: number };
    await run(page, `__scrim.teleport(${bot.x - 6}, ${bot.y})`);
    await run(page, `__scrim.setAim(${bot.x}, ${bot.y})`);
    for (let i = 0; i < 10; i++) {
      const alive = await run(page, "__scrim.game.sim.state.soldiers.find((s) => s.isBot).alive");
      if (!alive) break;
      await press(page, "Fire");
      await run(page, "__scrim.debugStep(0.3)");
    }
    await run(page, "__scrim.debugStep(1.2)");
    await snap("bot-down");
    const death = (await events(page, "death")).find((e) => e.victimKind === "soldier");
    if (!death) fail("the bot did not die");
    console.log(`kill: ${JSON.stringify(death)}; drop: ${JSON.stringify((await events(page, "drop"))[0] ?? null)}`);
    const drop = JSON.parse((await run(page, `JSON.stringify(__scrim.game.sim.state.entities.find((d) => d.kind === "pickup" && d.rack < 0) ?? null)`)) as string) as {
      x: number;
      y: number;
    } | null;
    if (!drop) fail("no weapon on the floor");
    else {
      await run(page, `__scrim.teleport(${drop.x - 0.6}, ${drop.y})`);
      await press(page, "Use");
      await run(page, "__scrim.debugStep(1.3)");
      const held = await me(page);
      console.log(`after E: primary = ${JSON.stringify(held.primary)}, in hand: category ${held.category}`);
      if (held.primary?.def !== "longshot") fail("E did not pick up the Longshot");
      await snap("picked-up");
    }

    // 3. Scope, fire, reload.
    await press(page, "Alt");
    if ((await me(page)).scope !== 1) fail("Alt did not scope the Longshot");
    await snap("scoped");
    await press(page, "Fire");
    await run(page, "__scrim.debugStep(0.3)");
    await press(page, "Reload");
    await run(page, "__scrim.debugStep(3.5)");
    const stages = (await events(page, "reload")).map((e) => e.stage).join(" ");
    console.log(`reload: ${stages}`);
    if (!stages.includes("done")) fail("the reload did not finish");

    // 4. The bot is back after its respawn delay.
    await run(page, "__scrim.debugStep(1.5)");
    const spawns = await events(page, "spawn");
    if (spawns.length !== 1) fail(`expected the bot to respawn once, saw ${spawns.length}`);
    await run(page, `__scrim.setAim(${bot.x}, ${bot.y})`);
    await run(page, "__scrim.debugStep(0.2)");
    await snap("bot-respawned");
    console.log(`totals: ${JSON.stringify(await counts(page))}`);
  },

  async grenades(page, snap) {
    await reopen(page, "map=test-yard");
    await run(page, HOOK);
    await settings(page, { botsAi: false, godMode: true });

    // 1. HE bank shot: off the west wall of the dummy's room, then it rolls and goes off.
    await run(page, "__scrim.teleport(21.5, 3.5)");
    await grenadeInHand(page, "he");
    await throwAt(page, 27, 4.5);
    await run(page, "__scrim.debugStep(0.35)");
    await snap("he-in-flight");
    await run(page, "__scrim.debugStep(1.4)");
    await snap("he-after-blast");
    const bounces = await events(page, "bounce");
    const blast = (await events(page, "explode"))[0];
    console.log(`HE: throw ${JSON.stringify((await events(page, "throw"))[0] ?? null)}`);
    console.log(`HE: ${bounces.length} bounces (${bounces.map((b) => `${b.surface}@${Number(b.speed).toFixed(1)}`).join(" ")}), explode ${JSON.stringify(blast ?? null)}`);
    if (!bounces.some((b) => b.nz === 0)) fail("the HE did not bounce off a wall");
    if (!blast) fail("the HE did not go off");

    // 2. Flashbang thrown a few metres ahead, looking at it.
    await clearLog(page);
    await grenadeInHand(page, "flash");
    await run(page, "__scrim.setAim(25.5, 3.5)");
    await run(page, "__scrim.debugStep(0.35, 60, { buttons: __scrim.BUTTON.Fire })");
    await run(page, "__scrim.debugStep(1.6)");
    const blind = (await events(page, "blind"))[0];
    console.log(`flash: ${JSON.stringify((await events(page, "flash"))[0] ?? null)}; blind ${JSON.stringify(blind ?? null)}`);
    if (!blind || Number(blind.amount) < 0.5) fail("the flashbang did not blind the player facing it");

    // 3. Smoke thrown into the open yard: it swells, blocks sight for about 15 s, then ends.
    await clearLog(page);
    await run(page, "__scrim.teleport(12.5, 6.5)");
    await grenadeInHand(page, "smoke");
    await run(page, "__scrim.setAim(16, 6.5)");
    await run(page, "__scrim.debugStep(0.35, 60, { buttons: __scrim.BUTTON.Fire })");
    await run(page, "__scrim.debugStep(3)");
    const smoke = (await events(page, "smoke"))[0];
    if (smoke) await run(page, `__scrim.camera({ x: ${smoke.x}, y: ${smoke.y}, viewHeight: 12 })`);
    await snap("smoke-up");
    console.log(`smoke: ${JSON.stringify(smoke ?? null)}; clouds ${await run(page, "JSON.stringify(__scrim.game.sim.world.sightBlockers())")}`);
    if (!smoke) fail("the smoke did not start");
    await run(page, "__scrim.debugStep(15)");
    await run(page, "__scrim.camera(null)");
    if ((await events(page, "smokeEnd")).length !== 1) fail("the smoke did not end");
    if (!(await finiteState(page))) fail("a NaN in the sim state");
    console.log(`totals: ${JSON.stringify(await counts(page))}`);
  },

  async skirmish(page, snap) {
    await reopen(page, "map=test-yard");
    await run(page, HOOK);
    // ?manual pages start with the bots' AI off; this one is all bots. Fog off: the camera watches the whole yard.
    await settings(page, { botsAi: true, fogOfWar: false });
    // The player sits out: dead, never respawning. Three bots a side.
    await run(
      page,
      `(() => {
        const sim = __scrim.game.sim;
        sim.dispatch({ type: "setRules", rules: { respawnDelay: 1e6 } });
        const me = sim.soldier(__scrim.game.localId);
        me.alive = false;
        me.respawnTimer = 1e6;
        for (let i = 0; i < 3; i++) sim.addSoldier({ name: "Raider " + i, team: 0, isBot: true, primary: ["carbine", "scattergun", "longshot"][i] });
        for (let i = 0; i < 2; i++) sim.addSoldier({ name: "Task " + i, team: 1, isBot: true, primary: ["longshot", "scattergun"][i] });
      })()`,
    );
    await run(page, "__scrim.camera({ x: 20.5, y: 10.5, viewHeight: 23 })");
    const bots = async () =>
      JSON.parse(
        (await run(page, `JSON.stringify(__scrim.game.sim.state.soldiers.filter((s) => s.isBot).map((s) => ({ n: s.name, a: s.alive, m: s.bot.mode, k: s.kills, d: s.deaths })))`)) as string,
      ) as { n: string; a: boolean; m: string; k: number; d: number }[];
    for (let i = 0; i < 6; i++) {
      await run(page, "__scrim.debugStep(5)");
      if (i % 2 === 1) await snap(`t${(i + 1) * 5}s`);
      console.log(`${(i + 1) * 5} s: ${(await bots()).map((b) => `${b.n}:${b.a ? b.m : "dead"} ${b.k}/${b.d}`).join(", ")}`);
    }
    const c = await counts(page);
    console.log(`totals: ${JSON.stringify(c)}`);
    if ((c.death ?? 0) < 2) fail("fewer than two deaths in 30 s of 3v3");
    if ((c.shot ?? 0) < 20) fail("bots hardly fired");
    if (!(await finiteState(page))) fail("a NaN in the sim state");
  },

  async heights(page, snap) {
    // Dust Yard (the default page), the grenade yard's sandbag line: x 49–52, y 43, 0.95 m tall.
    await run(page, HOOK);
    await settings(page, { botsAi: false, godMode: true });
    const meId = (await run(page, "__scrim.game.localId")) as number;
    const viper = (await run(page, "__scrim.game.sim.state.soldiers.find((s) => s.isBot).id")) as number;
    const face = async () => {
      await run(page, "__scrim.teleport(50.5, 41.5)");
      await run(page, `__scrim.teleport(50.5, 45.5, ${viper})`);
      await run(page, "__scrim.setAim(50.5, 45.5)");
    };
    await face();
    await run(page, "__scrim.camera({ x: 50.5, y: 43.5, viewHeight: 11 })");
    await run(page, "__scrim.debugStep(0.5)");
    await snap("across-the-sandbags");

    // 1. Viper sees the player over the sandbags and opens fire (the player is spared: god mode).
    await clearLog(page);
    await settings(page, { botsAi: true });
    await run(page, "__scrim.debugStep(1.5)");
    await snap("viper-fires-over");
    const botHits = (await events(page, "hit")).filter((e) => e.attackerId === viper && e.targetId === meId);
    console.log(`Viper: ${(await events(page, "shot")).filter((e) => e.soldierId === viper).length} shots, ${botHits.length} hits on the player`);
    if (botHits.length === 0) fail("Viper did not hit the player over the sandbags");
    const seen = await run(page, `(() => { const v = __scrim.game.sim.soldier(${viper}); return __scrim.game.visibility.canSeeSoldier(v.x, v.y); })()`);
    console.log(`fog of war: the player ${seen ? "sees" : "does not see"} Viper over the sandbags (eye to eye)`);
    if (!seen) fail("the player does not see Viper, who fires at him over the sandbags");
    await settings(page, { fogOfWar: false });
    await run(page, "__scrim.debugStep(1 / 60)");
    await snap("viper-fires-over-no-fog");
    await settings(page, { fogOfWar: true, botsAi: false });

    // 2. The player fires back over the sandbags.
    await face();
    await run(page, "__scrim.debugStep(0.3)");
    await clearLog(page);
    for (let i = 0; i < 3; i++) {
      await run(page, "__scrim.debugStep(1 / 60, 60, { buttons: __scrim.BUTTON.Fire })");
      await run(page, "__scrim.debugStep(0.03)");
      if (i === 0) await snap("player-fires-over");
      await run(page, "__scrim.debugStep(0.2)");
    }
    const bullets = (await events(page, "bullet")).filter((e) => e.soldierId === meId);
    const over = bullets.filter((e) => Math.min(Number(e.y0), Number(e.y1)) < 43 && Math.max(Number(e.y0), Number(e.y1)) > 44);
    const hits = (await events(page, "hit")).filter((e) => e.attackerId === meId && e.targetId === viper);
    const onBags = (await events(page, "impact")).filter((e) => e.nz === 0 && Number(e.y) > 42.9 && Number(e.y) < 44.1 && Number(e.x) > 48.9 && Number(e.x) < 53.1);
    console.log(`player: ${bullets.length} bullets, ${over.length} over the sandbags, ${hits.length} hits on Viper, ${onBags.length} impacts on the sandbags`);
    if (hits.length === 0 || over.length === 0) fail("the player's bullets did not fly over the sandbags into Viper");
    if (onBags.length > 0) fail("a level bullet struck the sandbags");
    await run(page, "__scrim.camera(null)");
    if (!(await finiteState(page))) fail("a NaN in the sim state");
  },
};
