/**
 * Core scenarios (lead), on Dust Yard (the default map since M1):
 *
 * - `basic`, `walls`, `move`: the M0 skeleton — camera, walls of three heights
 *   leaning away from the view centre, deterministic movement into a low wall;
 * - `live`: the real-time loop driven by real keyboard, mouse and wheel events:
 *   WASD, chorded mouse buttons, and every binding reaching its sim feature
 *   (slots, wheel, Q, fire, reload, G drop, E pickup, grenade hold / throw, F,
 *   walk), with the Viper bot thinking in the background;
 * - `fight`: a 3 v 3 on Dust Yard (the player and two bots against three),
 *   bots' AI on, the player shooting and throwing an HE and a smoke; checks
 *   deaths, grenades, no NaN, and that the GPU's fog of war (occlusion row 0)
 *   agrees with the sim's line of sight (Visibility.canSee), smoke included;
 * - `custom` (SHOT_SCRIPT).
 *
 * Tracks add theirs in their own files.
 */
import type { Page } from "playwright-core";
import { fail, holdUntil, log, reopen, run, viewport, warmUp, type Scenarios } from "./common";

/** Record the sim's gameplay events into window.__log (type + payload). */
const HOOK = `(() => {
  window.__log = [];
  const types = ["shot", "hit", "death", "drop", "pickup", "reload", "switch", "scope", "flashlight", "spawn", "pin", "throw", "explode", "smoke"];
  for (const t of types) __echo.game.sim.events.on(t, (e) => window.__log.push({ type: t, ...e }));
  return true;
})()`;

const count = async (page: Page, type: string, mine = false): Promise<number> =>
  (await run(page, `window.__log.filter((e) => e.type === "${type}"${mine ? " && e.soldierId === __echo.game.localId" : ""}).length`)) as number;

const settings = (page: Page, fields: Record<string, unknown>): Promise<unknown> =>
  run(page, `(() => { Object.assign(__echo.game.settings, ${JSON.stringify(fields)}); __echo.game.applySettings(); })()`);

const ME = "__echo.game.sim.soldier(__echo.game.localId)";

/** Every number in the sim state is finite. */
const finiteState = async (page: Page): Promise<boolean> =>
  (await run(
    page,
    `(() => { const ok = (v) => typeof v === "number" ? Number.isFinite(v) : Array.isArray(v) ? v.every(ok) : v && typeof v === "object" ? Object.values(v).every(ok) : true; return ok(__echo.game.sim.state); })()`,
  )) as boolean;

/** Live mode: do `act`, then wait (real time) until the local player has one more `type` event. */
async function expectEvent(page: Page, label: string, type: string, act: () => Promise<unknown>, timeout = 20_000): Promise<void> {
  const before = await count(page, type, true);
  await act();
  const ok = await page
    .waitForFunction(`window.__log.filter((e) => e.type === "${type}" && e.soldierId === __echo.game.localId).length > ${before}`, null, { timeout, polling: 50 })
    .then(() => true)
    .catch(() => false);
  console.log(`[live] ${label}: ${ok ? "ok" : "MISSING"} (${type})`);
  if (!ok) fail(`${label}: no ${type} event`);
}

/** Live mode: wait until page JS `cond` holds (real time), false on timeout. */
const until = (page: Page, cond: string, timeout = 20_000): Promise<boolean> =>
  page
    .waitForFunction(cond, null, { timeout, polling: 50 })
    .then(() => true)
    .catch(() => false);

/**
 * The GPU's eye row (read back) against Visibility.canSee (the sim's line of
 * sight) at seeded random floor points round the eye: where they disagree,
 * and how many points were checked.
 */
const SIGHT_CHECK = `(() => {
  const g = __echo.game; g.render();
  const rows = g.renderer.occlusion.readRows();
  const v = g.visibility; const N = 512;
  const sample = (a) => { const f = (a / (2 * Math.PI) + 0.5) * N - 0.5; const f0 = Math.floor(f); const t = f - f0; const i = ((f0 % N) + N) % N; const j = (i + 1) % N; return rows[i * 4] * (1 - t) + rows[j * 4] * t; };
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  let n = 0, bad = 0;
  for (let k = 0; k < 4000; k++) {
    const x = v.eyeX + (rnd() * 2 - 1) * 14, y = v.eyeY + (rnd() * 2 - 1) * 8;
    if (g.sim.map.isSolid(Math.floor(x), Math.floor(y))) continue;
    const d = Math.hypot(x - v.eyeX, y - v.eyeY);
    if (d < 0.5) continue;
    const gpu = d <= sample(Math.atan2(y - v.eyeY, x - v.eyeX)) + 0.05;
    n++; if (gpu !== v.canSee(x, y)) bad++;
  }
  return JSON.stringify({ n, bad, smokes: v.smokes.length, eye: [+v.eyeX.toFixed(2), +v.eyeY.toFixed(2)] });
})()`;

