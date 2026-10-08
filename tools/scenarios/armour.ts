/**
 * The armours' looks (client/looks/armour/), on Dust Yard's open sand east of the L wall and the stone round it:
 *
 *   lineup-close:  all eleven side by side and a soldier in none, close up, by day (two rows: the raiders' and the
 *                  task force's, each in its team's first kit; the player first)
 *   lineup-play:   the same at play zoom
 *   lineup-night:  the same by night, close up and at play zoom (lineup-night-close, lineup-night-play: one of them)
 *   stealth:       stealth suits seen by an enemy — standing still on sand and on stony ground, one on the move — and one
 *                  by its own side
 *   stealth-own:   the player's own stealth suit as it sees itself, still on sand and on stone (stealth-own-sand,
 *                  stealth-own-stone; stealth-own-play at play zoom)
 *   ghillie:       a ghillie crouched on sand, and one on stone
 *   gait:          the juggernaut and the bomb suit walking
 *   blast:         a blast vest arming (the HUD's arming bar), and another's blast (blast-arming, blast-detonate: one)
 *   pickups:       each armour lying on the ground
 *   hud:           the HUD's armour line, a stealth suit worn and hiding its wearer
 *
 * ARMOUR_SHOTS (a comma list of those names; default: lineup-close) picks which are shot; ARMOUR_ONLY (a comma list
 * of armour ids) puts only those in the lineup.
 */
import type { Page } from "playwright-core";
import { BUTTON } from "../../src/sim/command";
import { FLOOR } from "../../src/sim/map-types";
import { lookOf } from "../../src/client/looks";
import { fail, run, type Scenarios } from "./common";
import { hold, js } from "./effects-kit";
import { hud, show } from "./looks-kit";
import { frameAt, put, recruit, stage } from "./signature-kit";
import { warmUp } from "./soldier-kit";

type Snap = (n: string) => Promise<void>;

/** The eleven, in the lineup's order (the first slot is a soldier in none). */
export const ARMOURS = ["vest-light", "plate-carrier", "heavy-armour", "juggernaut", "stealth-suit", "ghillie-suit", "eod-suit", "riot-gear", "thorns-vest", "exo-suit", "blast-vest"] as const;

const wanted = (name: string): boolean => (process.env.ARMOUR_SHOTS ?? "lineup-close").split(",").includes(name);

/** Where the lineup stands: two rows of six on the open sand (Dust Yard), 1.1 m apart. */
const LINE = { x0: 40.9, dx: 1.1, y: [14.55, 16.35] } as const;
/** The middle of the lineup. */
const MID = { x: LINE.x0 + 2.5 * LINE.dx, y: (LINE.y[0] + LINE.y[1]) / 2 };

/** Soldier `id` wears `item` (given: a piece of body armour is on from the moment it is taken). */
const wear = (page: Page, id: number, item: string): Promise<unknown> => run(page, `void __scrim.game.sim.give(${id}, ${js(item)})`);

/** Soldier `id` driven by `cmd` from now on (null: let go of). */
const puppet = (page: Page, id: number, cmd: Record<string, number> | null): Promise<unknown> =>
  run(page, cmd ? `void __scrim.game.puppets.set(${id}, ${js(cmd)})` : `void __scrim.game.puppets.delete(${id})`);

/** Soldier `id` to (x, y) facing `aim`, a carbine in hand, its team's first kit, in `armour` (none: nothing). */
async function dress(page: Page, id: number, x: number, y: number, aim: number, armour?: string): Promise<void> {
  await put(page, id, x, y, aim, "carbine");
  // (No spawn protection's halo over the stills: it is not the armour's.)
  await run(page, `(() => { const g = __scrim.game; g.sim.setSkin(${id}, 0); g.sim.soldier(${id}).spawnGuard = 0; })()`);
  if (armour) await wear(page, id, armour);
}

