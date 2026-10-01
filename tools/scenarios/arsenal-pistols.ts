/**
 * The pistols (Phase 3, docs/ROADMAP.md): the nine of client/looks/arsenal/
 * pistols*.ts on Dust Yard's courtyard, in the hands of a row of raiders and
 * a row of task force soldiers aiming east, and on the floor below them
 * (each as a dropped one lies, on its side; the USP-S beside it without its
 * can), at noon, golden hour and night.
 *
 *   models:     stills of the rows (`<time>-play`), each pistol close up in hand and on the floor, and contact sheets
 *               (`pistols-<time>-hand.png`, `pistols-<time>-floor.png` in the shot directory)
 *   fire:       the raiders fire together (the R8 fans): the flashes, their light, the tracers (`<time>-volley`), close
 *               ups of each muzzle (`pistols-<time>-fire.png`), then the brass on the floor and the smoke (`-after`)
 *   revolver:   the R8's hammer drawn back, its fan (frames), its cylinder reload (the empties spilling, the
 *               speedloader), in slow motion
 *   suppressor: the USP-S's can screwed off (frames of the hands), then fired bare beside one still suppressed
 *
 * PISTOLS_TIMES="noon,night" picks the hours, PISTOLS_ONLY="deagle,r8-revolver" the pistols in the rows (the
 * revolver and suppressor phases need theirs), PISTOLS_PHASES="models,fire" the phases.
 */
import type { Page } from "playwright-core";
import { BUTTON } from "../../src/sim/command";
import { fail, run, type Scenario, type Scenarios } from "./common";
import { colX, FIRE_AIM, FLOOR, HAND, lineUp, list, middle, over, PAVED, PISTOLS, puppet, rearm, step } from "./arsenal-pistols-kit";
import { drawn, look, show, studio, type Display } from "./looks-kit";
import { Sheet } from "./looks-sheet";
import { js, stats, tickTime, warmUp } from "./soldier-kit";

type Snap = (name: string) => Promise<void>;
const OUT = (): string => process.argv[3] ?? "/tmp/scrim-shots";

/** Each pistol lying on the sand and on the paving (the USP-S beside it without its can, on both). */
function floorDisplays(items: readonly string[]): Display[] {
  const out: Display[] = [];
  for (const y of [FLOOR, PAVED]) {
    for (const item of items) out.push({ model: item, x: colX(item) + 0.05, y, yaw: 0, lying: true });
    // The USP-S without its can, beside it (along the row: the rows above and below are close).
    if (items.includes("usp-s")) out.push({ model: "usp-s-bare", x: colX("usp-s") + 0.5, y, yaw: 0, lying: true });
  }
  return out;
}

/** In hand and on the floor, at each hour: stills and contact sheets. */
async function models(page: Page, snap: Snap, items: readonly string[], times: readonly string[]): Promise<void> {
  for (const time of times) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    await look(page, colX("p250") + 0.6, 21, 8.5);
    await snap(`${time}-play`);
    const hand = new Sheet(480, 300, 3);
    const floor = new Sheet(480, 300, 3);
    for (const item of items) {
      await over(page, item, (HAND[0] + HAND[1]) / 2, 1.6);
      await snap(`${time}-hand-${item}`);
      const hc = middle(1.6, 1.6 * 1.6, 1.6);
      await hand.cut(page, hc.x, hc.y, hc.w, hc.h);
      await over(page, item, PAVED + 0.12, 0.62, 0.12);
      await snap(`${time}-floor-${item}`);
      const fc = middle(0.62, 0.62 * 1.6, 0.62);
      await floor.cut(page, fc.x, fc.y, fc.w, fc.h);
    }
    await hand.write(`${OUT()}/pistols-${time}-hand.png`);
    await floor.write(`${OUT()}/pistols-${time}-floor.png`);
  }
}

/** Soldiers' buttons pressed for one tick (aimed `aim`), then let go. */
async function tap(page: Page, presses: Record<number, number>, aim = 0): Promise<void> {
  const commands: Record<number, Record<string, number>> = {};
  for (const [id, buttons] of Object.entries(presses)) commands[Number(id)] = { aimAngle: aim, buttons };
  await puppet(page, commands);
  await step(page, await tickTime(page));
  await puppet(page, null);
}

/** The trigger that fires a pistol at once: the R8's fan (Alt: its Fire only draws the hammer back), else Fire. */
const trigger = (item: string): number => (item === "r8-revolver" ? BUTTON.Alt : BUTTON.Fire);

/**
 * Raiders fire north-east: all in one tick, or rippled along the line two a tick (`ripple`: by day nine flashes at
 * once wash the view out) — the still is taken as the last pair fires.
 */
async function volley(page: Page, raiders: readonly number[], items: readonly string[], ripple: boolean): Promise<void> {
  const presses: Record<number, number>[] = [{}];
  items.forEach((item, i) => {
    if (ripple && Object.keys(presses.at(-1)!).length === 2) presses.push({});
    presses.at(-1)![raiders[i]!] = trigger(item);
  });
  for (const p of presses) await tap(page, p, FIRE_AIM);
}

