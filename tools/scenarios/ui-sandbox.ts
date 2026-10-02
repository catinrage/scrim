/**
 * ui track scenarios for the sandbox drawer (F1): every control is clicked
 * as a player would and its effect is checked in the game itself — the sky's
 * hour, the renderer's fog, pings and rings, damage taken, ammo and grenades
 * used, bots moving and shooting, the roster, the loop's time scale and tick
 * rate, the restart — and each debug view is switched on from the drawer and
 * checked in what it drew.
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { check, control, faceViper, focused, get, layer, press, shot, shown, slide, stage, step, text } from "./ui-kit";

/** Evaluate `expr` with `g` bound to the game. */
const game = <T>(page: Page, expr: string): Promise<T> => get<T>(page, `(() => { const g = __scrim.game; return ${expr}; })()`);
const ME = "g.sim.soldier(g.localId)";
const VIPER = "g.sim.state.soldiers.find((s) => s.isBot)";

/** Step until `cond` (page JS, `g` bound) holds or `seconds` pass. */
async function stepUntil(page: Page, cond: string, seconds: number): Promise<boolean> {
  for (let t = 0; t < seconds; t += 0.1) {
    if (await game<boolean>(page, cond)) return true;
    await step(page, 0.1);
  }
  return game<boolean>(page, cond);
}

/** Keyboard in the drawer, the time of day, fog of war and sound pings. */
async function lightAndWorld(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  // The keyboard: ↓ to the time presets, → picks the next one, ↓ ← → on the hour slider; the player's keys stay the player's.
  await press(page, "ArrowDown");
  await press(page, "ArrowDown");
  check((await focused(page)) === "time-of-day-golden", `↓ reaches the time presets: the one chosen is the choice's stop (${await focused(page)})`);
  await press(page, "ArrowRight");
  await press(page, "ArrowRight");
  check((await game(page, "g.settings.timeOfDay")) === 0, "→ → chooses Night");
  await press(page, "ArrowDown");
  await press(page, "ArrowRight");
  check((await game(page, "g.settings.timeOfDay")) === 1, "→ on the hour slider: 01:00");
  await press(page, "KeyD");
  check((await game(page, "g.settings.timeOfDay")) === 1 && (await focused(page)) === "hour", "D, the player's key, leaves the slider alone");
  await shot(page, snap, "keys");

  const shots = await game<number>(page, `${ME}.shotCount`);
  await page.mouse.click(400, 360);
  await step(page, 0.2);
  check((await game<number>(page, `${ME}.shotCount`)) === shots, "a click on the game while the panel is open does not fire");
  await control(page, "sandbox", "time-of-day-night");
  await step(page, 1 / 30);
  check((await game(page, "g.settings.timeOfDay")) === 0 && (await game(page, "g.builder.lists.sky.timeOfDay")) === 0, "Night: the sky draws midnight");
  await step(page, 0.3);
  await shot(page, snap, "night");
  await control(page, "sandbox", "time-of-day-noon");
  await step(page, 1 / 30);
  check((await game(page, "g.builder.lists.sky.timeOfDay")) === 12, "Noon: the sky draws 12:00");
  await slide(page, "sandbox", "hour", 16.5);
  await step(page, 1 / 30);
  check((await game(page, "g.builder.lists.sky.timeOfDay")) === 16.5, "the hour slider: the sky draws 16:30");
  await control(page, "sandbox", "time-of-day-golden");
  await step(page, 1 / 30);
  check((await game(page, "g.builder.lists.sky.timeOfDay")) === 18, "Golden: the sky draws 18:00");

  await control(page, "sandbox", "fog-of-war");
  check((await game(page, "g.visibility.enabled")) === false && (await game(page, "g.builder.lists.fog.enabled")) === 0, "fog of war off: everything is visible, the renderer's fog is off");
  await control(page, "sandbox", "fog-of-war");
  await step(page, 1 / 30);
  check((await game(page, "g.visibility.enabled")) === true && (await game(page, "g.builder.lists.fog.enabled")) !== 0, "fog of war back on");

  // Sound pings: an unseen shot rings out, and after the switch it does not.
  const spot = await game<{ x: number; y: number } | null>(page, `(() => { for (const [x, y] of [[8.5, 11.5], [6.5, 11.5], [12.5, 11.5], [24.5, 13.5]]) if (!g.visibility.canSee(x, y)) return { x, y }; return null; })()`);
  const unseenShot = (id: number) =>
    run(page, `__scrim.game.sim.events.emit("shot", { soldierId: ${id}, weapon: "carbine", x: ${spot?.x}, y: ${spot?.y}, z: 1.2, angle: 0, burst: 0, mag: 29 })`);
  const pings = () => get<{ pings: number; rings: number }>(page, "__scrim.ext.ui.stats()");
  check(spot !== null, "a spot out of sight for the pings");
  const p0 = await pings();
  await unseenShot(990);
  await step(page, 0.1);
  const p1 = await pings();
  check(p1.pings === p0.pings + 1 && p1.rings > p0.rings, "sound pings on: an unseen shot rings out");
  await control(page, "sandbox", "sound-pings");
  await unseenShot(991);
  await step(page, 0.1);
  const p2 = await pings();
  check((await game(page, "g.settings.soundPings")) === false && p2.pings === p1.pings && p2.rings === p1.rings, "sound pings off: no ping, no rings");
  await control(page, "sandbox", "sound-pings");
}

