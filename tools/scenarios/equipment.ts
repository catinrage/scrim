/**
 * Phase 6's equipment and P7d's status looks, on Dust Yard (tools/shot.ts):
 *
 *  - equipment-kit: the five items on display (and the crate, full and empty); each in hand; the mask and night
 *    vision worn (and night vision up); the channel dial mid-bandage, the wrap it leaves on the arm; an ammo box put
 *    down through its channel, a friend walking up to it and taking rounds, the crate emptied; the mask's channel.
 *  - equipment-status: burning, bleeding (walking, its trail), gassed, healing and dazed soldiers, by day and at
 *    night; the local player burning, gassed and bleeding — its screen and the HUD's status row.
 *  - equipment-nv: night by the arcade's lanterns without and with night vision; a flare and a lamp through it; a
 *    flashbang through it (the deeper whiteout); a bot's goggles glowing at night.
 *  - equipment-mask: a gas cloud by day, the local player gassed without its mask, then the view through the mask.
 *  - equipment-perf: night vision's cost — the composite pass timed with it off and on (`__scrim.ext.perf.bench`,
 *    real GPU, 1080p when SHOT_W / SHOT_H say so).
 *  - equipment: all of the above but the perf run.
 */
import type { Page } from "playwright-core";
import { SPOTS } from "../../src/maps/dust-yard";
import { fail, run, type Scenario, type Scenarios } from "./common";
import { FIRE, hold, js, stepUntil } from "./effects-kit";
import { hud, show } from "./looks-kit";
import { stage } from "./signature-kit";
import { warmUp } from "./soldier-kit";

/** The courtyard's open sand (the display, the lineup) and the arcade between its lanterns (night vision). */
const YARD = SPOTS.courtyard;
const ARCADE = SPOTS.arcadeInside;
/** Real frames the paused client runs after the hour changes, so the eye adapts to the dark. */
const ADAPT = 90;

/** The local player's id. */
const me = async (page: Page): Promise<number> => (await run(page, `__scrim.game.localId`)) as number;

/** A bot of `team` at (x, y) facing `aim` with `item` in hand (standing still: the AI is off); its id. */
async function bot(page: Page, team: 0 | 1, name: string, x: number, y: number, aim: number, item = "carbine"): Promise<number> {
  return (await run(
    page,
    `(() => { const g = __scrim.game; const s = g.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true });
      __scrim.arm(${js(item)}, {}, s.id); s.aim = ${aim}; s.hp = 100; __scrim.teleport(${x}, ${y}, s.id); return s.id; })()`,
  )) as number;
}

/** Soldier `id` wears `item` (given), switched on or not. */
const wear = (page: Page, id: number, item: string, on: boolean): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; g.sim.give(${id}, ${js(item)}); const it = g.sim.soldier(${id}).items.find((i) => i.def === ${js(item)}); it.on = ${on}; })()`);

/** Dose soldier `id` with `status` (its amount and hold), as the sim does (no source). */
const dose = (page: Page, id: number, status: string, amount: number, holdS: number): Promise<unknown> =>
  run(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${id}); s.status = s.status.filter((i) => i.id !== ${js(status)});
      s.status.push({ id: ${js(status)}, amount: ${amount}, hold: ${holdS}, source: "world", by: -1, pulse: 0.5, carry: 0 }); })()`,
  );

/** Pin the camera over (x, y), `view` m tall, and draw. */
async function at(page: Page, x: number, y: number, view: number): Promise<void> {
  await run(page, `__scrim.camera(${js({ x, y, viewHeight: view })}); __scrim.game.render()`);
}

/** The hour, the client run on paused so the eye adapts, then drawn. */
async function hour(page: Page, time: string): Promise<void> {
  await run(page, `(() => { const g = __scrim.game; __scrim.timeOfDay(${js(time)}); for (let i = 0; i < ${ADAPT}; i++) g.advance(1 / 30, false); g.render(); })()`);
}

