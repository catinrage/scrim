/**
 * Smoke vs lights, the cost (docs/tracks/smoke-lights.md): GPU time per pass
 * at 1920×1080 by night in Dust Yard's courtyard under the arcade's lanterns,
 * four soldiers with their flashlights on (two aimed into where the cloud
 * stands), the floodlight reaching in — with no smoke, with a cloud, and with
 * a cloud carved by eight bullet tunnels and a blast. Alternating rounds,
 * medians (`__echo.ext.perf.bench`, GPU timer queries). Each variant is
 * benched with the light through smoke on and off (`FrameBuilder.smokeLights`
 * false: no light is marked as crossing smoke, the rendering before the
 * round), alternately in one session, so a GPU shared with other runs slows
 * both alike. Self-contained (the common helpers only): it also runs on a
 * build without the smoke rows (where on and off are the same).
 *
 *   SMOKE_LIGHTS_PERF_ROUNDS  rounds per variant (default 5)
 */
import { fail, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { put, recruit, stage } from "./signature-kit";

const CLOUD = { x: 29, y: 11.5 } as const;

/** Eight bullet tunnels through the cloud (fresh) and a blast's hole at its edge. */
const CARVES = [
  ...[-2.4, -1.6, -0.8, 0, 0.8, 1.6, 2.2].map((dy, i) => ({ ax: CLOUD.x - 3.5, ay: CLOUD.y + dy, bx: CLOUD.x + 3.5, by: CLOUD.y + dy * 0.6, radius: 0.45, at: 4.9 - i * 0.1, refill: 1.75 })),
  { ax: CLOUD.x + 0.5, ay: CLOUD.y - 3.2, bx: CLOUD.x - 0.5, by: CLOUD.y + 3.2, radius: 0.45, at: 4.95, refill: 1.75 },
  { ax: CLOUD.x + 3, ay: CLOUD.y + 3, bx: CLOUD.x + 3, by: CLOUD.y + 3, radius: 2.5, at: 4.5, refill: 3 },
];

const cloud = (carves: unknown[]): string =>
  `(() => { const st = __echo.game.sim.state; st.smokes.length = 0;
    st.smokes.push({ id: 9100, x: ${CLOUD.x}, y: ${CLOUD.y}, originX: ${CLOUD.x}, originY: ${CLOUD.y}, age: 5, duration: 600, radius: 3.5, carves: ${JSON.stringify(carves)} }); })()`;

export const SMOKE_LIGHT_PERF_SCENARIOS: Scenarios = {
  async "smoke-lights-perf"(page, snap) {
    const [me, viper] = await stage(page, { time: "night", keepBots: 1, ai: false, god: true, fog: false });
    const hawk = await recruit(page, 0, "Hawk");
    const cobra = await recruit(page, 1, "Cobra");
    await put(page, me!, CLOUD.x - 6.5, CLOUD.y, 0);
    await put(page, hawk, CLOUD.x - 4.5, CLOUD.y + 4, -0.6);
    await put(page, viper!, CLOUD.x + 6.5, CLOUD.y - 0.5, Math.PI);
    await put(page, cobra, CLOUD.x + 5, CLOUD.y + 4.5, Math.PI + 0.5);
    await run(page, `(() => { for (const s of __echo.game.sim.state.soldiers) { s.flashlight = true; s.hp = 1e5; } __echo.setAim(${CLOUD.x + 6}, ${CLOUD.y}); })()`);
    await hold(page, 0.3);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await run(page, `(() => { const r = __echo.game.renderer; r.renderScale = 1; r.resize(true); __echo.camera({ x: ${CLOUD.x}, y: ${CLOUD.y - 1.5}, viewHeight: 15 }); document.getElementById("ui").style.visibility = "hidden"; })()`);
    await warmUp(page);
    const variants: Record<string, string> = {
      "no-smoke": "__echo.game.sim.state.smokes.length = 0",
      cloud: cloud([]),
      "cloud-carved": cloud(CARVES),
    };
    for (const [name, setup] of Object.entries(variants)) {
      await run(page, setup);
      await run(page, "__echo.game.render()");
      await snap(name);
    }
    await run(page, "__echo.ext.perf.settle(6000)");
    const rounds = Number(process.env.SMOKE_LIGHTS_PERF_ROUNDS ?? 5);
    const results: Record<string, Record<string, number[]>> = {};
    const runs = Object.entries(variants).flatMap(([name, setup]) => [
      [name, setup, true],
      [`${name} (off)`, setup, false],
    ] as const);
    for (let r = 0; r < rounds; r++) {
      for (const [name, setup, on] of runs) {
        await run(page, setup);
        await run(page, `__echo.game.builder.smokeLights = ${on}`);
        const lights = JSON.parse((await run(page, `(() => { __echo.game.render(); const l = __echo.game.builder.lightViews; return JSON.stringify([l.length, l.filter((v) => v.smokeMask).length]); })()`)) as string) as [number, number];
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
        if (r === 0) console.log(`[smoke-lights-perf] ${name}: ${lights[0]} lights, ${lights[1]} crossing smoke`);
        await run(page, "__echo.game.builder.smokeLights = true");
      }
    }
    const median = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
    for (const [name, passes] of Object.entries(results)) {
      console.log(`[smoke-lights-perf] ${name}: ${Object.entries(passes).map(([k, v]) => `${k} ${median(v).toFixed(3)}`).join(" · ")}`);
    }
    // What the light through smoke adds, pass by pass: the median of each round's on − off.
    for (const name of Object.keys(variants)) {
      const on = results[name]!;
      const off = results[`${name} (off)`]!;
      const delta = Object.keys(on).map((k) => `${k} ${median(on[k]!.map((v, i) => v - off[k]![i]!)).toFixed(3)}`);
      console.log(`[smoke-lights-perf] ${name}, added: ${delta.join(" · ")}`);
    }
  },
};
