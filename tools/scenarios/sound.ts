/**
 * The guard on the game's sound, in a real browser (src/audio/guard.ts). `sound-guard`, on the live loop:
 *
 * 1. a reference sound is played and metered (src/audio/meter.ts: the buses and the master chain's two ends);
 * 2. with the guard off, a short buffer of infinities is played into the effects' bus (`__scrim.ext.audio.fault`):
 *    the chain must read "not a number" and go on reading it — a compressor never forgets one — and the reference
 *    sound must not come out of it;
 * 3. the guard is let go: it must restart the sound within a second, name the effects' bus, and say so (the notice:
 *    one screenshot);
 * 4. the reference sound must come out again, at the level it had;
 * 5. the same fault into each other bus (the ambience, the reverb, the post bus), the guard on: each healed within a
 *    second and named by its bus;
 * 6. a barrage in a storm — blasts, long guns and thunder on top of each other, more than a firefight gives: the
 *    guard must not fire, and the highest level the chain is handed is printed (what `GUARD.runaway` stands well
 *    clear of).
 *
 * `sound-minute`: the minute the desktop app's sound check plays (desktop/sound-report.ts: every weather with the
 * bots fighting, the roof, the pause, the second match), played here through the same script and judged the same way
 * (desktop/sound-summary.ts) — what proves the script and the meter before an app is started for them. This browser
 * does not have the fault the app's had, so the minute is the clean one whatever the rain's texture. Every weather
 * is drawn once before the minute starts: on this backend the driver finishes a weather's programs at their first
 * frame, for tens of seconds when the GPU is shared with other runs, and the browser's audio stands still with the
 * page — a minute played over such stalls says nothing (run it when the machine is quiet).
 *
 * The guard looks once a frame, so the page is kept small (a tiny viewport: frames are quick whatever else the GPU is
 * busy with), and the time a frame takes is printed beside each restart. Headless Chrome plays into a muted sink; the
 * harness fails the run on any check here, and on any console error (the browser's own word on a filter that was
 * handed what is no number is a warning, and expected).
 */
import type { Page } from "playwright-core";
import type { AudioStats } from "../../src/audio/director";
import { SOUND_WEATHERS, soundReport } from "../../desktop/sound-report";
import { guardLine, soundLines, soundProblems } from "../../desktop/sound-summary";
import { GUARD, type Bus } from "../../src/audio/guard";
import type { MeterPhase, MeterReport } from "../../src/audio/meter";
import { fail, reopenLive, run, type Scenarios } from "./common";