async function sightCheck(page: Page, label: string): Promise<void> {
  const r = JSON.parse((await run(page, SIGHT_CHECK)) as string) as { n: number; bad: number; smokes: number };
  console.log(`[fight] ${label}: GPU fog row vs sim line of sight: ${r.bad}/${r.n} points differ (smokes ${r.smokes})`);
  if (r.n < 1000 || r.bad > r.n * 0.03) fail(`${label}: the fog of war and the sim's line of sight disagree on ${r.bad} of ${r.n} points`);
}

export const CORE_SCENARIOS: Scenarios = {
  /** Spawn A, aimed four ways (the camera leans toward the aim). */
  async basic(page, snap) {
    await warmUp(page);
    const s = JSON.parse((await run(page, "JSON.stringify(__echo.soldier())")) as string) as { x: number; y: number };
    for (const [dx, dy, label] of [
      [12, 0, "spawn-aim-east"],
      [-3, -7, "aim-north-west"],
      [2, 9, "aim-south"],
    ] as const) {
      await run(page, `__echo.setAim(${s.x + dx}, ${s.y + dy})`);
      await run(page, "__echo.debugStep(1.0)");
      await snap(label);
    }
    await log(page, "soldier");
  },
  /** Walls of three heights near the screen edges: they must lean away from the centre. */
  async walls(page, snap) {
    await warmUp(page);
    for (const [x, y, label] of [
      [15.5, 20.5, "tall-blocks-and-dome"],
      [30.5, 11.5, "arcade-awnings"],
      [41.5, 16.5, "l-wall-and-sandbags"],
      [53.5, 40.5, "grenade-yard-low-and-crates"],
      [24.5, 30.5, "tunnel"],
    ] as const) {
      await run(page, `__echo.teleport(${x}, ${y})`);
      await run(page, `__echo.setAim(${x + 0.01}, ${y})`);
      await run(page, "__echo.debugStep(0.5)");
      await snap(label);
    }
  },
  /** Deterministic movement: commands forced through the sim, snapshots along the way; ends against a low wall. */
  async move(page, snap) {
    await warmUp(page);
    await run(page, "__echo.teleport(13.5, 16.5)");
    await run(page, "__echo.setAim(25, 16.5)");
    await run(page, "__echo.debugStep(0.3)");
    await snap("start");
    await run(page, "__echo.debugStep(0.8, 60, { moveX: 1, moveY: 0 })");
    await log(page, "after D");
    await snap("moved-east");
    await run(page, "__echo.debugStep(0.6, 60, { moveX: 0, moveY: -1 })");
    await log(page, "after W");
    await snap("moved-north");
    await run(page, "__echo.setAim(8, 22)");
    await run(page, "__echo.debugStep(1.2, 60, { moveX: -0.7071, moveY: 0.7071 })");
    await log(page, "after S+A, aiming south-west");
    await snap("moved-south-west");
    await run(page, "__echo.teleport(14.5, 18.5)");
    await run(page, "__echo.setAim(25, 18.5)");
    await run(page, "__echo.debugStep(3, 60, { moveX: 1, moveY: 0 })");
    await log(page, "into the low wall");
    const x = (await run(page, "__echo.soldier().x")) as number;
    if (!(x > 17.5 && x < 17.75)) fail(`the low wall at x = 18 should stop the soldier at 17.7, not ${x}`);
    await snap("blocked-by-low-wall");
  },
  /** Real-time smoke test through the live loop: keyboard, mouse and wheel events reach every sim feature. */
  async live(page, snap) {
    // A smaller canvas keeps software GL frames short enough for real-time input.
    await page.setViewportSize({ width: 640, height: 360 });
    await warmUp(page);
    await run(page, HOOK);
    // The Viper thinks (live mode); god mode keeps the player standing through the checks.
    await settings(page, { godMode: true });
    const { w, h } = { w: 640, h: 360 };
    await page.mouse.move(w * 0.8, h * 0.5);
    await page.waitForTimeout(800);
    await snap("idle-aim-right");
    const start = JSON.parse((await run(page, "JSON.stringify(__echo.soldier())")) as string) as { x: number; y: number };
    // Hold each key until the soldier has covered the distance: slow software frames must not drop the press.
    await holdUntil(page, "KeyD", `__echo.soldier().x > ${start.x + 2}`);
    await log(page, "after D");
    await page.mouse.move(w * 0.3, h * 0.15);
    await holdUntil(page, "KeyW", `__echo.soldier().y < ${start.y - 1.5}`);
    await log(page, "after W, aiming up-left");
    await snap("walked-up-aim-up-left");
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

    // Every binding reaches the sim (the player's own events).
    await page.mouse.move(w * 0.85, h * 0.5);
    const idle = `${ME}.drawTimer <= 0 && ${ME}.reloadStage === "idle"`;
    await until(page, idle);
    await expectEvent(page, "left mouse fires", "shot", async () => {
      await page.mouse.down();
      await page.waitForTimeout(700);
      await page.mouse.up();
    });
    await expectEvent(page, "R reloads", "reload", () => page.keyboard.press("KeyR"));
    await expectEvent(page, "2 draws the sidearm", "switch", () => page.keyboard.press("Digit2"));
    await expectEvent(page, "wheel down: next weapon", "switch", () => page.mouse.wheel(0, 120));
    await expectEvent(page, "wheel up: previous weapon", "switch", () => page.mouse.wheel(0, -120));
    await expectEvent(page, "Q: last weapon", "switch", () => page.keyboard.press("KeyQ"));
    await expectEvent(page, "1 draws the carbine", "switch", () => page.keyboard.press("Digit1"));
    await until(page, idle);
    await expectEvent(page, "G drops the carbine", "drop", () => page.keyboard.press("KeyG"));
    await until(page, `__echo.game.sim.state.drops.some((d) => !d.fromRack && d.z <= 0.001 && Math.hypot(d.vx, d.vy) < 0.05)`);
    const drop = JSON.parse((await run(page, `JSON.stringify(__echo.game.sim.state.drops.find((d) => !d.fromRack))`)) as string) as { x: number; y: number };
    await run(page, `__echo.teleport(${drop.x - 0.5}, ${drop.y})`);
    await expectEvent(page, "E picks it up", "pickup", () => page.keyboard.press("KeyE"));
    await expectEvent(page, "F: flashlight", "flashlight", () => page.keyboard.press("KeyF"));
    await expectEvent(page, "4 draws a grenade", "switch", () => page.keyboard.press("Digit4"));
    await until(page, `${ME}.drawTimer <= 0`);
    await expectEvent(page, "holding left mouse pulls the pin", "pin", () => page.mouse.down());
    await snap("grenade-held");
    await expectEvent(page, "releasing throws", "throw", () => page.mouse.up());
    const blast = await until(page, `window.__log.some((e) => e.type === "explode" && e.ownerId === __echo.game.localId)`, 30_000);
    console.log(`[live] the HE goes off: ${blast ? "ok" : "MISSING"}`);
    if (!blast) fail("the thrown HE never went off");
    await snap("after-the-blast");
    // Walk (Shift) with D: slower and silent.
    await page.keyboard.down("ShiftLeft");
    await page.keyboard.down("KeyD");
    const walked = await until(page, `${ME}.walking && Math.hypot(${ME}.vx, ${ME}.vy) > 1`);
    await page.keyboard.up("KeyD");
    await page.keyboard.up("ShiftLeft");
    console.log(`[live] Shift walks: ${walked ? "ok" : "MISSING"}`);
    if (!walked) fail("Shift did not walk");
    const viper = (await run(page, `JSON.stringify(__echo.game.sim.state.soldiers.filter((s) => s.isBot).map((s) => ({ n: s.name, mode: s.bot.mode, x: +s.x.toFixed(1), y: +s.y.toFixed(1), shots: s.shotCount })))`)) as string;
    console.log(`[live] bots: ${viper}`);
    if (!(await finiteState(page))) fail("a NaN in the sim state");
    await snap("done");
    const { w: fullW, h: fullH } = viewport();
    await page.setViewportSize({ width: fullW, height: fullH });
  },
  /** A 3 v 3 on Dust Yard at golden hour: the player (god mode) and two bots against three, all AI on. */
  async fight(page, snap) {
    await reopen(page, "bots=2v3&ai=1");
    await warmUp(page);
    await run(page, HOOK);
    await settings(page, { godMode: true, timeOfDay: 18 });
    const roster = (await run(page, `JSON.stringify(__echo.game.sim.state.soldiers.map((s) => s.name + ":" + s.team + ":" + (s.slots[0]?.id ?? "-")))`)) as string;
    console.log(`[fight] roster ${roster}`);
    await run(page, "__echo.teleport(24.5, 16.5)");
    // The player aims at the nearest enemy it can see and fires; otherwise looks east.
    const engage = `(() => {
      const g = __echo.game; const me = g.sim.soldier(g.localId);
      const foes = g.sim.state.soldiers.filter((s) => s.alive && s.team !== me.team && g.visibility.canSee(s.x, s.y));
      foes.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
      const f = foes[0];
      __echo.setAim(f ? f.x : me.x + 8, f ? f.y : me.y);
      return f ? f.name : "";
    })()`;
    const bots = async () =>
      (await run(page, `__echo.game.sim.state.soldiers.filter((s) => s.isBot).map((s) => s.name + ":" + (s.alive ? s.bot.mode : "dead") + " " + s.kills + "/" + s.deaths).join(", ")`)) as string;
    for (let i = 1; i <= 12; i++) {
      const target = (await run(page, engage)) as string;
      if (i === 4 || i === 7) {
        // An HE thrown at the nearest enemy (or east), then a smoke lobbed north into the open yard, where it
        // cuts the player's sight toward the arcade (a full throw east would bounce back off the palm).
        const he = i === 4;
        if (!he) await run(page, "__echo.setAim(24.5, 8)");
        await run(page, "__echo.debugStep(0.05, 60, { slot: 3 })");
        await run(page, `(() => { ${ME}.grenadeKind = "${he ? "he" : "smoke"}"; })()`);
        await run(page, "__echo.debugStep(0.5)");
        await run(page, `__echo.debugStep(0.3, 60, { buttons: __echo.BUTTON.${he ? "Fire" : "Alt"} })`);
        await run(page, "__echo.debugStep(2.0)");
        await run(page, "__echo.debugStep(0.05, 60, { slot: 0 })");
      } else {
        await run(page, `__echo.debugStep(2.5, 60, ${target ? "{ buttons: __echo.BUTTON.Fire }" : "undefined"})`);
      }
      if (i % 2 === 0) {
        // Frame the player and its target together (the following camera leans only part of the way).
        const view = (await run(
          page,
          `(() => { const g = __echo.game; const me = g.sim.soldier(g.localId); const f = g.sim.state.soldiers.find((s) => s.alive && s.name === ${JSON.stringify(target)});
            if (!f) return ""; const d = Math.hypot(f.x - me.x, f.y - me.y);
            return JSON.stringify({ x: (f.x + me.x) / 2, y: (f.y + me.y) / 2, viewHeight: Math.max(15, Math.min(34, d * 0.75 + 5)) }); })()`,
        )) as string;
        if (view) await run(page, `(__echo.camera(${view}), __echo.game.render())`);
        await snap(`t${String(i * 2.5).replace(".", "_")}s${target ? "-at-" + target : ""}`);
        if (view) await run(page, "__echo.camera(null)");
      }
      console.log(`[fight] ${(i * 2.5).toFixed(1)} s: target ${target || "-"}; ${await bots()}`);
      if (i === 8) await sightCheck(page, "with the smoke up");
    }
    await sightCheck(page, "at the end");
    // The whole fight from above, fog of war off.
    await settings(page, { fogOfWar: false });
    await run(page, `__echo.camera({ x: 32, y: 18, viewHeight: 34 })`);
    await run(page, "__echo.debugStep(0.1)");
    await snap("overview-fog-off");
    await run(page, "__echo.camera(null)");
    await settings(page, { fogOfWar: true });
    const c = {
      shots: await count(page, "shot"),
      deaths: await count(page, "death"),
      explode: await count(page, "explode"),
      smoke: await count(page, "smoke"),
      mine: await count(page, "shot", true),
    };
    console.log(`[fight] totals ${JSON.stringify(c)}`);
    if (c.deaths < 2) fail(`only ${c.deaths} deaths in 30 s of 3 v 3`);
    if (c.shots < 20) fail("hardly any shots");
    if (c.explode < 1 || c.smoke < 1) fail("the player's HE or smoke did not go off");
    if (!(await finiteState(page))) fail("a NaN in the sim state");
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
