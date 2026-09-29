/**
 * The smoke track's scenarios (docs/tracks/smoke.md): what smoke hides.
 *
 * - `smoke-veil`: Viper walks into, through and out of a smoke cloud with the
 *   fog of war off, then on (the user's report: "with fog of war off I can
 *   clearly see enemies in the smoke"); a bullet tunnel shows him for a
 *   moment; a teammate and the local player inside the cloud; golden hour,
 *   then night. Each frame logs Viper's name tag (shown, opacity) and fails
 *   the run when a tag shows through the heart of the cloud.
 * - `smoke-perf`: GPU time of the entity and lit-particle passes at 1080p,
 *   soldiers standing in the courtyard with and without a cloud over them,
 *   alternating rounds, medians (docs/tracks/smoke.md has the numbers).
 *
 * Bots are puppets or stand still, so the stills are the same every run.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { arm, FIRE, hold, stepUntil, warmUp } from "./effects-kit";
import { smokeAt } from "./feedback-kit";
import { frameAt, js, put, recruit, stage } from "./signature-kit";
import { SMOKE_LIGHT_SCENARIOS } from "./smoke-lights";
import { SMOKE_LIGHT_PERF_SCENARIOS } from "./smoke-lights-perf";

/** The cloud's heart, on the courtyard sand (Dust Yard), and the frames round it. */
const CLOUD = { x: 29.5, y: 13.5 } as const;
const WIDE: [number, number, number] = [29.5, 13.8, 13];
const CLOSE: [number, number, number] = [30, 13.6, 8];

/** Viper's name tag now: shown at all, and its opacity (1 when the ui never set one). */
async function tagOf(page: Page, id: number): Promise<{ shown: boolean; opacity: number }> {
  return JSON.parse(
    (await run(
      page,
      `(() => { const n = document.querySelector('.nametag[data-id="${id}"]');
        if (!n || n.style.display === "none") return JSON.stringify({ shown: false, opacity: 0 });
        const o = n.style.opacity === "" ? 1 : Number(n.style.opacity);
        return JSON.stringify({ shown: o > 0.01, opacity: o }); })()`,
    )) as string,
  ) as { shown: boolean; opacity: number };
}

/** Viper walks west (a puppet at a walk) until he is at `x`; then a frame. */
async function walkTo(page: Page, id: number, x: number): Promise<void> {
  await run(page, `__echo.game.puppets.set(${id}, { moveX: -0.5, moveY: 0, aimAngle: Math.PI, aimDist: 6 })`);
  await stepUntil(page, `g.sim.soldier(${id}).x <= ${x}`, 8);
  await run(page, `__echo.game.puppets.set(${id}, { moveX: 0, moveY: 0, aimAngle: Math.PI, aimDist: 6 })`);
  await hold(page, 0.05);
}

/** Frames of Viper walking through the cloud (the label says where he is); returns the tag at the heart. */
async function crossing(page: Page, snap: (n: string) => Promise<void>, viper: number, label: string): Promise<void> {
  await put(page, viper, 35.5, 13.6, Math.PI);
  await run(page, `(() => { const c = __echo.game.sim.state.smokes[0]; if (c) { c.age = 5; c.carves.length = 0; } })()`);
  await hold(page, 0.1);
  for (const [x, where] of [
    [34.2, "outside"],
    [33.0, "edge"],
    [32.5, "rim"],
    [32.0, "fringe"],
    [30.8, "inside"],
    [29.6, "heart"],
    [27.4, "far-side"],
    [25.4, "out"],
  ] as const) {
    await walkTo(page, viper, x);
    const tag = await tagOf(page, viper);
    console.log(`[smoke] ${label} ${where}: Viper at ${x}, tag ${js(tag)}`);
    if (where === "heart" && tag.shown) fail(`${label}: Viper's tag shows at the heart of the cloud`);
    if (where === "outside" && label.includes("fog-off") && !tag.shown) fail(`${label}: Viper's tag is hidden outside the cloud`);
    await frameAt(page, snap, `${label}-${where}`, where === "heart" || where === "inside" ? CLOSE : WIDE);
  }
}

