/**
 * Phase 4's blades and shield (`melee`): the machete, the chainsaw and the riot shield on Dust Yard at noon, golden
 * hour and night —
 *
 *   hand:      three raiders on the paved square, one each (the shield up with a P2000), close up and at play zoom
 *   floor:     the three lying on the paving (the shield on its back)
 *   machete:   the player's slash through two foes — its trail a frame at a time, the blood —, then the chop: the
 *              arm up in its wind-up, the blow
 *   chainsaw:  idling (exhaust), revved (the chain running, the shake), biting a wall (sparks), in a foe (the spray),
 *              and refuelled from its gas can (the can over the cap, the starter cord)
 *   shield:    a shield raider taking the player's fire — sparks off the plate, the splats and cracks it keeps —, a
 *              close-up of the marked plate, the player's own shield up and its bash into a foe, the plate shattering
 *
 * Stills `<time>-<part>-…`. MELEE_TIMES="noon,night" picks the hours, MELEE_PARTS="hand,shield" the parts.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenario, type Scenarios } from "./common";
import { hud, look, show, studio } from "./looks-kit";
import { js, recruit, warmUp } from "./soldier-kit";

const FIRE = 1;
const ALT = 2;
const GADGET = 1 << 12;
/** The paved square: the raiders' row and where the three lie. */
const ROW = { y: 20.2, x: [28.0, 29.7, 31.6] } as const;
const FLOOR = { y: 22.1, x: [28.0, 29.7, 31.9] } as const;
/** Open courtyard sand (the player's stand), the east wall's face on its row (x 38). */
const YARD = { x: 24.5, y: 13.5 } as const;
const WALL = { x: 37.45, y: 13.5 } as const;

/** Soldier `id` at (x, y) facing `aim` with `item` in hand, drawn, loaded; `shield`: the riot shield given first. */
async function kit(page: Page, id: number, item: string, x: number, y: number, aim: number, shield = false): Promise<void> {
  await run(
    page,
    `(() => {
      const sim = __echo.game.sim;
      const s = sim.soldier(${id});
      if (${shield}) sim.give(${id}, "riot-shield");
      __echo.arm(${js(item)}, { reserve: 90 }, ${id});
      s.aim = ${aim};
      s.hp = 100;
      __echo.teleport(${x}, ${y}, ${id});
      if (sim.setSkin) sim.setSkin(${id}, 0);
    })()`,
  );
}

/** Take the riot shield off soldier `id` (it keeps what else it carries). */
const unshield = (page: Page, id: number): Promise<unknown> => run(page, `(() => { const s = __echo.game.sim.soldier(${id}); s.items = s.items.filter((it) => it.def !== "riot-shield"); })()`);

/** Step `seconds` with the player's command (buttons held), then draw. */
const step = (page: Page, seconds: number, buttons = 0): Promise<unknown> => run(page, `__echo.debugStep(${seconds}, 60, ${js({ buttons })})`);

/** One tick's press of `buttons`, then let go. */
const tap = (page: Page, buttons: number): Promise<unknown> => step(page, 0.03, buttons);

/** Everyone's health back (the foes take real blows). */
const heal = (page: Page): Promise<unknown> => run(page, `__echo.game.sim.state.soldiers.forEach((s) => { s.hp = 100; s.status.length = 0; })`);

/** The hand and floor stills at the hour set. */
async function handAndFloor(page: Page, snap: (n: string) => Promise<void>, time: string, row: number[]): Promise<void> {
  await look(page, 29.8, 21, 6.5);
  await snap(`${time}-play`);
  const items = ["machete", "chainsaw", "shield"];
  for (const [i, x] of ROW.x.entries()) {
    await look(page, x + 0.35, ROW.y, 1.9);
    await snap(`${time}-hand-${items[i]}`);
  }
  for (const [i, x] of FLOOR.x.entries()) {
    await look(page, x + (i === 2 ? -0.1 : 0.2), FLOOR.y, i === 2 ? 1.9 : 1.4);
    await snap(`${time}-floor-${items[i]}`);
  }
  if (row.length < 3) fail("three raiders for the row");
}

/** The machete: a slash through two foes, a frame at a time (its trail), then the chop's wind-up and blow. */
async function machete(page: Page, snap: (n: string) => Promise<void>, time: string, me: number, foes: number[]): Promise<void> {
  for (const f of foes) await unshield(page, f);
  await kit(page, me, "machete", YARD.x, YARD.y, 0);
  await kit(page, foes[0]!, "knife", YARD.x + 1.15, YARD.y - 0.45, Math.PI);
  await kit(page, foes[1]!, "knife", YARD.x + 1.2, YARD.y + 0.5, Math.PI);
  await run(page, `__echo.setAim(${YARD.x + 6}, ${YARD.y})`);
  await step(page, 0.4);
  await run(page, `__echo.camera(${js({ x: YARD.x + 0.6, y: YARD.y, viewHeight: 3.2 })})`);
  await tap(page, FIRE);
  for (const [k, dt] of [0.04, 0.05, 0.06].entries()) {
    await step(page, dt);
    await snap(`${time}-machete-slash-${k}`);
  }
  await step(page, 0.8);
  await heal(page);
  await tap(page, ALT);
  await step(page, 0.2);
  await snap(`${time}-machete-windup`);
  await step(page, 0.13);
  await snap(`${time}-machete-chop`);
  await step(page, 0.12);
  await snap(`${time}-machete-chop-after`);
  await step(page, 1);
  await heal(page);
}

