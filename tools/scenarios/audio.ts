/**
 * audio track scenarios (own file). `audio`: unlock the audio context, then
 * fire every gun (and dry-fire), reload each, draw and swing the knife, drop
 * and pick up a weapon, throw each grenade, run on each surface of the map
 * (and walk, which must stay silent), and let a short 2v2 firefight rage
 * round the player — failing the run if any expected sound never played, if
 * walking made a sound, or if the voice budget was exceeded. Each phase logs
 * the audio clock, sources started, the voice budget and how long the page
 * takes to produce its next frame. The harness
 * fails it too on any console error. Headless Chrome plays into a muted sink;
 * `__echo.ext.audio.stats()` tells what was played.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";

interface Stats {
  state: string;
  sources: number;
  time: number;
  played: Record<string, number>;
  voices: number;
  admitted: number;
  stolen: number;
  dropped: number;
  culled: number;
  ambience: boolean;
}

const stats = async (page: Page): Promise<Stats> => JSON.parse((await run(page, "JSON.stringify(__echo.ext.audio.stats())")) as string) as Stats;
const step = (page: Page, seconds: number, command = ""): Promise<unknown> => run(page, `__echo.debugStep(${seconds}, 60${command ? `, ${command}` : ""})`);
const press = (page: Page, button: string): Promise<unknown> => step(page, 0.05, `{ buttons: __echo.BUTTON.${button} }`);
const settings = (page: Page, fields: Record<string, unknown>): Promise<unknown> =>
  run(page, `(() => { Object.assign(__echo.game.settings, ${JSON.stringify(fields)}); __echo.game.applySettings(); })()`);
const me = "__echo.game.sim.soldier(__echo.game.localId)";

/**
 * Let the audio clock catch up. `?manual` steps seconds of sim in a few
 * milliseconds of real time, so the voice budget (which runs on the audio
 * clock, as it must live) sees a whole reload's foley as one instant and drops
 * the next foley sound. Before each first-of-its-kind foley check, wait out the
 * longest foley voice (drop, 0.55 s).
 */
const settle = (page: Page): Promise<void> => page.waitForTimeout(600);

/** How long the page takes to produce the next animation frame (ms, gives up at 5 s): a stuck main thread or compositor shows here. */
const frameLatency = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      new Promise<number>((done) => {
        const t = performance.now();
        requestAnimationFrame(() => done(performance.now() - t));
        setTimeout(() => done(Infinity), 5000);
      }),
  );

async function phase(page: Page, label: string, t0: number): Promise<void> {
  const s = await stats(page);
  console.log(`[${label}] ${((performance.now() - t0) / 1000).toFixed(1)}s real, audio clock ${s.time.toFixed(1)}s, ${s.sources} sources, voices ${s.voices}, admitted ${s.admitted}, stolen ${s.stolen}, dropped ${s.dropped}, next frame in ${(await frameLatency(page)).toFixed(0)} ms`);
  if (s.voices > 56) fail(`voice budget exceeded: ${s.voices}`);
}

const GUNS = [
  { id: "carbine", slot: 0, mag: 30, presses: 1, hold: 0.3, gap: 0.3, reload: 2.9 },
  { id: "scattergun", slot: 0, mag: 7, presses: 3, hold: 0.05, gap: 0.95, reload: 2.4 },
  { id: "longshot", slot: 0, mag: 5, presses: 2, hold: 0.05, gap: 1.6, reload: 3.7 },
  { id: "sidearm", slot: 1, mag: 12, presses: 3, hold: 0.05, gap: 0.3, reload: 2.3 },
] as const;

/** Put `id` in its slot and raise it through a real switch (so `switch` sounds the draw). */
async function equip(page: Page, id: string, slot: number, mag: number): Promise<void> {
  await step(page, 0.05, "{ slot: 2 }");
  await step(page, 0.5);
  await run(page, `(() => { const s = ${me}; s.slots[${slot}] = { id: "${id}", mag: ${mag}, reserve: 90 }; })()`);
  await step(page, 0.05, `{ slot: ${slot} }`);
  await step(page, 1.2);
}