/** God mode, infinite ammo and grenades, armour, and the bots' switches, each seen in the sim. */
async function rulesAndBots(page: Page): Promise<void> {
  // Viper four metres east of the player, in plain sight, thinking; bots hold fire first. The player's spawn
  // protection ends here: a bot picks nobody under it as a target (sim/spawn-guard.ts), and with what is left of its
  // 3 s Viper would be off on his patrol, his back turned, before he could see anyone.
  const me = await game<{ x: number; y: number }>(page, `({ x: ${ME}.x, y: ${ME}.y })`);
  await run(page, `(() => { const g = __scrim.game; ${ME}.spawnGuard = 0; g.teleport(${me.x + 4}, ${me.y}, ${VIPER}.id); __scrim.setAim(${me.x + 4}, ${me.y}); })()`);
  await control(page, "sandbox", "god-mode");
  check((await text(page, '[data-ui="status"]')).includes("God mode"), "the HUD shows a God mode chip");
  await control(page, "sandbox", "bots-fire");
  const v0 = await game<number>(page, `${VIPER}.shotCount`);
  await control(page, "sandbox", "bots-think");
  await step(page, 2);
  const seen = await game<string>(page, `JSON.stringify({ mode: ${VIPER}.bot.mode, think: [g.settings.botsAi, g.sim.rules.botsAi], fire: [g.settings.botsFire, g.sim.rules.botsFire], god: g.sim.rules.godMode, hour: g.settings.timeOfDay, apart: +Math.hypot(${VIPER}.x - ${ME}.x, ${VIPER}.y - ${ME}.y).toFixed(1), alive: [${ME}.alive, ${VIPER}.alive] })`);
  check((await game<number>(page, `${VIPER}.shotCount`)) === v0 && (await game<string>(page, `${VIPER}.bot.mode`)) !== "patrol", `bots hold fire: Viper sees the player and never shoots (${seen})`);
  await control(page, "sandbox", "bots-fire");
  const hitAt = await game<number>(page, `${ME}.lastHit?.tick ?? -1`);
  const hurt = await stepUntil(page, `(${ME}.lastHit?.tick ?? -1) !== ${hitAt}`, 4);
  check(hurt && (await game<number>(page, `${VIPER}.shotCount`)) > v0, "bots fire: Viper shoots and hits the player");
  check((await game<number>(page, `${ME}.hp`)) === 100 && (await game<boolean>(page, `${ME}.alive`)), "god mode: the hits do no harm (100 HP)");
  await control(page, "sandbox", "god-mode");
  const bleeds = await stepUntil(page, `${ME}.hp < 100`, 4);
  check(bleeds, `god mode off: the next hits hurt (${await game<number>(page, `${ME}.hp`)} HP)`);
  await control(page, "sandbox", "bots-think");
  await control(page, "sandbox", "god-mode"); // on again: the HE thrown below bounces back off the west wall
  await run(page, `(() => { const g = __scrim.game; const m = ${ME}; if (m.alive) m.hp = 100; })()`);

  // Bots think: Viper walks off; off: he stands.
  const where = async () => game<[number, number]>(page, `[${VIPER}.x, ${VIPER}.y]`);
  await run(page, `(() => { const g = __scrim.game; g.teleport(9.5, 16.5, ${VIPER}.id); })()`);
  await control(page, "sandbox", "bots-fire");
  await control(page, "sandbox", "bots-think");
  const a0 = await where();
  await step(page, 1.5);
  const a1 = await where();
  check(Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) > 0.5, `bots think: Viper moves (${Math.hypot(a1[0] - a0[0], a1[1] - a0[1]).toFixed(1)} m)`);
  await control(page, "sandbox", "bots-think");
  await control(page, "sandbox", "bots-fire");
  await step(page, 0.3);
  const b0 = await where();
  await step(page, 1);
  const b1 = await where();
  check((await game(page, "g.sim.rules.botsAi")) === false && Math.hypot(b1[0] - b0[0], b1[1] - b0[1]) < 0.05, "bots think off: Viper stands still");

  // Infinite ammo and grenades off: a reload takes from the reserve, a thrown HE is gone; on: neither.
  const reload = async () => {
    await run(page, `(() => { const g = __scrim.game; const m = ${ME}; const p = __scrim.carried(0); __scrim.pick(p.def); m.drawTimer = 0; p.mag = 10; p.reserve = 90; })()`);
    await step(page, 0.1, { buttons: 4 });
    await step(page, 3);
    return game<[number, number]>(page, `[__scrim.carried(0).mag, __scrim.carried(0).reserve]`);
  };
  // How many HEs the player threw (the sim's `throw` events), and how many are left, after a pin pulled and let go.
  const throwHe = async () => {
    await run(
      page,
      `(() => { const g = __scrim.game; const m = ${ME}; __scrim.pick("he").count = 1; m.drawTimer = 0; m.grenadeHold = 0;
        window.__heThrows = 0; window.__heOff?.(); window.__heOff = g.sim.events.on("throw", (e) => { if (e.soldierId === g.localId && e.kind === "he") window.__heThrows++; }); })()`,
    );
    await step(page, 0.2, { buttons: 1 });
    // The panel has the controls, and a menu holds a pulled pin's Fire (client/controls.ts: it never throws a
    // grenade), so the debug command lets go of Fire itself.
    await step(page, 0.4, { buttons: 0 });
    return game<[number, number]>(page, `(() => { window.__heOff(); return [window.__heThrows, ${ME}.items.find((i) => i.def === "he").count]; })()`);
  };
  await run(page, `__scrim.setAim(${me.x - 6}, ${me.y})`);
  const infinite = [await reload(), await throwHe()] as const;
  check(infinite[0][0] === 30 && infinite[0][1] === 90 && infinite[1][0] === 1 && infinite[1][1] === 1, `infinite ammo: a reload leaves the reserve (${infinite[0]}), a thrown HE (${infinite[1][0]} thrown) is not used up (${infinite[1][1]} left)`);
  await control(page, "sandbox", "infinite-ammo");
  check((await text(page, '[data-ui="status"]')).includes("Counted ammo"), "the HUD shows a Counted ammo chip");
  const counted = [await reload(), await throwHe()] as const;
  check(counted[0][0] === 30 && counted[0][1] === 70 && counted[1][0] === 1 && counted[1][1] === 0, `counted ammo: the reload takes 20 from the reserve (${counted[0]}), the thrown HE (${counted[1][0]} thrown) is used up (${counted[1][1]} left)`);
  await run(page, `(() => { const g = __scrim.game; __scrim.pick(__scrim.carried(0).def); })()`);

  await control(page, "sandbox", "armour");
  check((await game(page, "g.sim.rules.armour")) === true, "armour on reaches the sim rules (checked on the next spawn, after Restart)");
  check((await game<number>(page, `${ME}.hp`)) === 100, "and the player is unhurt (god mode is on again)");
}