/** The lineup: the player and eleven bots, row by row, each in its armour; their ids in slot order. */
async function lineup(page: Page, time: string): Promise<number[]> {
  const ids = await stage(page, { time, ai: false, keepBots: 0, fog: false, god: true });
  const only = (process.env.ARMOUR_ONLY ?? "").split(",").filter(Boolean);
  const list = only.length > 0 ? ARMOURS.filter((a) => only.includes(a)) : ARMOURS;
  const out = [ids[0]!];
  for (let i = 0; i < list.length; i++) out.push(await recruit(page, i < 5 ? 0 : 1, `A${i}`));
  for (let k = 0; k < out.length; k++) {
    const row = k < 6 ? 0 : 1;
    // The top row faces down the screen, the bottom row up it: the camera's lean shows each its front.
    await dress(page, out[k]!, LINE.x0 + (k % 6) * LINE.dx, LINE.y[row]!, row === 0 ? Math.PI / 2 + 0.3 : -Math.PI / 2 - 0.3, k > 0 ? list[k - 1] : undefined);
  }
  await run(page, `__scrim.setAim(${MID.x}, ${LINE.y[0] + 6})`);
  await hold(page, 0.6);
  const worn = (await run(page, `__scrim.game.sim.state.soldiers.map((s) => s.items.map((i) => i.def).filter((d) => ${js(list)}.includes(d)).join("") || "-")`)) as string[];
  console.log(`[armour] worn: ${worn.join(", ")}`);
  if (worn.filter((w) => w !== "-").length !== list.length) fail("every armour should be worn once");
  return out;
}

/** The hour, the client run on paused a while so the eye adapts, then drawn. */
async function hour(page: Page, time: string): Promise<void> {
  await run(page, `(() => { const g = __scrim.game; __scrim.timeOfDay(${js(time)}); for (let i = 0; i < 90; i++) g.advance(1 / 30, false); g.render(); })()`);
}

/** Of the spots given, the first on stony open ground (paving, stone, gravel, concrete or earth: not sand, not a solid). */
async function stonyNear(page: Page, spots: readonly (readonly [number, number])[]): Promise<readonly [number, number]> {
  const stony: number[] = [FLOOR.paving, FLOOR.stone, FLOOR.gravel, FLOOR.concrete, FLOOR.earth];
  for (const [x, y] of spots) {
    const [floor, height] = (await run(page, `(() => { const m = __scrim.game.sim.map; return [m.floorAt(${Math.floor(x)}, ${Math.floor(y)}), m.groundAt(${x}, ${y})]; })()`)) as [number, number];
    if (stony.includes(floor) && height === 0) return [x, y];
  }
  console.log("[armour] no stony ground among the spots: the first taken");
  return spots[0]!;
}

/** A fresh stage at `time`: the player, and bots of the teams asked: their ids after the player's (`fog`: the player's sight shades the rest). */
async function scene(page: Page, time: string, bots: readonly (0 | 1)[], fog = false): Promise<number[]> {
  const ids = [(await stage(page, { time, ai: false, keepBots: 0, fog, god: true }))[0]!];
  for (let i = 0; i < bots.length; i++) ids.push(await recruit(page, bots[i]!, `S${i}`));
  return ids;
}