/** Pin, hold, release: a full throw at (x, y) with a grenade of `kind` drawn. */
async function throwGrenade(page: Page, kind: string, x: number, y: number, lob = false): Promise<void> {
  await run(page, `(() => { const s = ${me}; s.activeSlot = 3; s.grenadeKind = "${kind}"; s.drawTimer = 0; s.actionTimer = 0; })()`);
  await run(page, `__echo.setAim(${x}, ${y})`);
  await step(page, 0.35, `{ buttons: __echo.BUTTON.${lob ? "Alt" : "Fire"} }`);
  await step(page, 1 / 60);
}

/** Run (or walk) from a tile centre for `seconds` along (dx, dy). */
async function move(page: Page, x: number, y: number, dx: number, dy: number, seconds: number, walk = false): Promise<void> {
  await run(page, `__echo.teleport(${x}, ${y})`);
  await step(page, seconds, `{ moveX: ${dx}, moveY: ${dy}${walk ? ", buttons: __echo.BUTTON.Walk" : ""} }`);
  await step(page, 0.3);
}

/** A tile of wood floor, if the map has planks (the test yard has none). */
const PLANKS = `(() => { const d = __echo.game.sim.map.data; for (let i = 0; i < d.floor.length; i++) if (d.floor[i] === 4 && d.solid[i] === 0) return [i % d.w, Math.floor(i / d.w)]; return null; })()`;

async function guns(page: Page): Promise<void> {
  await run(page, "__echo.teleport(29.5, 14.5)");
  await run(page, "__echo.setAim(36.5, 14.5)");
  for (const g of GUNS) {
    await equip(page, g.id, g.slot, g.mag);
    for (let i = 0; i < g.presses; i++) {
      await step(page, g.hold, "{ buttons: __echo.BUTTON.Fire }");
      await step(page, g.gap);
    }
    await press(page, "Reload");
    await step(page, g.reload);
  }
  // Dry fire: an empty sidearm clicks (then reloads itself).
  await settle(page);
  await run(page, `${me}.slots[1].mag = 0`);
  await press(page, "Fire");
  await step(page, 2.2);
  // The knife: a slash, then a stab.
  await step(page, 0.05, "{ slot: 2 }");
  await step(page, 0.5);
  await settle(page);
  await press(page, "Fire");
  await step(page, 0.7);
  await press(page, "Alt");
  await step(page, 1.2);
  // Drop the carbine and pick it up again.
  await equip(page, "carbine", 0, 30);
  await settle(page);
  await press(page, "Drop");
  await step(page, 1.3);
  const drop = JSON.parse((await run(page, "JSON.stringify(__echo.game.sim.state.drops.find((d) => !d.fromRack) ?? null)")) as string) as { x: number; y: number } | null;
  if (drop) {
    await run(page, `__echo.teleport(${drop.x - 0.6}, ${drop.y})`);
    await settle(page);
    await press(page, "Use");
    await step(page, 1.2);
  }
}

async function grenades(page: Page): Promise<void> {
  await run(page, "__echo.teleport(21.5, 3.5)");
  await throwGrenade(page, "he", 27, 4.5);
  await step(page, 2.2);
  await throwGrenade(page, "flash", 25.5, 3.5, true);
  await step(page, 1.8);
  const s = await stats(page);
  console.log(`after the flashbang: muffle ${JSON.stringify(await run(page, "__echo.ext.audio.stats().muffle"))}, ringing ${JSON.stringify(await run(page, "__echo.ext.audio.stats().ringing"))}, played ${s.played.tinnitus ?? 0} ringing cue(s)`);
  await run(page, "__echo.teleport(12.5, 6.5)");
  await throwGrenade(page, "smoke", 16, 6.5, true);
  await step(page, 3);
  await run(page, "__echo.setAim(null)");
  // Let the cloud run out before anything else (rendering from inside smoke is slow under SwiftShader).
  await run(page, "__echo.teleport(30.5, 17.5)");
  await step(page, 14);
}

