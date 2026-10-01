/**
 * Fire and gas (ROADMAP Phases 4–5): the Molotov, the gas grenade and the flamethrower, seen.
 *
 *   hand:     three raiders in Dust Yard's courtyard, one each — the Molotov with its rag lit (the pin out), the gas
 *             grenade, the flamethrower with its tanks on the back and its pilot light — at noon, golden hour, night
 *   flight:   a Molotov thrown across the courtyard (its rag burning in the air), the bottle bursting, the pool
 *             catching and spreading; a gas grenade thrown, rolling, venting its jet, the cloud swelling
 *   gas:      the cloud rolling on a stiff wind across the courtyard, at golden hour and night
 *   corridor: on Dust Valley's walled lane: a Molotov's pool against the lane's wall (it stays in the lane), then
 *             the flamethrower poured down the lane at golden hour and at night — the stream lighting the walls, its
 *             patches, soot on the wall at its end —, swept (the hose bending), and a soldier set on fire by it
 *   perf:     the stream's GPU cost at 1920 × 1080, night: pouring against the same view with the stream stopped
 *             (`__scrim.ext.perf.bench`, alternating rounds, medians; FIRE_GAS_PERF_ROUNDS, 5 by default)
 *
 * FIRE_GAS_PARTS="hand,flight" picks the parts (all by default); FIRE_GAS_TIMES the hours of `hand` and `corridor`.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { FIRE, hold, stepUntil, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, put, recruit, stage } from "./signature-kit";
import { js } from "./soldier-kit";

type Snap = (n: string) => Promise<void>;

const parts = (): Set<string> => new Set((process.env.FIRE_GAS_PARTS ?? "hand,flight,gas,corridor,perf").split(","));
const times = (): string[] => (process.env.FIRE_GAS_TIMES ?? "golden,night").split(",");

/**
 * Dust Yard's courtyard: where the three stand (in a row, aiming east), and the open ground east of the paved square
 * (clear of its palm and well) where things are thrown; the gas grenade's lane a row and a half north of it.
 */
const ROW = { x: 27.5, y: 20.2, dx: 1.6 } as const;
const COURT = { x: 46, y: 20.5, gasY: 18.5 } as const;

/** Dust Valley's walled lane (y 39–41, the 2.2 m wall of row 38 north of it): where the thrower stands, and its far end. */
const LANE = { x: 31.4, y: 39.9, far: 40.5 } as const;

/** Put `item` in soldier `id`'s hands (drawn, loaded), at (x, y) aiming `aim`. */
async function wield(page: Page, id: number, item: string, x: number, y: number, aim: number): Promise<void> {
  await put(page, id, x, y, aim, item);
}

/** The three in hand, at the hour set: a close-up each, the row, the flamethrower from nearer. */
async function inHand(page: Page, snap: Snap, time: string, me: number, row: number[]): Promise<void> {
  const items = ["molotov", "gas-grenade", "flamethrower"];
  for (const [i, id] of row.entries()) await wield(page, id, items[i]!, ROW.x + i * ROW.dx, ROW.y, 0);
  await run(page, `__scrim.setAim(${ROW.x + 12}, ${ROW.y})`);
  // The Molotov's pin out: its rag lit (the player holds it; Fire held). The stills are drawn without a tick, so the
  // bottle stays in hand (a tick without Fire would throw it).
  await hold(page, 0.4, { buttons: FIRE });
  await frameAt(page, snap, `${time}-hand-row`, [ROW.x + ROW.dx, ROW.y, 5.5]);
  for (const [i, item] of items.entries()) await frameAt(page, snap, `${time}-hand-${item}`, [ROW.x + i * ROW.dx + 0.3, ROW.y, 2.2]);
  // The pin back (a switch puts it back): the next hour pulls it afresh.
  await hold(page, 0.1, { slot: 0 });
  await hold(page, 1.4);
  void me;
}