/** The raiders fire at each hour: the volley (rippled by day), each muzzle close up, the brass and smoke after. */
async function fire(page: Page, snap: Snap, rows: readonly (readonly number[])[], items: readonly string[], times: readonly string[]): Promise<void> {
  const raiders = rows[0]!;
  await run(page, `__scrim.slowMotion(0.25)`);
  for (const time of times) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    await rearm(page, rows, items, FIRE_AIM);
    await look(page, colX("p250") + 1.0, HAND[0] - 0.8, 6.5);
    await step(page, 0.6);
    await volley(page, raiders, items, time !== "night");
    await snap(`${time}-volley`);
    const sheet = new Sheet(480, 300, 3);
    for (const [i, item] of items.entries()) {
      await rearm(page, rows, items, FIRE_AIM);
      await step(page, 0.8);
      await look(page, colX(item) + 0.75, HAND[0] - 0.32, 2.0);
      await tap(page, { [raiders[i]!]: trigger(item) }, FIRE_AIM);
      const c = middle(2.0, 2.0 * 1.6, 2.0);
      await sheet.cut(page, c.x, c.y, c.w, c.h);
    }
    await sheet.write(`${OUT()}/pistols-${time}-fire.png`);
    await step(page, 1.6);
    await look(page, colX("p250") + 0.8, (HAND[0] + HAND[1]) / 2, 5);
    await snap(`${time}-after`);
  }
  await run(page, `__scrim.slowMotion(1)`);
}

/** The R8: the hammer back, the fan in frames, then the cylinder reload in frames (slow motion). */
async function revolver(page: Page, snap: Snap, raiders: readonly number[], items: readonly string[]): Promise<void> {
  const i = items.indexOf("r8-revolver");
  if (i < 0) return;
  const id = raiders[i]!;
  await run(page, `__scrim.timeOfDay("golden")`);
  await run(page, `__scrim.slowMotion(0.25)`);
  await over(page, "r8-revolver", HAND[0], 1.3, 0.3);
  await puppet(page, { [id]: { aimAngle: 0, buttons: BUTTON.Fire } });
  await step(page, 0.9);
  await snap("r8-hammer");
  await puppet(page, null);
  await step(page, 2);
  await over(page, "r8-revolver", HAND[0], 3.2, 1.0);
  await puppet(page, { [id]: { aimAngle: 0, buttons: BUTTON.Alt } });
  for (let f = 0; f < 6; f++) {
    await step(page, 0.2);
    await snap(`r8-fan-${f}`);
  }
  await puppet(page, null);
  await step(page, 1);
  await run(page, `(() => { const it = __scrim.held(${id}).instance; it.mag = 0; })()`);
  await over(page, "r8-revolver", HAND[0] + 0.1, 1.4, 0.25);
  await tap(page, { [id]: BUTTON.Reload });
  // 2.3 s of reload in eleven frames (0.21 s of sim each).
  for (let f = 0; f < 11; f++) {
    await step(page, 0.84);
    await snap(`r8-reload-${String(f).padStart(2, "0")}`);
  }
  await run(page, `__scrim.slowMotion(1)`);
}

/** The USP-S: its can screwed off (frames of the hands), then fired bare beside the task force's, still suppressed. */
async function suppressor(page: Page, snap: Snap, rows: readonly (readonly number[])[], items: readonly string[]): Promise<void> {
  const i = items.indexOf("usp-s");
  if (i < 0) return;
  const bare = rows[0]![i]!;
  const kept = rows[1]![i]!;
  await run(page, `__scrim.timeOfDay("night")`);
  await over(page, "usp-s", HAND[0], 1.4, 0.3);
  await tap(page, { [bare]: BUTTON.Alt });
  for (let f = 0; f < 7; f++) {
    await step(page, 0.2);
    await snap(`usp-off-${f}`);
  }
  await step(page, 0.4);
  const mode = (await run(page, `__scrim.held(${bare}).instance.mode`)) as number;
  if (mode !== 1) fail(`the USP-S's can should be off (mode 1), is ${mode}`);
  await run(page, `__scrim.slowMotion(0.25)`);
  await over(page, "usp-s", (HAND[0] + HAND[1]) / 2, 2.4, 0.9);
  await tap(page, { [bare]: BUTTON.Fire, [kept]: BUTTON.Fire });
  await snap("usp-bare-and-suppressed");
  await run(page, `__scrim.slowMotion(1)`);
}

const pistols: Scenario = async (page, snap) => {
  const items = list(process.env.PISTOLS_ONLY, PISTOLS);
  const times = list(process.env.PISTOLS_TIMES, ["noon", "golden", "night"]);
  const phases = list(process.env.PISTOLS_PHASES, ["models", "fire", "revolver", "suppressor"]);
  const ids = await studio(page, "noon");
  // The player stands off to the side (its commands are the controls'); the rows are bots, their commands forced.
  const me = (await run(page, `__scrim.game.localId`)) as number;
  const rows = await lineUp(page, ids.filter((id) => id !== me), items);
  await run(page, `__scrim.teleport(44, 6, ${me})`);
  await show(page, floorDisplays(items));
  await run(page, `__scrim.setAim(60, 6)`);
  await step(page, 0.8);
  await warmUp(page);
  if (phases.includes("models")) await models(page, snap, items, times);
  if (phases.includes("fire")) await fire(page, snap, rows, items, times);
  if (phases.includes("revolver")) {
    await rearm(page, rows, items);
    await revolver(page, snap, rows[0]!, items);
  }
  if (phases.includes("suppressor")) {
    await rearm(page, rows, items);
    await suppressor(page, snap, rows, items);
  }
  if ((await drawn(page, "floor")) !== floorDisplays(items).length) fail("every pistol on the floor should be drawn");
  await stats(page, "arsenal-pistols", items.length * 2);
  await run(page, `__scrim.camera(null)`);
};

export const PISTOLS_SCENARIOS: Scenarios = { "arsenal-pistols": pistols };