async function surfaces(page: Page): Promise<void> {
  await move(page, 3.5, 2.5, 1, 0, 0.6); // sand
  await move(page, 19.5, 1.5, 0, 1, 0.5); // packed earth
  await move(page, 16.5, 8.5, 1, 0, 0.5); // paving (stone)
  const planks = JSON.parse((await run(page, `JSON.stringify(${PLANKS})`)) as string) as [number, number] | null;
  if (planks) await move(page, planks[0] + 0.5, planks[1] + 0.5, 1, 0, 0.4);
  else {
    // The sim runs far faster than real time here: let the footsteps just played ring out before this one.
    await page.waitForTimeout(400);
    console.log(`no wood floor on this map: step-wood played directly (${await run(page, "__echo.ext.audio.play('step-wood')")})`);
  }
  // Walking is silent.
  const before = (await stats(page)).played["step@sand"] ?? 0;
  await move(page, 3.5, 4.5, 1, 0, 0.9, true);
  const after = (await stats(page)).played["step@sand"] ?? 0;
  if (after !== before) fail(`walking made ${after - before} footstep sound(s)`);
}

export const AUDIO_SCENARIOS: Scenarios = {
  async audio(page, snap) {
    // Written for the M0 test yard (its dummy, rooms and surfaces); Dust Yard is the default map since M1 (lead).
    await reopen(page, "map=test-yard");
    // Sound needs no pixels: a tiny viewport keeps SwiftShader from queueing a backlog of full-size frames
    // (every debugStep renders one; at 1280 × 720 a screenshot after ~50 of them timed out).
    await page.setViewportSize({ width: 320, height: 180 });
    await run(page, "__echo.debugStep(0.05)");
    // AUDIO_SCENARIO_SILENT=1: never unlock (compare frame times with the audio idle).
    const state = process.env.AUDIO_SCENARIO_SILENT ? "left locked" : await run(page, "__echo.ext.audio.unlock()");
    await page.waitForFunction("__echo.ext.audio.stats().state === 'running'", null, { timeout: 10_000, polling: 100 }).catch(() => {});
    const s0 = await stats(page);
    console.log(`audio context: ${state} → ${s0.state}; sounds: ${(await run(page, "__echo.ext.audio.list().length")) as number}`);
    if (s0.state !== "running") fail("the audio context did not start");
    await settings(page, { botsAi: false, godMode: true });

    const t0 = performance.now();
    await phase(page, "start", t0);
    await guns(page);
    await phase(page, "guns", t0);
    await snap("range");
    await surfaces(page);
    await phase(page, "surfaces", t0);
    await grenades(page);
    await phase(page, "grenades", t0);

    // A short 2v2 firefight round the player, bots fighting.
    await run(page, `(() => { const sim = __echo.game.sim; for (let i = 0; i < 2; i++) { sim.addSoldier({ name: "R" + i, team: 0, isBot: true, primary: ["carbine", "scattergun"][i] }); sim.addSoldier({ name: "T" + i, team: 1, isBot: true, primary: ["carbine", "longshot"][i] }); } })()`);
    await settings(page, { botsAi: true, godMode: true });
    let peakVoices = 0;
    for (let i = 0; i < 8; i++) {
      await step(page, 0.75);
      peakVoices = Math.max(peakVoices, (await stats(page)).voices);
    }
    await phase(page, "firefight", t0);

    const s = await stats(page);
    console.log(`played: ${JSON.stringify(s.played)}`);
    console.log(`voices: peak ${peakVoices}, admitted ${s.admitted}, stolen ${s.stolen}, dropped ${s.dropped}; culled ${s.culled}; ambience ${s.ambience}`);
    const expected = [
      "shot:carbine", "shot:scattergun", "shot:longshot", "shot:sidearm", "cycle", "casing", "impact", "dummyHit", "hitMarker",
      "reload", "draw", "dryfire", "melee", "drop", "pickup", "pin", "throw", "bounce", "explode", "debris", "flashbang", "tinnitus",
      "smoke", "step@sand", "step@earth", "step@stone", "step@wood",
    ];
    const missing = expected.filter((k) => !s.played[k]);
    if (missing.length > 0) fail(`never played: ${missing.join(", ")}`);
    if (peakVoices > 56) fail(`voice budget exceeded: ${peakVoices}`);
    if (!s.ambience) fail("the ambience never started");
  },
};