async function handPart(page: Page, snap: Snap): Promise<void> {
  const ids = await stage(page, { time: "noon", ai: false, fog: false, god: true });
  await hud(page, false);
  const me = ids[0]!;
  const row = [me, await recruit(page, 0, "Gas"), await recruit(page, 0, "Flame")];
  await warmUp(page);
  for (const time of ["noon", ...times()]) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    await inHand(page, snap, time, me, row);
  }
  for (const id of row.slice(1)) await run(page, `__scrim.game.sim.removeSoldier(${id})`);
}

/** A Molotov thrown across the courtyard: in flight, bursting, the pool catching; then a gas grenade venting. */
async function flightPart(page: Page, snap: Snap): Promise<void> {
  const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: true });
  await hud(page, false);
  await wield(page, me!, "molotov", COURT.x - 7, COURT.y, 0);
  await run(page, `__scrim.setAim(${COURT.x}, ${COURT.y})`);
  await warmUp(page);
  await hold(page, 0.35, { buttons: FIRE });
  await frameAt(page, snap, "flight-molotov-lit", [COURT.x - 6.5, COURT.y, 4]);
  // Let go: it flies (and the rifle comes up, so no next bottle's arc is drawn).
  await hold(page, 0.05);
  await hold(page, 0.15, { slot: 0 });
  await frameAt(page, snap, "flight-molotov-air", [COURT.x - 3.5, COURT.y, 8]);
  await stepUntil(page, `__scrim.ext.areas.list().some((a) => a.def === "fire")`, 2);
  await frameAt(page, snap, "flight-molotov-burst", [COURT.x, COURT.y, 6]);
  await hold(page, 0.12);
  await frameAt(page, snap, "flight-molotov-whoomph", [COURT.x, COURT.y, 6]);
  await hold(page, 1.2);
  await frameAt(page, snap, "flight-molotov-pool", [COURT.x, COURT.y, 7]);
  // The gas grenade: thrown, venting at rest, the cloud swelling.
  await run(page, "__scrim.ext.areas.clear()");
  await wield(page, me!, "gas-grenade", COURT.x - 7, COURT.gasY, 0);
  await run(page, `__scrim.setAim(${COURT.x - 1}, ${COURT.gasY})`);
  await hold(page, 0.3, { buttons: FIRE });
  await hold(page, 0.05);
  await hold(page, 0.2, { slot: 0 });
  await frameAt(page, snap, "flight-gas-air", [COURT.x - 4, COURT.gasY, 8]);
  await stepUntil(page, `__scrim.ext.areas.list().some((a) => a.def === "gas")`, 3);
  const at = JSON.parse((await run(page, `JSON.stringify(__scrim.ext.areas.list().find((a) => a.def === "gas"))`)) as string) as { originX: number; originY: number };
  await hold(page, 0.3);
  await frameAt(page, snap, "flight-gas-vent", [at.originX, at.originY, 4]);
  await hold(page, 1.2);
  await frameAt(page, snap, "flight-gas-venting", [at.originX, at.originY, 7]);
  await hold(page, 2.5);
  await frameAt(page, snap, "flight-gas-cloud", [at.originX + 1, at.originY, 12]);
}

/** A gas cloud rolling on a stiff wind across the courtyard: golden hour, then night. */
async function gasPart(page: Page, snap: Snap): Promise<void> {
  const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: true });
  await hud(page, false);
  await put(page, me!, COURT.x - 9, COURT.y - 4, 0);
  await run(page, `(() => { const r = __scrim.game.sim.rules; r.windX = 3.2; r.windY = 0.6; __scrim.ext.areas.clear(); __scrim.ext.areas.start("gas", ${COURT.x - 4}, ${COURT.y}); })()`);
  await warmUp(page);
  for (const [t, label] of [[1.5, "1"], [3, "2"], [4, "3"]] as const) {
    await hold(page, t);
    await frameAt(page, snap, `gas-wind-golden-${label}`, [COURT.x, COURT.y, 13]);
  }
  await run(page, `(() => { __scrim.timeOfDay("night"); __scrim.ext.areas.clear(); __scrim.ext.areas.start("gas", ${COURT.x - 4}, ${COURT.y}); })()`);
  await hold(page, 4);
  await frameAt(page, snap, "gas-wind-night", [COURT.x, COURT.y, 13]);
  await run(page, `(() => { const r = __scrim.game.sim.rules; r.windX = 0; r.windY = 0; __scrim.ext.areas.clear(); })()`);
}