async function rosterTimeRestart(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  const counts = () => game<number[]>(page, "[0, 1].map((t) => g.sim.state.soldiers.filter((s) => s.team === t && s.isBot).length)");
  const before = await counts();
  await control(page, "sandbox", "raiders-add");
  await control(page, "sandbox", "task-force-add");
  await control(page, "sandbox", "task-force-add");
  const after = await counts();
  check(after[0] === before[0]! + 1 && after[1] === before[1]! + 2, `bots added per team (${before} → ${after})`);
  const n = await game<number>(page, "g.sim.state.soldiers.length");
  await control(page, "sandbox", "task-force-remove");
  check((await counts())[1] === after[1]! - 1 && (await game<number>(page, "g.sim.state.soldiers.length")) === n - 1, "a bot removed from the sim");
  await step(page, 0.3);
  await shot(page, snap, "panel");

  // Slow motion: the loop's time scale, and the sim really ticks slower.
  const ticksIn = async (seconds: number) => {
    const t0 = await game<number>(page, "g.sim.state.tick");
    await step(page, seconds);
    return (await game<number>(page, "g.sim.state.tick")) - t0;
  };
  const full = await ticksIn(1);
  await control(page, "sandbox", "slow-motion-quarter");
  const quarter = await ticksIn(1);
  check((await game(page, "g.loop.timeScale")) === 0.25 && Math.abs(quarter - full / 4) <= 2, `¼×: the sim ticks at a quarter (${quarter} ticks a second, ${full} at 1×)`);
  await control(page, "sandbox", "slow-motion-half");
  const half = await ticksIn(1);
  check((await game(page, "g.loop.timeScale")) === 0.5 && Math.abs(half - full / 2) <= 2, `½×: at a half (${half})`);
  await control(page, "sandbox", "slow-motion-full");
  check((await game(page, "g.loop.timeScale")) === 1, "1× is full speed again");

  await step(page, 1);
  await page.click('[data-ui="sandbox"] [data-action="restart"]');
  await step(page, 0.1);
  check((await layer(page)) === "none", "Restart closes the panel");
  check((await game<number>(page, "g.sim.state.tick")) < 20, `the yard restarts (tick ${await game<number>(page, "g.sim.state.tick")})`);
  check((await game(page, `${ME}.armour`)) === 100, "after the restart the player spawns armoured");
  await press(page, "Backquote");
  check((await layer(page)) === "panel", "` opens it too");
  await press(page, "Escape");
  check((await layer(page)) === "none" && (await get<boolean>(page, "__scrim.game.controls.enabled")), "Esc closes it and hands the controls back");
}