/** The chainsaw: idling, revved, biting the wall, in a foe, and refuelled. */
async function chainsaw(page: Page, snap: (n: string) => Promise<void>, time: string, me: number, foes: number[]): Promise<void> {
  for (const f of foes) await unshield(page, f);
  // Clear of everyone: idling, then revved in the air.
  await run(page, `__echo.teleport(12, 26, ${foes[0]!}); __echo.teleport(13, 26, ${foes[1]!})`);
  await kit(page, me, "chainsaw", YARD.x, YARD.y, 0);
  await run(page, `__echo.setAim(${YARD.x + 6}, ${YARD.y})`);
  await step(page, 1.2);
  await run(page, `__echo.camera(${js({ x: YARD.x + 0.45, y: YARD.y, viewHeight: 2.6 })})`);
  await snap(`${time}-chainsaw-idle`);
  await step(page, 0.6, FIRE);
  await snap(`${time}-chainsaw-revved`);
  // Biting the east wall.
  await kit(page, me, "chainsaw", WALL.x, WALL.y, 0);
  await run(page, `__echo.setAim(${WALL.x + 6}, ${WALL.y})`);
  await run(page, `__echo.camera(${js({ x: WALL.x + 0.2, y: WALL.y, viewHeight: 2.6 })})`);
  await step(page, 0.7, FIRE);
  await snap(`${time}-chainsaw-wall`);
  await step(page, 0.05, FIRE);
  await snap(`${time}-chainsaw-wall-2`);
  await step(page, 1.2);
  // Into a foe.
  await kit(page, me, "chainsaw", YARD.x, YARD.y, 0);
  await kit(page, foes[0]!, "knife", YARD.x + 1.05, YARD.y, Math.PI);
  await run(page, `__echo.setAim(${YARD.x + 6}, ${YARD.y})`);
  await run(page, `__echo.camera(${js({ x: YARD.x + 0.55, y: YARD.y, viewHeight: 2.6 })})`);
  await step(page, 0.5, FIRE);
  await snap(`${time}-chainsaw-cut`);
  await step(page, 0.12, FIRE);
  await snap(`${time}-chainsaw-cut-2`);
  await step(page, 1.2);
  await heal(page);
  // Refuelled: an empty tank, a pull (it sputters and refuels), the can over the cap, the starter cord.
  await run(page, `__echo.teleport(12, 26, ${foes[0]!})`);
  await run(page, `(() => { const it = __echo.held().instance; it.mag = 0; })()`);
  await tap(page, FIRE);
  await step(page, 0.8);
  await snap(`${time}-chainsaw-refuel-can`);
  await step(page, 0.7);
  await snap(`${time}-chainsaw-refuel-pour`);
  console.log(`[melee] refuel: ${(await run(page, `JSON.stringify(__echo.ext.meleeFx.stats())`)) as string}`);
  await step(page, 1.3);
  await snap(`${time}-chainsaw-refuel-cord`);
  await step(page, 1);
  const mag = (await run(page, `__echo.held().instance.mag`)) as number;
  if (mag <= 0) fail(`${time}: the chainsaw should be refuelled (tank ${mag})`);
}