/** Keep the soldiers with a status alive for the stills (their hurting statuses run on). */
const heal = (page: Page): Promise<unknown> => run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { if (s.alive) s.hp = 100; })`);

/** On Dust Yard: no bots, no fog, the player spared, at `time`; the HUD shown or not. */
async function studio(page: Page, time: string, showHud: boolean): Promise<number> {
  await stage(page, { time, ai: false, keepBots: 0, fog: false, god: true });
  await hud(page, showHud);
  await warmUp(page);
  return me(page);
}

/** The items (and the crate) on display, then each in hand and worn, the channel dial, the wrap, the crate. */
const kit: Scenario = async (page, snap) => {
  const id = await studio(page, "noon", false);
  await run(page, `__scrim.teleport(${YARD.x - 4}, ${YARD.y - 3}, ${id})`);
  const models = ["bandage", "medkit", "ammo-box", "gas-mask", "night-vision", "ammo-crate", "ammo-crate-empty"];
  const DX = 3.2;
  await show(
    page,
    models.map((model, i) => ({ model, x: YARD.x + DX - 1.6 + (i % 4) * 1.05, y: YARD.y - 0.4 + Math.floor(i / 4) * 1.1, z: model.startsWith("ammo-crate") ? 0 : 0.12, yaw: -0.5, scale: model.startsWith("ammo-crate") ? 1.25 : 2.2, shadow: 0.8 })),
  );
  await at(page, YARD.x + DX, YARD.y + 0.1, 3.2);
  await snap("models-noon");
  await hour(page, "night");
  await at(page, YARD.x + DX, YARD.y + 0.1, 3.2);
  await snap("models-night");
  await hour(page, "noon");
  await show(page, null);

  // In hand: a bandage, a medkit, an ammo box; worn: a mask on, night vision down, night vision up.
  const row: [string, string, boolean][] = [
    ["bandage", "", false],
    ["medkit", "", false],
    ["ammo-box", "", false],
    ["carbine", "gas-mask", true],
    ["carbine", "night-vision", true],
    ["carbine", "night-vision", false],
  ];
  const ids: number[] = [];
  for (let i = 0; i < row.length; i++) {
    const [item, worn, on] = row[i]!;
    const b = await bot(page, (i % 2) as 0 | 1, `K${i}`, YARD.x - 2.5 + i * 1.0, YARD.y, -Math.PI / 2 + 0.35, item);
    if (worn) await wear(page, b, worn, on);
    ids.push(b);
  }
  await hold(page, 0.3);
  await at(page, YARD.x, YARD.y, 4.6);
  await snap("in-hand-worn-noon");
  await at(page, YARD.x + 1.0, YARD.y, 2.2);
  await snap("worn-close-noon");
  await hour(page, "night");
  await at(page, YARD.x + 1.0, YARD.y, 2.2);
  await snap("worn-close-night");
  await hour(page, "noon");
  await run(page, `[${ids.join(",")}].forEach((b) => __scrim.game.sim.removeSoldier(b))`);

  // The channel dial mid-bandage (the player bleeding), then the wrap it leaves on the arm.
  await hud(page, true);
  await run(page, `(() => { __scrim.arm("bandage", { count: 3 }, ${id}); __scrim.teleport(${YARD.x}, ${YARD.y}, ${id}); __scrim.camera(null); })()`);
  await dose(page, id, "bleeding", 2, 8);
  await hold(page, 0.2);
  await hold(page, 1.05, { buttons: FIRE });
  await snap("channel-bandage");
  await hud(page, false);
  await at(page, YARD.x, YARD.y, 1.9);
  await snap("bandaging-close");
  await run(page, `__scrim.camera(null)`);
  await hud(page, true);
  await hold(page, 1.1, { buttons: FIRE });
  await hold(page, 0.2);
  const bled = (await run(page, `__scrim.game.sim.soldier(${id}).status.some((i) => i.id === "bleeding")`)) as boolean;
  if (bled) fail("the bandage should have stopped the bleeding");
  await hud(page, false);
  await at(page, YARD.x, YARD.y, 2.0);
  await snap("wrap-close");

  // An ammo box: raised, aimed at the floor ahead, held through its channel; a friend walks up and takes rounds (the
  // sandbox's infinite ammo off: with it on, nobody needs any).
  await hud(page, true);
  await run(page, `(() => { const g = __scrim.game; g.settings.infiniteAmmo = false; g.applySettings(); })()`);
  await run(page, `(() => { __scrim.arm("ammo-box", {}, ${id}); __scrim.camera(null); __scrim.setAim(${YARD.x + 1.4}, ${YARD.y + 0.3}); })()`);
  await hold(page, 0.6);
  await hold(page, 0.6, { buttons: FIRE });
  await snap("channel-crate");
  await hud(page, false);
  await at(page, YARD.x + 0.7, YARD.y, 2.4);
  await snap("setting-down-close");
  await run(page, `__scrim.camera(null)`);
  await hud(page, true);
  await hold(page, 0.8, { buttons: FIRE });
  const box = (await run(page, `JSON.stringify(__scrim.game.sim.state.entities.find((e) => e.kind === "supply") ?? null)`)) as string;
  const crate = JSON.parse(box) as { x: number; y: number; left: number } | null;
  if (!crate) fail("the ammo box should have put a crate down");
  const cx = crate?.x ?? YARD.x + 1.4;
  const cy = crate?.y ?? YARD.y;
  const friend = await bot(page, 0, "Friend", cx + 2.6, cy + 0.5, Math.PI);
  await run(page, `(() => { const s = __scrim.game.sim.soldier(${friend}); const gun = s.items.find((i) => i.def === "carbine"); gun.mag = 3; gun.reserve = 0; })()`);
  // It walks up until it is topped up, and stops there, beside the crate.
  await run(page, `__scrim.game.puppets.set(${friend}, { moveX: -1, moveY: 0, aimAngle: Math.PI, aimDist: 4, buttons: 0, slot: -1 })`);
  await stepUntil(page, `__scrim.game.sim.soldier(${friend}).items.find((i) => i.def === "carbine").reserve > 0`, 2);
  await run(page, `__scrim.game.puppets.set(${friend}, { moveX: 0, moveY: 0, aimAngle: Math.PI, aimDist: 4, buttons: 0, slot: -1 })`);
  await hold(page, 0.3);
  await run(page, `__scrim.game.puppets.delete(${friend})`);
  const took = (await run(page, `__scrim.game.sim.soldier(${friend}).items.find((i) => i.def === "carbine").reserve`)) as number;
  console.log(`[equipment] the friend's reserve after walking up to the crate: ${took}`);
  if (took < 90) fail("the friend should have taken rounds from the crate");
  await hud(page, false);
  await at(page, cx + 0.6, cy, 2.8);
  await snap("crate-taken");
  await run(page, `(() => { const c = __scrim.game.sim.state.entities.find((e) => e.kind === "supply"); if (c) c.left = 0; })()`);
  await hold(page, 0.1);
  await at(page, cx, cy, 2.2);
  await snap("crate-empty");
  await run(page, `(() => { const g = __scrim.game; g.sim.removeSoldier(${friend}); g.settings.infiniteAmmo = true; g.applySettings(); })()`);

  // The mask's channel: the dial says what is going on, the hands at the face.
  await hud(page, true);
  await run(page, `(() => { __scrim.arm("carbine", {}, ${id}); __scrim.game.sim.give(${id}, "gas-mask"); __scrim.camera(null); __scrim.setAim(null); })()`);
  await hold(page, 0.4);
  await hold(page, 1 / 64, { equip: 0 });
  await hold(page, 0.45);
  await snap("channel-mask");
  await hud(page, false);
  await at(page, YARD.x, YARD.y, 2.0);
  await snap("mask-going-on-close");
  await hold(page, 0.6);
  await run(page, `__scrim.camera(null)`);
};

