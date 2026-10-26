/**
 * The commander's view (base war: src/client/commander/) over Old Town, the stand-in battle playing
 * (`?commander=demo`): `commander` — five stills down the one zoom, and the bars at work.
 *
 *   high:    the whole map — the veil, both bases, the lanes' flows, the pads, squads as icons, the fights
 *   mid:     a fight on a lane from the middle height — the squads ringed in their colours, the bodies fading in
 *   close:   the same fight at Scrim's own height — the units as Scrim's soldiers
 *   card:    a spawner picked in the west base — its card: tier, unit, lane, the two branches waiting on age II
 *   placing: a Barracks held over the west base's ground — its ghost and its footprint, the grid
 *
 * `commander-live` — the same view over a real base-war match (`?mode=basewar`, its bot commander playing the east):
 *
 *   high:  ninety seconds in — both sides' squads on their lanes, the flags, the pads, a Barracks of ours going up
 *   close: an enemy squad on its lane at Scrim's own height — the units as Scrim's soldiers
 *   placing: the real Barracks held over our base's ground — its ghost, its footprint, the grid
 *
 * `commander-sound` — what that match sounds like (audio/crowd.ts; no stills but one): the fight heard from over the
 * whole map and from Scrim's own height over it — guns and deaths played, not one hit marker's tick for what the
 * units did, the voice budget kept. Fails the run otherwise.
 */