/** The lane on Dust Valley: a Molotov's pool against its wall, the flamethrower poured down it, a soldier set on fire. */
async function corridorPart(page: Page, snap: Snap): Promise<void> {
  await reopen(page, "map=dust-valley");
  const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: true });
  await hud(page, false);
  await warmUp(page);
  for (const time of times()) {
    await run(page, `(() => { __scrim.timeOfDay(${js(time)}); __scrim.ext.areas.clear(); })()`);
    // A Molotov thrown down the lane, against its wall.
    await wield(page, me!, "molotov", LANE.x, LANE.y, 0);
    await run(page, `__scrim.setAim(${LANE.x + 6}, 38.6)`);
    await hold(page, 0.3, { buttons: FIRE });
    await hold(page, 1.6);
    await frameAt(page, snap, `${time}-lane-molotov`, [LANE.x + 5, 39.5, 9]);
    await run(page, "__scrim.ext.areas.clear()");
    // The flamethrower poured down the lane.
    await wield(page, me!, "flamethrower", LANE.x, LANE.y, 0);
    await run(page, `__scrim.setAim(${LANE.x + 8}, ${LANE.y})`);
    await hold(page, 0.4);
    await frameAt(page, snap, `${time}-lane-pilot`, [LANE.x + 0.5, LANE.y, 2.5]);
    await hold(page, 0.5, { buttons: FIRE });
    await frameAt(page, snap, `${time}-lane-stream`, [LANE.x + 4.5, 39.5, 9]);
    await frameAt(page, snap, `${time}-lane-stream-close`, [LANE.x + 3, LANE.y, 5]);
    await hold(page, 1.2, { buttons: FIRE });
    await frameAt(page, snap, `${time}-lane-stream-long`, [LANE.x + 4.5, 39.5, 9]);
    // Swept across the lane toward the wall: the stream bends like a hose's.
    for (const [k, y] of [[1, 38.3], [2, 41.2]] as const) {
      await run(page, `__scrim.setAim(${LANE.x + 6}, ${y})`);
      await hold(page, 0.12, { buttons: FIRE });
      await frameAt(page, snap, `${time}-lane-sweep-${k}`, [LANE.x + 4, 39.5, 9]);
    }
    // Let go: the tail flies on, the patches burn.
    await hold(page, 0.15);
    await frameAt(page, snap, `${time}-lane-tail`, [LANE.x + 4, 39.5, 9]);
    await hold(page, 1);
    await frameAt(page, snap, `${time}-lane-patches`, [LANE.x + 4.5, 39.5, 9]);
  }
  // A soldier set on fire.
  await run(page, `(() => { __scrim.timeOfDay("night"); __scrim.ext.areas.clear(); })()`);
  const victim = (await run(page, `__scrim.game.sim.addSoldier({ name: "Viper", team: 1, isBot: true, x: ${LANE.x + 5}, y: ${LANE.y} }).id`)) as number;
  await put(page, victim, LANE.x + 5, LANE.y, Math.PI);
  await wield(page, me!, "flamethrower", LANE.x, LANE.y, 0);
  await run(page, `__scrim.setAim(${LANE.x + 5}, ${LANE.y})`);
  await hold(page, 0.5, { buttons: FIRE });
  await hold(page, 0.2);
  await frameAt(page, snap, "night-lane-burning", [LANE.x + 4.5, LANE.y, 5]);
  const burnt = JSON.parse((await run(page, `JSON.stringify((() => { const s = __scrim.game.sim.soldier(${victim}); return { hp: s.hp, status: s.status.map((i) => i.id + " " + i.amount.toFixed(2)) }; })())`)) as string) as { hp: number; status: string[] };
  console.log(`[fire-gas] Viper in the stream: hp ${burnt.hp}, statuses ${burnt.status.join(", ")}`);
  if (!burnt.status.some((s) => s.startsWith("burning"))) fail("the soldier in the stream did not burn");
  await run(page, `__scrim.game.sim.removeSoldier(${victim})`);
}