/** The shield: a raider behind one takes the player's fire, its marks close up; the player's own and its bash; the break. */
async function shield(page: Page, snap: (n: string) => Promise<void>, time: string, me: number, foes: number[]): Promise<void> {
  const bearer = foes[0]!;
  await kit(page, bearer, "p2000", YARD.x + 6, YARD.y, Math.PI, true);
  await run(page, `__echo.teleport(12, 26, ${foes[1]!})`);
  await kit(page, me, "carbine", YARD.x, YARD.y, 0);
  await run(page, `__echo.setAim(${YARD.x + 6}, ${YARD.y})`);
  await step(page, 0.5);
  await run(page, `__echo.camera(${js({ x: YARD.x + 4.2, y: YARD.y, viewHeight: 3.6 })})`);
  await snap(`${time}-shield-up`);
  await tap(page, FIRE);
  await step(page, 0.02);
  await snap(`${time}-shield-hit`);
  await step(page, 0.7, FIRE);
  await step(page, 0.04);
  await snap(`${time}-shield-burst`);
  await step(page, 0.6);
  await run(page, `__echo.camera(${js({ x: YARD.x + 5.55, y: YARD.y, viewHeight: 1.6 })})`);
  await step(page, 0.05);
  await snap(`${time}-shield-marks`);
  const hp = (await run(page, `(() => { const it = __echo.game.sim.soldier(${bearer}).items.find((i) => i.def === "riot-shield"); return it ? it.mag : -1; })()`)) as number;
  if (hp < 0 || hp >= 650) fail(`${time}: the shield should have taken rounds (hp ${hp})`);
  // The player's own shield and its bash into a foe.
  await kit(page, me, "p2000", YARD.x, YARD.y, 0, true);
  await kit(page, foes[1]!, "knife", YARD.x + 1.15, YARD.y, Math.PI);
  await run(page, `__echo.camera(${js({ x: YARD.x + 0.5, y: YARD.y, viewHeight: 2.8 })})`);
  await step(page, 0.6);
  await snap(`${time}-shield-mine`);
  await tap(page, GADGET);
  await step(page, 0.07);
  await snap(`${time}-shield-bash`);
  await step(page, 0.25);
  await snap(`${time}-shield-bash-after`);
  await unshield(page, me);
  // Shot to pieces: a shotgun at close range until it breaks (the bashed foe out of the way).
  await run(page, `__echo.teleport(13, 26, ${foes[1]!})`);
  await kit(page, bearer, "p2000", YARD.x + 3, YARD.y, Math.PI, true);
  await kit(page, me, "xm1014", YARD.x, YARD.y, 0);
  await run(page, `__echo.setAim(${YARD.x + 3}, ${YARD.y})`);
  await run(page, `__echo.camera(${js({ x: YARD.x + 2.4, y: YARD.y, viewHeight: 3.2 })})`);
  let broke = false;
  // The XM1014 cycles in 0.35 s: a shell a press, its seven and a reload's worth.
  for (let i = 0; i < 20 && !broke; i++) {
    await tap(page, FIRE);
    await step(page, 0.4);
    broke = (await run(page, `!__echo.game.sim.soldier(${bearer}).items.some((i) => i.def === "riot-shield")`)) as boolean;
    if (broke) await snap(`${time}-shield-broken`);
  }
  if (!broke) fail(`${time}: the shield should break under a shotgun`);
  await heal(page);
}

const melee: Scenario = async (page, snap) => {
  const times = (process.env.MELEE_TIMES ?? "noon,golden,night").split(",");
  const parts = new Set((process.env.MELEE_PARTS ?? "hand,floor,machete,chainsaw,shield").split(","));
  const ids = await studio(page, "noon");
  await run(page, `(() => { Object.assign(__echo.game.settings, { godMode: true }); __echo.game.applySettings(); })()`);
  const me = ids[0]!;
  // The row: the player, then two raiders; the foes are the task force's.
  const row = [me, await recruit(page, 0, "R1"), await recruit(page, 0, "R2")];
  // The foes are human (god mode spares them: they take every blow, bleed, and stand).
  const foes = [
    (await run(page, `__echo.game.sim.addSoldier({ name: "F0", team: 1, isBot: false }).id`)) as number,
    (await run(page, `__echo.game.sim.addSoldier({ name: "F1", team: 1, isBot: false }).id`)) as number,
  ];
  await run(page, `__echo.teleport(14, 26, ${ids[1]!})`);
  await run(page, `__echo.teleport(12, 26, ${foes[0]!}); __echo.teleport(13, 26, ${foes[1]!})`);
  await show(page, [
    { model: "machete", x: FLOOR.x[0], y: FLOOR.y, yaw: 0, lying: true },
    { model: "chainsaw", x: FLOOR.x[1], y: FLOOR.y, yaw: 0, lying: true },
    { model: "riot-shield", x: FLOOR.x[2], y: FLOOR.y, yaw: Math.PI / 2, lying: true },
  ]);
  await warmUp(page);
  for (const time of times) {
    await run(page, `__echo.timeOfDay(${js(time)})`);
    if (parts.has("hand") || parts.has("floor")) {
      await kit(page, row[0]!, "machete", ROW.x[0], ROW.y, 0);
      await kit(page, row[1]!, "chainsaw", ROW.x[1], ROW.y, 0);
      await kit(page, row[2]!, "p2000", ROW.x[2], ROW.y, 0, true);
      await run(page, `__echo.setAim(${ROW.x[2] + 12}, ${ROW.y})`);
      await step(page, 0.8);
      await handAndFloor(page, snap, time, row);
      await unshield(page, row[2]!);
      await run(page, `__echo.teleport(8, 26, ${row[1]!}); __echo.teleport(9, 26, ${row[2]!})`);
    }
    if (parts.has("machete")) await machete(page, snap, time, me, foes);
    if (parts.has("chainsaw")) await chainsaw(page, snap, time, me, foes);
    if (parts.has("shield")) await shield(page, snap, time, me, foes);
    await run(page, `__echo.camera(null)`);
  }
  await hud(page, true);
  const fx = (await run(page, `JSON.stringify({ shields: __echo.ext.shields.stats(), fx: __echo.ext.meleeFx.stats() })`)) as string;
  console.log(`[melee] ${fx}`);
};

export const MELEE_SCENARIOS: Scenarios = { melee };