/** Soldiers burning, bleeding, gassed, healing and dazed; the local player's own screen under each. */
const status: Scenario = async (page, snap) => {
  const id = await studio(page, "noon", false);
  await run(page, `__scrim.teleport(${YARD.x - 6}, ${YARD.y + 3}, ${id})`);
  const cast: [string, number, number][] = [
    ["burning", 1, 3],
    ["bleeding", 3, 10],
    ["gassed", 1, 2],
    ["mending", 8, 6],
    ["dazed", 1, 3],
  ];
  const ids: number[] = [];
  // On the open sand north of the courtyard's palms.
  const CX = YARD.x + 1;
  const CY = YARD.y - 2.4;
  for (let i = 0; i < cast.length; i++) {
    const b = await bot(page, (i % 2) as 0 | 1, `S${i}`, CX - 2.4 + i * 1.2, CY + (i % 2) * 0.6, -Math.PI / 2 + 0.3);
    ids.push(b);
  }
  const dosed = async (): Promise<void> => {
    for (let i = 0; i < cast.length; i++) await dose(page, ids[i]!, cast[i]![0], cast[i]![1], cast[i]![2]);
    await heal(page);
  };
  await dosed();
  // The bleeder walks east a few metres first: a trail of drops behind it.
  await run(page, `(() => { const s = __scrim.game.sim.soldier(${ids[1]}); __scrim.teleport(${CX - 4.2}, ${CY + 1.6}, s.id); __scrim.game.puppets.set(s.id, { moveX: 1, moveY: -0.35, aimAngle: 0, aimDist: 4, buttons: 0, slot: -1 }); })()`);
  await hold(page, 0.62);
  await run(page, `__scrim.game.puppets.clear()`);
  await dosed();
  await hold(page, 0.9);
  await heal(page);
  await at(page, CX, CY + 0.6, 7);
  await snap("status-noon");
  await at(page, CX - 2.4, CY, 2.4);
  await snap("burning-close-noon");
  await hour(page, "night");
  await dosed();
  await hold(page, 0.8);
  await heal(page);
  await at(page, CX, CY + 0.6, 7);
  await snap("status-night");
  await at(page, CX - 2.4, CY, 2.4);
  await snap("burning-close-night");
  await at(page, CX - 0.6, CY + 0.3, 3.0);
  await snap("gassed-bleeding-close-night");
  await at(page, CX + 1.8, CY + 0.3, 3.0);
  await snap("healing-dazed-close-night");
  await hour(page, "noon");
  await run(page, `[${ids.join(",")}].forEach((b) => __scrim.game.sim.removeSoldier(b))`);

  // The local player's own screen, and the HUD's status row.
  await hud(page, true);
  await run(page, `(() => { __scrim.teleport(${YARD.x}, ${YARD.y}, ${id}); __scrim.camera(null); })()`);
  for (const [name, amount, holdS] of [
    ["burning", 1, 3],
    ["gassed", 1, 3],
    ["bleeding", 2, 8],
  ] as const) {
    await dose(page, id, name, amount, holdS);
    await hold(page, 0.9);
    await snap(`screen-${name}`);
    await run(page, `__scrim.game.sim.soldier(${id}).status = []`);
    await hold(page, 0.6);
  }
  // Several at once, and the row with them.
  await dose(page, id, "bleeding", 2, 8);
  await dose(page, id, "burning", 1, 2.5);
  await dose(page, id, "mending", 6, 5);
  await dose(page, id, "dazed", 1, 2);
  await hold(page, 0.5);
  await snap("screen-hud-row");
  await run(page, `__scrim.game.sim.soldier(${id}).status = []`);
};