const A = "__scrim.ext.audio";
const json = async <T>(page: Page, js: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${js})`)) as string) as T;
const stats = (page: Page): Promise<AudioStats> => json<AudioStats>(page, `${A}.stats()`);
const report = (page: Page): Promise<MeterReport> => json<MeterReport>(page, `${A}.meter().report()`);
const mark = (page: Page, name: string): Promise<unknown> => run(page, `${A}.meter().mark(${JSON.stringify(name)})`);
const phaseOf = (r: MeterReport, name: string): MeterPhase => r.phases.findLast((p) => p.name === name)!;
const level = (v: number): string => (v >= 1000 ? v.toExponential(1) : v.toFixed(3));
const line = (p: MeterPhase): string =>
  `${p.name.padEnd(10)} ${String(p.readings).padStart(4)} readings | ` +
  (["ambience", "effects", "reverb", "post", "handed", "gave"] as const).map((t) => `${t} pk ${level(p.taps[t].peak)}${p.taps[t].badReadings ? ` NaN×${p.taps[t].badReadings}` : ""}`).join(" | ");

/** The reference: three carbine shots three metres off, half a second apart, and the time for their tails. */
async function reference(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) {
    if ((await run(page, `${A}.play("shot-carbine")`)) !== true) fail("the reference sound did not play");
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(400);
}

/** What became of a fault: how long the restart took and the fault's naming, by the page's own clock (ms; null: not within 4 s), and the longest frame on the way. */
interface Healed {
  readonly ms: number | null;
  readonly named: number | null;
  readonly frame: number;
}

/**
 * Do `action` (page JS) and wait, frame by frame, until the guard has restarted the sound `count` times and named
 * that fault (the reading after the restart).
 */
async function healed(page: Page, action: string, count: number): Promise<Healed> {
  return (await page.evaluate(
    `(async () => {
      const t0 = performance.now();
      const before = ${A}.stats().lastFault?.at ?? -1;
      ${action};
      let last = t0;
      let frame = 0;
      let ms = null;
      for (;;) {
        const s = ${A}.stats();
        const now = performance.now();
        if (ms === null && s.restarts >= ${count}) ms = Math.round(now - t0);
        if (ms !== null && s.lastFault && s.lastFault.at !== before) return { ms, named: Math.round(now - t0), frame: Math.round(frame) };
        if (now - t0 > 4000) return { ms, named: null, frame: Math.round(frame) };
        await new Promise((next) => requestAnimationFrame(next));
        frame = Math.max(frame, performance.now() - last);
        last = performance.now();
      }
    })()`,
  )) as Healed;
}

/**
 * The guard looks once a frame, and reads the taps a fifth of a second apart: a restart is in time within a second,
 * or — on a page whose frames take that long (a GPU shared with other runs) — within the frames it had.
 */
const late = (h: Healed): boolean => h.ms === null || (h.ms > 1000 && h.ms > h.frame + 1000 * GUARD.period + 100);
const took = (h: Healed): string => `restarted in ${h.ms ?? "—"} ms, named after ${h.named ?? "—"} ms (the longest frame on the way: ${h.frame} ms)`;

export const SOUND_SCENARIOS: Scenarios = {
  async "sound-guard"(page, snap) {
    await reopenLive(page, "map=test-yard&bots=0v0&ai=0");
    const size = page.viewportSize() ?? { width: 1280, height: 720 };
    await page.setViewportSize({ width: 320, height: 180 });
    const state = await run(page, `${A}.unlock()`);
    await page.waitForFunction(`${A}.stats().state === 'running'`, null, { timeout: 10_000, polling: 100 }).catch(() => {});
    if ((await stats(page)).state !== "running") return fail(`the audio context did not start (${String(state)})`);
    await page.waitForTimeout(600);
    if ((await run(page, `${A}.meter().start("before")`)) !== true) return fail("the meter did not start");

    // 1. The reference, on a healthy chain.
    await reference(page);

    // 2. The fault, with nobody to heal it.
    await run(page, `${A}.guard(false)`);
    await mark(page, "poisoned");
    if ((await run(page, `${A}.fault("effects")`)) !== true) fail("the fault did not play");
    await page.waitForTimeout(1200);
    await mark(page, "still");
    await reference(page);

    // 3. The guard.
    await mark(page, "healing");
    const first = await healed(page, `${A}.guard(true)`, 1);
    // (The reading after the restart names the fault, and the game says so: the notice, in the page's full size.)
    await page.waitForFunction(`document.querySelector(".k-toast-title") !== null`, null, { timeout: 3000, polling: 50 }).catch(() => {});
    const notice = (await run(page, `document.querySelector(".k-toast-title")?.textContent ?? ""`)) as string;
    await page.setViewportSize(size);
    await snap("notice");
    await page.setViewportSize({ width: 320, height: 180 });

    // 4. The reference again.
    await page.waitForTimeout(400);
    await mark(page, "after");
    await reference(page);
    const said = await stats(page);
    const r = await report(page);
    const [before, poisoned, still, after] = ["before", "poisoned", "still", "after"].map((name) => phaseOf(r, name)) as [MeterPhase, MeterPhase, MeterPhase, MeterPhase];
    for (const p of [before, poisoned, still, phaseOf(r, "healing"), after]) console.log(line(p));
    console.log(`${took(first)}; the fault: ${JSON.stringify(said.fault)}; the notice: "${notice}"`);
    if (before.taps.gave.badReadings > 0 || before.taps.gave.peak < 0.05) fail(`the reference was not heard on a healthy chain (peak ${level(before.taps.gave.peak)})`);
    if (poisoned.taps.gave.badReadings === 0) fail("the chain did not read 'not a number' after the fault");
    if (still.taps.gave.badReadings < still.readings) fail(`the chain recovered by itself (${still.taps.gave.badReadings} of ${still.readings} readings were no number): the fault is not the one the guard is for`);
    if (late(first)) fail(`the guard did not restart the sound in time: ${took(first)}`);
    if (said.restarts !== 1) fail(`${said.restarts} restarts for one fault`);
    if (said.fault?.where !== "effects" || said.fault.kind !== "not a number") fail(`the fault was named ${JSON.stringify(said.fault)}, not the effects' bus`);
    if (notice !== "The sound was restarted") fail(`the notice says "${notice}"`);
    if (after.taps.gave.badReadings > 0 || after.taps.handed.badReadings > 0) fail("the healed chain still carries what is no number");
    const ratio = after.taps.gave.peak / Math.max(before.taps.gave.peak, 1e-9);
    console.log(`the reference: peak ${level(before.taps.gave.peak)} before, ${level(after.taps.gave.peak)} after (×${ratio.toFixed(2)}); rms ${level(before.taps.gave.rms)} and ${level(after.taps.gave.rms)}`);
    if (ratio < 0.8 || ratio > 1.25) fail(`after the restart the reference sounds at ×${ratio.toFixed(2)} of its level`);

    // 5. Every other bus, the guard on.
    let count = 1;
    for (const bus of ["ambience", "reverb", "post"] as const satisfies readonly Bus[]) {
      await page.waitForTimeout(700);
      const h = await healed(page, `${A}.fault("${bus}")`, ++count);
      const s = await stats(page);
      console.log(`a fault on the ${bus} bus: ${took(h)}; named ${s.lastFault?.where}${s.lastFault?.seen ? " (still carried" : " (by what the filters held"}: ${s.lastFault?.points.join(", ") || "nothing"})`);
      if (late(h)) fail(`the guard did not heal a fault on the ${bus} bus in time: ${took(h)}`);
      if (h.named === null || s.lastFault?.where !== bus) fail(`a fault on the ${bus} bus was named ${h.named === null ? "nothing" : s.lastFault?.where}`);
    }

    // 6. A barrage in a storm: the guard stays out of it.
    await page.waitForTimeout(700);
    await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { weather: "storm", weatherIntensity: 1 }); g.applySettings(); __scrim.ext.weather.settle(); })()`);
    await mark(page, "barrage");
    const LOUD = ["he", "blast-rpg-rocket", "satchel-blast", "shot-longshot", "shot-scattergun", "blast-40mm-he", "shot-awp", "flashbang"];
    for (let i = 0; i < 32; i++) {
      await run(page, `(${A}.play("${LOUD[i % LOUD.length]}"), ${A}.play("${LOUD[(i + 3) % LOUD.length]}"), ${i % 4 === 0 ? `__scrim.ext.weather.strike(${120 + i * 9})` : "0"})`);
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(1500);
    const end = await stats(page);
    const barrage = phaseOf(await report(page), "barrage");
    console.log(line(barrage));
    console.log(`the barrage: ${end.cues} cues so far, the chain handed at most ${level(barrage.taps.handed.peak)} (the guard's runaway level: ${GUARD.runaway}), restarts ${end.restarts}`);
    if (end.restarts !== count) fail(`the guard fired ${end.restarts - count} time(s) in a barrage`);
    if (barrage.taps.gave.badReadings > 0 || barrage.taps.handed.badReadings > 0) fail("the chain carried what is no number in a barrage");
    if (barrage.taps.gave.peak > 1) fail(`the chain gave out ${level(barrage.taps.gave.peak)}: over full scale`);
    if (barrage.taps.handed.peak >= GUARD.runaway / 2) fail(`the chain was handed ${level(barrage.taps.handed.peak)} in a barrage: within 6 dB of the guard's runaway level`);
    if (!(barrage.taps.ambience.rms > 0)) fail("no ambience was heard in the storm");
    await run(page, `${A}.meter().stop()`);
  },

  async "sound-minute"(page) {
    await reopenLive(page, "mode=tdm&map=dust-yard&bots=3v3&limit=0&minutes=0");
    await page.setViewportSize({ width: 320, height: 180 });
    // Every weather's first frame (and a strike of lightning's), before the minute is listened to.
    for (const weather of [...SOUND_WEATHERS.map(([w]) => w), "clear"]) {
      await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { weather: "${weather}", weatherIntensity: 1 }); g.applySettings(); __scrim.ext.weather.settle(); ${weather === "storm" ? "__scrim.ext.weather.strike(300);" : ""} })()`);
      const ms = await page.evaluate(() => new Promise<number>((done) => { const t = performance.now(); requestAnimationFrame(() => requestAnimationFrame(() => done(Math.round(performance.now() - t)))); }));
      console.log(`[shot] ${weather}: its first frames took ${ms} ms`);
    }
    const minute = await soundReport((code) => page.evaluate(code).catch(() => null), { oldRain: false });
    for (const note of minute.notes) console.log(`note: ${note}`);
    if (minute.report) console.log(`the page's audio: ${minute.report.rate} Hz, ${minute.report.state}; ${minute.stats?.cues ?? 0} cues played`);
    for (const l of soundLines(minute)) console.log(l);
    if (minute.report) console.log(guardLine(minute.report));
    for (const problem of soundProblems(minute)) fail(problem);
  },
};