export const SMOKE_SCENARIOS: Scenarios = {
  ...SMOKE_LIGHT_SCENARIOS,
  ...SMOKE_LIGHT_PERF_SCENARIOS,
  async "smoke-veil"(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true, fog: false });
    await put(page, me!, 22.5, 13.5, 0);
    await run(page, `__echo.game.sim.soldier(${viper}).hp = 1e5`);
    await run(page, "__echo.setAim(29.5, 13.6)");
    await smokeAt(page, CLOUD.x, CLOUD.y);
    await hold(page, 0.3);
    await warmUp(page);

    // 1. Fog of war off (the user's report), then on.
    await crossing(page, snap, viper!, "a-fog-off");
    await run(page, `(() => { __echo.game.settings.fogOfWar = true; __echo.game.applySettings(); })()`);
    await crossing(page, snap, viper!, "b-fog-on");

    // 2. A bullet tunnel shows him for a moment (fog of war off).
    await run(page, `(() => { __echo.game.settings.fogOfWar = false; __echo.game.applySettings(); })()`);
    await put(page, viper!, CLOUD.x, CLOUD.y + 0.1, Math.PI);
    await run(page, `(() => { __echo.game.sim.soldier(${viper}).hp = 1e5; const c = __echo.game.sim.state.smokes[0]; c.age = 5; c.carves.length = 0; })()`);
    await hold(page, 0.1);
    await frameAt(page, snap, "c-tunnel-0-before", CLOSE);
    await arm(page, "carbine");
    await run(page, `__echo.setAim(${CLOUD.x}, ${CLOUD.y})`);
    await stepUntil(page, "(__echo.ext.effects.stats().events.shot || 0) >= 1", 0.5, { buttons: FIRE });
    await hold(page, 0.05);
    console.log(`[smoke] tunnel open: tag ${js(await tagOf(page, viper!))}`);
    await frameAt(page, snap, "c-tunnel-1-open", CLOSE);
    await frameAt(page, snap, "c-tunnel-1-open-wide", null);
    await hold(page, 0.9);
    await frameAt(page, snap, "c-tunnel-2-closing", CLOSE);
    await hold(page, 1.2);
    console.log(`[smoke] tunnel closed: tag ${js(await tagOf(page, viper!))}`);
    await frameAt(page, snap, "c-tunnel-3-closed", CLOSE);

    // 3. A teammate and the local player inside the cloud.
    const mate = await recruit(page, 0, "Hawk");
    await put(page, mate, CLOUD.x + 0.9, CLOUD.y - 1.2, 0.5);
    await put(page, viper!, CLOUD.x + 1.2, CLOUD.y + 1.0, Math.PI);
    await put(page, me!, CLOUD.x - 0.6, CLOUD.y + 0.2, 0);
    await run(page, `__echo.setAim(${CLOUD.x + 4}, ${CLOUD.y})`);
    await hold(page, 0.2);
    const mateTag = await tagOf(page, mate);
    console.log(`[smoke] teammate in smoke: tag ${js(mateTag)}`);
    if (!mateTag.shown) fail("the teammate's tag is hidden in smoke");
    await frameAt(page, snap, "d-inside-follow", null);
    await frameAt(page, snap, "d-inside-close", CLOSE);

    // 4. Night: Viper at the fringe and at the heart, the player outside.
    await run(page, "__echo.timeOfDay('night')");
    await put(page, me!, 22.5, 13.5, 0);
    await run(page, `__echo.game.sim.removeSoldier(${mate})`);
    await put(page, viper!, 32.2, 13.6, Math.PI);
    await hold(page, 0.2);
    await frameAt(page, snap, "e-night-fringe", WIDE);
    await put(page, viper!, CLOUD.x, CLOUD.y + 0.1, Math.PI);
    await hold(page, 0.2);
    await frameAt(page, snap, "e-night-heart", WIDE);
    const night = await tagOf(page, viper!);
    if (night.shown) fail("night: Viper's tag shows at the heart of the cloud");

    // 5. Viper fires from the heart of the cloud (south, away from the player): his muzzle flash is a
    //    diffuse glow lighting the smoke, not his star; by night, then at golden hour.
    for (const time of ["night", "golden"]) {
      await run(page, `__echo.timeOfDay(${js(time)})`);
      await run(page, `(() => { const s = __echo.game.sim.soldier(${viper}); s.hp = 1e5; s.aim = Math.PI / 2; s.fireCooldown = 0; })()`);
      const shots = (await run(page, "__echo.ext.effects.stats().events.shot || 0")) as number;
      await run(page, `__echo.game.puppets.set(${viper}, { moveX: 0, moveY: 0, aimAngle: Math.PI / 2, aimDist: 8, buttons: ${FIRE} })`);
      await stepUntil(page, `(__echo.ext.effects.stats().events.shot || 0) > ${shots}`, 1);
      await run(page, `__echo.game.puppets.set(${viper}, { moveX: 0, moveY: 0, aimAngle: Math.PI / 2, aimDist: 8 })`);
      await frameAt(page, snap, `f-fires-${time}`, WIDE);
      await hold(page, 0.4);
    }
  },

  /** Quick look at a cloud: the player inside it, Viper at its rim, Hawk by the player; golden hour, noon, night. */
  async "smoke-look"(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true, fog: false });
    const mate = await recruit(page, 0, "Hawk");
    await smokeAt(page, CLOUD.x, CLOUD.y);
    await put(page, me!, CLOUD.x - 0.6, CLOUD.y + 0.2, 0);
    await put(page, mate, CLOUD.x + 1.4, CLOUD.y - 1.3, 0.5);
    await put(page, viper!, CLOUD.x + 2.9, CLOUD.y + 0.3, Math.PI);
    await run(page, `__echo.setAim(${CLOUD.x + 4}, ${CLOUD.y})`);
    await hold(page, 0.3);
    await warmUp(page);
    for (const time of ["golden", "noon", "night"]) {
      await run(page, `__echo.timeOfDay(${js(time)})`);
      await hold(page, 0.1);
      await frameAt(page, snap, `${time}-follow`, null);
      await frameAt(page, snap, `${time}-close`, CLOSE);
    }
    await run(page, "__echo.timeOfDay('golden')");
    await put(page, me!, 22.5, 13.5, 0);
    await hold(page, 0.1);
    await frameAt(page, snap, "golden-outside", WIDE);
  },

  async "smoke-perf"(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true, fog: false });
    const hawk = await recruit(page, 0, "Hawk");
    const cobra = await recruit(page, 1, "Cobra");
    await put(page, me!, 24.5, 13.5, 0);
    await put(page, hawk, 28.8, 12.6, 0.4);
    await put(page, viper!, 30.2, 14.2, Math.PI);
    await put(page, cobra, 31.2, 12.8, Math.PI);
    await run(page, "__echo.setAim(30, 13.5)");
    await hold(page, 0.3);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await run(page, `(() => { const r = __echo.game.renderer; r.renderScale = 1; r.resize(true); __echo.camera({ x: 28, y: 13.5, viewHeight: 15 }); })()`);
    await warmUp(page);
    await run(page, "__echo.ext.perf.settle(6000)");
    const variants: Record<string, string> = {
      "no-smoke": `__echo.game.sim.state.smokes.length = 0`,
      smoke: `(() => { const st = __echo.game.sim.state; st.smokes.length = 0;
        st.smokes.push({ id: 900, x: ${CLOUD.x}, y: ${CLOUD.y}, age: 5, duration: 60, radius: 3.5, carves: [] }); })()`,
    };
    const rounds = Number(process.env.SMOKE_PERF_ROUNDS ?? 3);
    const results: Record<string, Record<string, number[]>> = {};
    for (let r = 0; r < rounds; r++) {
      for (const [name, setup] of Object.entries(variants)) {
        await run(page, setup);
        await run(page, "__echo.game.render()");
        if (r === 0) await snap(`perf-${name}`);
        const b = JSON.parse((await run(page, `__echo.ext.perf.bench(120).then(JSON.stringify)`)) as string) as {
          gpu: { median: number; medians: Record<string, number> } | null;
        };
        if (!b.gpu) {
          fail("no GPU timer queries");
          return;
        }
        const into = (results[name] ??= {});
        (into.total ??= []).push(b.gpu.median);
        for (const [pass, ms] of Object.entries(b.gpu.medians)) (into[pass] ??= []).push(ms);
      }
    }
    const median = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
    for (const [name, passes] of Object.entries(results)) {
      console.log(`[smoke] perf ${name}: ${Object.entries(passes).map(([k, v]) => `${k} ${median(v).toFixed(3)} (${v.map((x) => x.toFixed(3)).join("/")})`).join(" · ")}`);
    }
  },
};