/** The stream's GPU cost at 1080p, night: pouring against the same view with it stopped. */
async function perfPart(page: Page, snap: Snap): Promise<void> {
  await reopen(page, "map=dust-valley");
  const [me] = await stage(page, { time: "night", ai: false, fog: false, god: true });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await run(page, `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); document.getElementById("ui").style.visibility = "hidden"; })()`);
  await wield(page, me!, "flamethrower", LANE.x, LANE.y, 0);
  await run(page, `(() => { __scrim.setAim(${LANE.x + 8}, ${LANE.y}); __scrim.camera(${js({ x: LANE.x + 4, y: LANE.y, viewHeight: 15 })}); __scrim.game.sim.dispatch({ type: "setRules", rules: { infiniteAmmo: true } }); })()`);
  await hold(page, 0.6, { buttons: FIRE });
  await snap("perf-stream");
  await run(page, "__scrim.ext.perf.settle(6000)");
  const rounds = Number(process.env.FIRE_GAS_PERF_ROUNDS ?? 5);
  const results: Record<string, Record<string, number[]>> = {};
  for (let r = 0; r < rounds; r++) {
    for (const on of [false, true]) {
      await run(page, "__scrim.ext.areas.clear()");
      // Pouring (forced Fire, the stream's blobs in the air), or its tail flown out and gone.
      await run(page, `__scrim.game.forced = ${on ? js({ buttons: FIRE }) : "null"}`);
      await hold(page, on ? 0.8 : 1.5, on ? { buttons: FIRE } : null);
      await run(page, "__scrim.ext.areas.clear()");
      const b = JSON.parse((await run(page, "__scrim.ext.perf.bench(120).then(JSON.stringify)")) as string) as { gpu: { median: number; medians: Record<string, number> } | null };
      await run(page, "__scrim.game.forced = null");
      if (!b.gpu) {
        fail("no GPU timer queries");
        return;
      }
      const into = (results[on ? "stream" : "none"] ??= {});
      (into.total ??= []).push(b.gpu.median);
      for (const [pass, ms] of Object.entries(b.gpu.medians)) (into[pass] ??= []).push(ms);
    }
  }
  const median = (v: number[]): number => [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)]!;
  const none = results.none!;
  for (const [name, passes] of Object.entries(results)) {
    const cells = Object.entries(passes).map(([k, v]) => `${k} ${median(v).toFixed(3)}${name === "none" ? "" : ` (+${median(v.map((x, i) => x - (none[k]?.[i] ?? x))).toFixed(3)})`}`);
    console.log(`[fire-gas-perf] ${name}: ${cells.join(" · ")}`);
  }
  const stats = await run(page, "JSON.stringify(__scrim.ext.streams.stats())");
  console.log(`[fire-gas-perf] streams: ${stats}`);
}

export const FIRE_GAS_SCENARIOS: Scenarios = {
  async "fire-gas"(page, snap) {
    const want = parts();
    if (want.has("hand")) await handPart(page, snap);
    if (want.has("flight")) await flightPart(page, snap);
    if (want.has("gas")) await gasPart(page, snap);
    if (want.has("corridor")) await corridorPart(page, snap);
    if (want.has("perf")) await perfPart(page, snap);
  },
};