const STAGES: Readonly<Record<string, (page: Page, snap: Snap) => Promise<void>>> = {
  async stealth(page, snap) {
    // The player (raiders) facing three enemy stealth suits — one still on the sand, one still on the first stony
    // ground near it, one walking across — and a friend in one (solid to its own side).
    const [me, sand, stone, walker, friend] = await scene(page, "noon", [1, 1, 1, 0], true);
    const rock = await stonyNear(page, [
      [42.6, 17.8],
      [41.6, 17.8],
      [43.4, 17.9],
      [42.6, 18.3],
      [41.6, 18.3],
    ]);
    await dress(page, me!, 40.0, 15.8, 0);
    await dress(page, sand!, 44.4, 15.2, Math.PI, "stealth-suit");
    await dress(page, stone!, rock[0], rock[1], Math.PI * 0.8, "stealth-suit");
    await dress(page, walker!, 42.2, 16.5, 0, "stealth-suit");
    await dress(page, friend!, 40.4, 14.6, 0.4, "stealth-suit");
    await run(page, `__scrim.setAim(45, 17)`);
    await hold(page, 0.8);
    await puppet(page, walker!, { moveX: 1, moveY: 0 });
    await hold(page, 0.7);
    console.log(`[armour] stealth (id, team, stealth, floor): ${await run(page, `JSON.stringify(__scrim.game.sim.state.soldiers.map((s) => [s.id, s.team, Math.round(s.stealth * 100) / 100, s.ground]))`)}`);
    await frameAt(page, snap, "stealth", [42.6, 16.5, 4.4]);
    await puppet(page, walker!, null);
  },
  async "stealth-own"(page, snap) {
    // The player in a stealth suit as it sees itself, standing still: on the sand, then on the first stony ground near
    // it — close up (stealth-own-sand, stealth-own-stone) and at play zoom (stealth-own-play); a friend in one beside it
    // (solid to its own side).
    const [me, friend] = await scene(page, "noon", [0]);
    // (The paving west of the sand, in the open; else the cracked earth south of it.)
    const rock = await stonyNear(page, [
      [34.5, 18.5],
      [35.5, 18.5],
      [39.5, 18.6],
    ]);
    await dress(page, me!, 42.4, 15.6, 0.5, "stealth-suit");
    await dress(page, friend!, 40.6, 14.9, 0.4, "stealth-suit");
    await run(page, `__scrim.setAim(47, 18)`);
    await hold(page, 1.2);
    const cloak = async () => (await run(page, `JSON.stringify(__scrim.game.sim.state.soldiers.map((s) => [s.id, Math.round(s.stealth * 100) / 100, s.ground]))`)) as string;
    console.log(`[armour] stealth-own on sand (id, stealth, floor): ${await cloak()}`);
    await frameAt(page, snap, "stealth-own-sand", [42.0, 15.4, 4.4]);
    await frameAt(page, snap, "stealth-own-play", [42.0, 15.6, 13]);
    await put(page, me!, rock[0], rock[1], 0.5, "carbine");
    await run(page, `__scrim.setAim(${rock[0] + 5}, ${rock[1] + 1})`);
    await hold(page, 1.2);
    console.log(`[armour] stealth-own on stone: ${await cloak()}`);
    await frameAt(page, snap, "stealth-own-stone", [rock[0] + 0.4, rock[1] - 0.2, 4.4]);
  },
  async ghillie(page, snap) {
    // Two of the player's side in ghillies, down and still: one on the sand, one on the stone by the paving.
    const [me, sand, stone] = await scene(page, "noon", [0, 0]);
    await dress(page, me!, 39.6, 16.2, 0);
    await dress(page, sand!, 42.2, 16.3, 0.6, "ghillie-suit");
    await dress(page, stone!, 44.6, 18.6, 2.4, "ghillie-suit");
    for (const id of [sand!, stone!]) await puppet(page, id, { buttons: BUTTON.Crouch });
    await hold(page, 2.5);
    await frameAt(page, snap, "ghillie", [43.4, 17.5, 4.2]);
    for (const id of [sand!, stone!]) await puppet(page, id, null);
  },
  async gait(page, snap) {
    // The juggernaut and the bomb suit walking side by side, mid-stride.
    const [me, jugg, eod] = await scene(page, "noon", [0, 0]);
    await dress(page, me!, 38.6, 13.2, 0);
    await dress(page, jugg!, 40.2, 15, 0, "juggernaut");
    await dress(page, eod!, 40.2, 16.4, 0, "eod-suit");
    for (const id of [jugg!, eod!]) await puppet(page, id, { moveX: 1, moveY: 0 });
    await hold(page, 1.55);
    const at = (await run(page, `__scrim.soldier(${jugg})`)) as { x: number };
    await frameAt(page, snap, "gait", [at.x + 0.2, 15.7, 3.8]);
    for (const id of [jugg!, eod!]) await puppet(page, id, null);
  },
  async pickups(page, snap) {
    await scene(page, "noon", []);
    await show(page, ARMOURS.map((id, i) => ({ model: lookOf(id)!.model, x: 40.9 + (i % 6) * 1.12, y: 14.7 + Math.floor(i / 6) * 1.3, z: 0, yaw: -0.4 + (i % 3) * 0.3, lying: true, shadow: 0.8 })));
    await frameAt(page, snap, "pickups", [43.7, 15.35, 4.2]);
    await show(page, null);
  },
  async hud(page, snap) {
    const [me] = await scene(page, "noon", []);
    await dress(page, me!, 43, 15.4, 0, "stealth-suit");
    await hud(page, true);
    await hold(page, 0.6);
    await frameAt(page, snap, "hud", [43, 15.4, 6]);
    await hud(page, false);
  },
  async blast(page, snap) {
    // (Last: its blast is not cleared by the next stage.) The player in a blast vest by three enemies, one in a vest of
    // its own: the player's trigger held (the HUD's bar) and let go; then the enemy's held to its blast, seen from
    // outside its reach.
    const [me, ...foes] = await scene(page, "golden", [1, 1, 1]);
    await dress(page, me!, 41.4, 15.4, 0, "blast-vest");
    for (let i = 0; i < foes.length; i++) await dress(page, foes[i]!, 44.4 + i * 0.8, 14.4 + i * 0.9, Math.PI, i === 1 ? "blast-vest" : "plate-carrier");
    await run(page, `__scrim.setAim(47, 15.4)`);
    await hold(page, 0.5);
    await hud(page, true);
    await hold(page, 0.42, { buttons: BUTTON.Detonate });
    if (wanted("blast") || wanted("blast-arming")) await frameAt(page, snap, "blast-arming", [42.9, 15.2, 4.6]);
    await hud(page, false);
    await hold(page, 0.3);
    await puppet(page, foes[1]!, { buttons: BUTTON.Detonate });
    await hold(page, 0.7);
    if (wanted("blast") || wanted("blast-detonate")) await frameAt(page, snap, "blast-detonate", [45.2, 15.3, 9]);
    await puppet(page, foes[1]!, null);
  },
};