/** Night by the arcade's lanterns: without and with night vision; a flashlight through it; a bot's goggles; a flashbang. */
const nightVision: Scenario = async (page, snap) => {
  const id = await studio(page, "night", true);
  await run(page, `(() => { __scrim.teleport(${ARCADE.x}, ${ARCADE.y + 5}, ${id}); __scrim.game.sim.give(${id}, "night-vision"); __scrim.camera(null); __scrim.setAim(${ARCADE.x + 3}, ${ARCADE.y + 5}); })()`);
  const other = await bot(page, 1, "Owl", ARCADE.x + 4.5, ARCADE.y + 6, Math.PI);
  await wear(page, other, "night-vision", true);
  await hour(page, "night");
  await hold(page, 0.3);
  await snap("nv-off");
  await hold(page, 1 / 64, { equip: 1 });
  await hold(page, 0.2);
  await snap("nv-flipping");
  await hold(page, 0.8);
  await snap("nv-on");
  // The other soldier's goggles, close by and at play zoom, through the player's own.
  await hud(page, false);
  await at(page, ARCADE.x + 4.5, ARCADE.y + 6, 2.2);
  await snap("nv-others-close");
  await at(page, ARCADE.x + 3, ARCADE.y + 5.5, 12);
  await snap("nv-others-play");
  await run(page, `__scrim.camera(null)`);
  await hud(page, true);
  // A flashlight shone at the player: through the tube it blooms hard.
  await run(page, `(() => { const s = __scrim.game.sim.soldier(${other}); s.flashlight = true; s.aim = Math.atan2(${ARCADE.y + 5} - s.y, ${ARCADE.x} - s.x); })()`);
  await hold(page, 0.3);
  await snap("nv-flashlight");
  // Night vision off: the same as the bare eye sees it.
  await hold(page, 1 / 64, { equip: 1 });
  await hold(page, 0.7);
  await snap("flashlight-bare");
  await run(page, `__scrim.game.sim.soldier(${other}).flashlight = false`);
  await run(page, `__scrim.game.sim.removeSoldier(${other})`);
  // A flashbang in front of the goggles: the whiteout deeper and longer.
  await hold(page, 1 / 64, { equip: 1 });
  await hold(page, 0.7);
  await run(page, `(() => { const s = __scrim.game.sim.soldier(${id}); __scrim.arm("flash", {}, ${id}); s.drawTimer = 0; __scrim.setAim(${ARCADE.x + 4}, ${ARCADE.y + 5}); })()`);
  await hold(page, 0.4, { buttons: FIRE });
  await hold(page, 1.6);
  await snap("nv-flashed");
  await hold(page, 4.0);
  await snap("nv-flash-fading");
};