export const UI_SANDBOX_SCENARIOS: Scenarios = {
  /** F1 opens the sandbox panel; every control in it changes the game, checked in the game. */
  async "ui-panel"(page, snap) {
    await stage(page);
    await press(page, "F1");
    check((await layer(page)) === "panel", "F1 opens the sandbox panel");
    check(!(await get<boolean>(page, "__scrim.game.controls.enabled")), "the player's input is held while it is open");
    check(!(await get<boolean>(page, "__scrim.game.paused")), "the world keeps running");
    await lightAndWorld(page, snap);
    await rulesAndBots(page);
    await rosterTimeRestart(page, snap);
  },

  /** Each debug view switched on from the drawer, checked in what it drew, then all off. */
  async "ui-debug"(page, snap) {
    await stage(page, { time: "night" });
    await faceViper(page, true);
    await run(page, `(() => { const g = __scrim.game; g.settings.godMode = true; g.applySettings(); })()`);
    const views = ["hitboxes", "bullet-rays", "occlusion-rows", "frame-stats"] as const;
    let on: string | null = null;
    for (const name of views) {
      await press(page, "F1");
      if (on) await control(page, "sandbox", on);
      await control(page, "sandbox", name);
      on = name;
      await press(page, "Escape");
      await step(page, 0.15, { buttons: 1 });
      await step(page, 0.15);
      const d = await get<{ bodies: number; rays: number; rows: number; lights: number }>(page, "__scrim.ext.ui.debug()");
      if (name === "hitboxes") check(d.bodies >= 2 && d.rays === 0, `hitboxes: ${d.bodies} bodies drawn`);
      if (name === "bullet-rays") check(d.rays > 0 && d.bodies === 0, `bullet rays: ${d.rays} drawn`);
      if (name === "occlusion-rows") check(d.rows >= 2 && d.lights >= 1 && d.rays === 0, `occlusion rows: the eye and ${d.lights} shadowed lights`);
      if (name === "frame-stats") {
        await step(page, 0.6);
        // Timer query results come back a frame or more late, once the page's task has ended: give them real time.
        for (let i = 0; i < 30 && !/ms per frame|no timer queries/.test(await text(page, ".debug-card-text")); i++) {
          await page.waitForTimeout(100);
          await step(page, 1 / 30);
        }
        const card = await text(page, ".debug-card-text");
        check((await shown(page, ".debug-card")) && /lights\s+\d+ drawn/.test(card) && card.includes("high quality") && /ms per frame|no timer queries/.test(card), `the frame stats card shows the light count, the quality and the GPU time per pass:\n${card}`);
      }
      await shot(page, snap, name);
    }
    await press(page, "F1");
    await control(page, "sandbox", "frame-stats");
    await press(page, "Escape");
    await step(page, 1 / 30);
    const off = await get<{ bodies: number; rays: number; rows: number }>(page, "__scrim.ext.ui.debug()");
    check(off.bodies + off.rays + off.rows === 0 && !(await shown(page, ".debug-card")), "all views off: nothing drawn");
  },
};