export const ARMOUR_SCENARIOS: Scenarios = {
  async armour(page, snap: Snap) {
    await hud(page, false);
    const night = (zoom: string): boolean => wanted("lineup-night") || wanted(`lineup-night-${zoom}`);
    if (wanted("lineup-close") || wanted("lineup-play") || night("close") || night("play")) {
      await lineup(page, "noon");
      await warmUp(page);
      if (wanted("lineup-close")) await frameAt(page, snap, "lineup-close", [MID.x, MID.y, 4.6]);
      if (wanted("lineup-play")) await frameAt(page, snap, "lineup-play", [MID.x, MID.y, 15]);
      if (night("close") || night("play")) {
        // By night every lamp on (the shoulder lamp on each armour, its beam from where it is drawn).
        await run(page, `void __scrim.game.sim.state.soldiers.forEach((s) => (__scrim.game.sim.soldier(s.id).flashlight = true))`);
        await hour(page, "night");
      }
      if (night("close")) await frameAt(page, snap, "lineup-night-close", [MID.x, MID.y, 4.6]);
      if (night("play")) await frameAt(page, snap, "lineup-night-play", [MID.x, MID.y, 15]);
    }
    for (const [name, shoot] of Object.entries(STAGES)) if (wanted(name) || (name === "blast" && (wanted("blast-arming") || wanted("blast-detonate")))) await shoot(page, snap);
  },
};