import { fail, run, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

/** The point between the nearest two units of the two sides (a fight), left in `window.__near`. */
const NEAR = `(() => { const s = __scrim.ext.commander.read(); let best = [104, 60], bd = 1e9; for (const a of s.units) for (const b of s.units) { if (a.team === b.team) continue; const d = Math.hypot(a.x - b.x, a.y - b.y); if (d < bd) { bd = d; best = [(a.x + b.x) / 2, (a.y + b.y) / 2]; } } window.__near = best; return best; })()`;

interface Heard {
  played: Record<string, number>;
  voices: number;
  culled: number;
}
const heard = async (page: Parameters<Scenarios[string]>[0]): Promise<Heard> => JSON.parse((await run(page, "JSON.stringify(__scrim.ext.audio.stats())")) as string) as Heard;
/** What was played between `a` and `b`, by name. */
const playedBetween = (a: Heard, b: Heard, name: string): number => (b.played[name] ?? 0) - (a.played[name] ?? 0);

const look = (x: string | number, y: string | number, h: number): string => `__scrim.ext.commander.look(${x}, ${y}, ${h})`;

export const COMMANDER_SCENARIOS: Scenarios = {
  async commander(page, snap) {
    await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: false }); g.applySettings(); })(); __scrim.timeOfDay(15.5); __scrim.ext.commander.fastForward(50); __scrim.debugStep(2)`);
    await run(page, `${look(104, 60, 200)}; __scrim.debugStep(1.5)`);
    await snap("high");
    await run(page, NEAR);
    await run(page, `${look("__near[0]", "__near[1]", 42)}; __scrim.debugStep(0.6)`);
    await snap("mid");
    await run(page, `${look("__near[0]", "__near[1]", 15)}; __scrim.debugStep(0.6)`);
    await snap("close");
    await run(page, `(() => { const b = __scrim.ext.commander.read().buildings.find((b) => b.team === 0 && !b.hq); ${look("b.x + 8", "b.y", 46)}; __scrim.debugStep(0.3); __scrim.ext.commander.pick(b.id); __scrim.debugStep(0.5); })()`);
    await snap("card");
    await run(page, `${look(30, 60, 40)}; __scrim.ext.commander.pick(null); __scrim.debugStep(0.3); __scrim.ext.commander.place(${js("demo-barracks")}, 26, 52); __scrim.debugStep(0.5)`);
    await snap("placing");
  },

  async "commander-live"(page, snap) {
    await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: false }); g.applySettings(); })(); __scrim.timeOfDay(15.5); __scrim.debugStep(1)`);
    await run(page, `__scrim.ext.commander.order({ order: "build", args: [${js("barracks")}, 28, 43, 0, 1] })`);
    await run(page, `__scrim.debugStep(90, 20)`);
    await run(page, `${look(104, 60, 200)}; __scrim.debugStep(1.5)`);
    await snap("high");
    await run(page, `(() => { const u = __scrim.ext.commander.read().units.find((u) => u.team === 1); window.__near = u ? [u.x, u.y] : [104, 60]; })()`);
    await run(page, `${look("__near[0]", "__near[1]", 15)}; __scrim.debugStep(2.5)`);
    await snap("close");
    await run(page, `${look(30, 64, 40)}; __scrim.debugStep(0.6); __scrim.ext.commander.place(${js("barracks")}, 24, 70); __scrim.debugStep(0.5)`);
    await snap("placing");
  },

  /** Possession: a rifleman of the player's taken (the dive, then the soldier among its squad), given back (the rise). */
  async "commander-possess"(page, snap) {
    await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: false }); g.applySettings(); })(); __scrim.timeOfDay(15.5); __scrim.debugStep(1)`);
    await run(page, `__scrim.ext.commander.order({ order: "build", args: [${js("barracks")}, 28, 43, 0, 1] })`);
    await run(page, `__scrim.debugStep(60, 20)`);
    await run(page, `(() => { const c = __scrim.ext.commander; const s = c.read(); const u = s.units.filter((u) => u.team === s.side && u.def === ${js("rifleman")}).sort((a, b) => b.x - a.x)[0]; window.__took = u ? u.id : -1; if (u) { ${look("u.x", "u.y", 40)}; } })()`);
    await run(page, `__scrim.debugStep(0.5); __scrim.ext.commander.pickUnit(window.__took); __scrim.debugStep(0.3)`);
    await snap("unit-card");
    await run(page, `__scrim.ext.commander.take(window.__took); __scrim.debugStep(0.25)`);
    await snap("diving");
    await run(page, `__scrim.debugStep(2.5)`);
    await snap("riding");
    await run(page, `__scrim.ext.commander.release(); __scrim.debugStep(0.35)`);
    await snap("rising");
    await run(page, `__scrim.debugStep(2)`);
    await snap("back");
  },

  async "commander-sound"(page, snap) {
    await run(page, "__scrim.ext.audio.unlock()");
    await page.waitForFunction("__scrim.ext.audio.stats().state === 'running'", null, { timeout: 10_000, polling: 100 }).catch(() => {});
    await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: false }); g.applySettings(); })(); __scrim.debugStep(1)`);
    await run(page, `__scrim.debugStep(90, 20)`);
    await run(page, NEAR);
    // Each height a few seconds, in steps the audio clock keeps up with (the voice budget runs on it, as it must live).
    for (const [label, h] of [["high", 200], ["mid", 60], ["close", 15]] as const) {
      await run(page, `${look("__near[0]", "__near[1]", h)}; __scrim.debugStep(0.5)`);
      const a = await heard(page);
      let peak = 0;
      for (let i = 0; i < 12; i++) {
        await run(page, "__scrim.debugStep(0.25, 15)");
        await page.waitForTimeout(250);
        peak = Math.max(peak, (await heard(page)).voices);
      }
      const b = await heard(page);
      const shots = playedBetween(a, b, "shot");
      const markers = playedBetween(a, b, "hitMarker");
      console.log(`[${label}] ${h} m view: shots ${shots}, impacts ${playedBetween(a, b, "impact")}, body hits ${playedBetween(a, b, "bodyHit")}, deaths ${playedBetween(a, b, "death")}, launches ${playedBetween(a, b, "launch")}, blasts ${playedBetween(a, b, "explode")}, hit markers ${markers}, thinned or out of earshot ${b.culled - a.culled}, peak voices ${peak}`);
      if (markers > 0) fail(`${label}: ${markers} hit marker ticks for the units' blows`);
      if (shots === 0) fail(`${label}: the fight under the view was not heard`);
      if (peak > 56) fail(`${label}: voice budget exceeded (${peak})`);
      if (label === "high") await snap("high");
    }
  },
};