/** A gas cloud by day: the player in it without its mask, then with it on. */
const mask: Scenario = async (page, snap) => {
  const id = await studio(page, "noon", true);
  await run(page, `(() => { __scrim.arm("carbine", {}, ${id}); __scrim.teleport(${YARD.x}, ${YARD.y}, ${id}); __scrim.game.sim.give(${id}, "gas-mask"); __scrim.camera(null); __scrim.setAim(null); })()`);
  const gas = (await run(page, `(() => { try { return __scrim.ext.areas.start("gas", ${YARD.x + 1.5}, ${YARD.y + 0.5}); } catch (e) { return -1; } })()`)) as number;
  if (gas < 0) console.log("[equipment] no gas area in this build: the player is dosed by hand");
  await hold(page, 2.2);
  await dose(page, id, "gassed", 1, 2);
  await hold(page, 0.6);
  await snap("gas-no-mask");
  await hold(page, 1 / 64, { equip: 0 });
  await hold(page, 1.2);
  await run(page, `__scrim.game.sim.soldier(${id}).status = []`);
  await hold(page, 1.6);
  await snap("gas-mask-on");
  const gassed = (await run(page, `__scrim.game.sim.soldier(${id}).status.some((i) => i.id === "gassed")`)) as boolean;
  console.log(`[equipment] gassed through the mask: ${gassed}`);
  if (gassed && gas >= 0) fail("the mask should keep the gas off");
  await hour(page, "golden");
  await snap("mask-golden");
  if (gas >= 0) await run(page, `__scrim.ext.areas.clear("gas")`);
};

/** Night vision's cost: the composite pass (and the frame) timed with it off and on, rounds alternating. */
const perf: Scenario = async (page, snap) => {
  const id = await studio(page, "night", false);
  await run(page, `(() => { __scrim.teleport(${ARCADE.x}, ${ARCADE.y + 5}, ${id}); __scrim.game.sim.give(${id}, "night-vision"); __scrim.camera(null); })()`);
  await hour(page, "night");
  await run(page, `__scrim.ext.perf.settle(3000)`);
  const rounds = Number(process.env.EQUIP_PERF_ROUNDS ?? 4);
  const out: Record<string, number[]> = { offComposite: [], onComposite: [], offTotal: [], onTotal: [], offBloom: [], onBloom: [] };
  for (let r = 0; r < rounds; r++) {
    for (const on of [false, true]) {
      await run(page, `(() => { const s = __scrim.game.sim.soldier(${id}); s.items.find((i) => i.def === "night-vision").on = ${on}; for (let i = 0; i < 30; i++) __scrim.game.advance(1 / 30, false); })()`);
      const b = JSON.parse((await run(page, `__scrim.ext.perf.bench(120).then((b) => JSON.stringify(b))`)) as string) as { gpu: { medians: Record<string, number>; median: number } | null };
      if (!b.gpu) {
        console.log("[equipment] no GPU timer: nothing to measure");
        return;
      }
      const key = on ? "on" : "off";
      out[`${key}Composite`]!.push(b.gpu.medians.composite ?? 0);
      out[`${key}Bloom`]!.push(b.gpu.medians.bloom ?? 0);
      out[`${key}Total`]!.push(b.gpu.median);
    }
  }
  const med = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;
  console.log(`[equipment] night vision cost (medians of ${rounds} rounds, ms): ${JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, med(v)])))}`);
  await snap("perf-scene");
};

export const EQUIPMENT_SCENARIOS: Scenarios = {
  equipment: async (page, snap) => {
    await kit(page, snap);
    await status(page, snap);
    await nightVision(page, snap);
    await mask(page, snap);
  },
  "equipment-kit": kit,
  "equipment-status": status,
  "equipment-nv": nightVision,
  "equipment-mask": mask,
  "equipment-perf": perf,
};
