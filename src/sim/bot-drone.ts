/**
 * Bots and drones (docs/tracks/drone.md): a bot with no enemy soldier in sight that SEES a hostile drone in the air —
 * the perception service's rule for a point in the sky (sim/perception/sight.ts `canSeePoint`: on its screen, within
 * the weather's visibility, the line up to it clear — no roof over the bot, no crown or wall in the way) and within
 * its reach — shoots at it: it reacts (its
 * difficulty's reaction), stands still, aims up at it (`Command.aimZ` at the drone's height; its aim error, shrinking
 * while it keeps it in sight, as against a soldier) and fires its gun in bursts. An enemy soldier in sight comes
 * first; a drone gone, shot down or out of sight lets it go back to what it was doing.
 *
 * A drone it only HEARS is no target (B5): its buzz (`droneBuzz`) is a sound like any other — a place in the bot's
 * memory, which a bot that is not fighting goes to look at; under it, with the sky clear, it sees it and shoots.
 *
 * The bots' brains keep the drone in `targetId` while they engage it (a soldier's lookup finds none there, so losing
 * it sends the bot back to patrol). Nothing changes where no drone flies.
 */
import { angleDiff } from "../core/math";
import * as smath from "../core/smath";
import { hintsOf, weaponChoice, type Armoury } from "./bot-arms";
import { see } from "./bot-memory";
import { heardBy } from "./bot-senses";
import { difficultyOf, type BotDifficultyDef } from "./bot-difficulty";
import { BUTTON } from "./command";
import { DRONES } from "./content";
import type { SimContext } from "./context";
import { statusMod } from "./damage/status";
import { DRONE, flying } from "./drone/drone";
import type { DroneEntity } from "./drone/types";
import { heldDef } from "./items/inventory";
import { isReloading } from "./items/reload";
import { heldItem } from "./loadout";
import { canSeePoint } from "./perception/sight";
import { nextRandom, randomRange } from "./random";
import { chestAt, eyeHeight } from "./stance";
import type { BotBrain, Soldier } from "./state";
import { hostile } from "./teams/teams";
import { TICK_DT } from "./types";

/**
 * A bot looks for drones this far out (m, along the floor), and hears one this near (m, its height too) — its buzz
 * told to the bots every `every` ticks (each bot at its own: they do not all turn their heads on one tick).
 */
export const DRONE_SENSE = { sight: 34, hearing: 20, every: 96 } as const;
/** A drone is harder to hit than a soldier: its aim errors a bot starts and settles at, scaled. */
const HARDER = 1.25;
/** Below this height a drone is not "overhead" (taking off, landing): bots leave it be. */
const AIRBORNE = 2.5;

/** What a bot wants this tick against a drone (bots.ts turns it into a command, as its own intents). */
export interface DroneIntent {
  move: { x: number; y: number };
  aim: number;
  aimDist: number;
  fire: boolean;
  exact: number;
  tolerance: number;
  buttons: number;
  item: number;
  /** The height it aims at (Command.aimZ). */
  aimZ: number;
}

/** The hostile drone in the air bot `s` SEES, the nearest (null: none). One it only hears is no target: `droneBuzz`. */
export function droneThreat(ctx: SimContext, s: Soldier): DroneEntity | null {
  const drones = ctx.world.all(DRONE);
  if (drones.length === 0) return null;
  const st = ctx.state;
  let best: DroneEntity | null = null;
  let bestD = Infinity;
  for (const e of drones) {
    if (!flying(e.mode) || e.z < AIRBORNE || !hostile(st, s, e)) continue;
    const flat = smath.hypot(e.x - s.x, e.y - s.y);
    if (flat > DRONE_SENSE.sight || flat >= bestD) continue;
    // Seeing up to it is the drone's own seeing down (the same line): no roof over the bot, no crown in the way.
    if (!canSeePoint(ctx, s, e.x, e.y, e.z)) continue;
    best = e;
    bestD = flat;
  }
  return best;
}

/**
 * The buzz of the drones in the air, told to the bots: every DRONE_SENSE.every ticks (each bot at its own tick), a
 * bot hears the nearest hostile drone within DRONE_SENSE.hearing m through the air — less far in rain and wind
 * (`rules.stepHearing`), deafened, or at a difficulty that hears less — as it hears any sound (sim/bot-senses.ts
 * `heardBy`): a place under the drone, a little off, that a bot which is not fighting goes to look at. Nothing to do
 * where no drone flies.
 */
export function droneBuzz(ctx: SimContext): void {
  const drones = ctx.world.all(DRONE);
  if (drones.length === 0) return;
  const st = ctx.state;
  for (const s of st.soldiers) {
    if (!s.bot || !s.alive || (st.tick + s.id * 7) % DRONE_SENSE.every !== 0) continue;
    const eye = eyeHeight(s);
    let best: DroneEntity | null = null;
    let bestD = DRONE_SENSE.hearing * st.rules.stepHearing * statusMod(s, "hearing") * difficultyOf(st.rules, s).hearing;
    for (const e of drones) {
      if (!flying(e.mode) || e.z < AIRBORNE || !hostile(st, s, e)) continue;
      const d = smath.hypot3(e.x - s.x, e.y - s.y, e.z - eye);
      if (d > bestD) continue;
      best = e;
      bestD = d;
    }
    if (best) heardBy(ctx, s, best.x, best.y, bestD, "drone");
  }
}

/**
 * Bot `s` (brain `b`, difficulty `d`) against drone `e`: it reacts once, then stands and fires bursts up at it with
 * the gun it would use at that range, its aim wandering and settling as against a soldier.
 */
export function droneIntent(ctx: SimContext, s: Soldier, b: BotBrain, e: DroneEntity, d: BotDifficultyDef, arms: Armoury): DroneIntent {
  const st = ctx.state;
  if (b.mode !== "engage" || b.targetId !== e.id) {
    b.mode = "engage";
    b.targetId = e.id;
    b.reactTimer = randomRange(st, d.react[0], d.react[1]);
    b.aimError = d.aimErrorStart * HARDER;
    b.burstLeft = 0;
    b.burstTimer = 0;
    b.lostTimer = 0;
  }
  const dx = e.x - s.x;
  const dy = e.y - s.y;
  const flat = Math.max(1e-6, smath.hypot(dx, dy));
  const up = e.z - chestAt(s.crouch);
  const dist = smath.hypot(flat, up);
  // Tracking a drone that moves: where it was a moment ago (its difficulty's lag).
  const exact = d.trackLag > 0 ? smath.atan2(dy - e.vy * d.trackLag, dx - e.vx * d.trackLag) : smath.atan2(dy, dx);
  // A sight, as of a soldier (sim/bot-memory.ts): what it fires at.
  see(b.memory, e.id, e.x, e.y, st.time);
  b.lostTimer = 0;
  b.aimError = Math.max(d.aimErrorMin * HARDER, b.aimError * smath.exp(-d.aimSettle * TICK_DT));
  const reacted = b.reactTimer <= 0;
  b.reactTimer = Math.max(0, b.reactTimer - TICK_DT);
  const item = weaponChoice(s, arms, dist, 1);
  const def = heldDef(s);
  const hints = hintsOf(def);
  const held = heldItem(s);
  if (b.burstLeft > 0 && s.sinceShot === 0) {
    b.burstLeft--;
    if (b.burstLeft === 0) b.burstTimer = randomRange(st, d.pause[0], d.pause[1]);
  } else if (b.burstLeft === 0) {
    b.burstTimer = Math.max(0, b.burstTimer - TICK_DT);
  }
  const gun = def.fire?.kind === "hitscan";
  const loaded = gun && held !== null && held.mag > 0 && !held.locked && !isReloading(s);
  const ready = st.rules.botsFire && reacted && s.drawTimer <= 0 && loaded && dist <= hints.fireRange;
  if (ready && b.burstLeft === 0 && b.burstTimer <= 0) {
    const [lo, hi] = hints.burst;
    b.burstLeft = lo + Math.floor(nextRandom(st) * (hi - lo + 1));
  }
  const aim = exact + b.aimError * smath.sin(st.time * d.aimSway + s.id * 1.7);
  const radius = DRONES.get(e.def).radius;
  const buttons = gun && held && held.mag === 0 && !isReloading(s) ? edge(s, BUTTON.Reload) : 0;
  return {
    move: STILL,
    aim,
    aimDist: flat,
    fire: ready && b.burstLeft > 0,
    exact,
    tolerance: b.aimError + smath.atan2(radius, dist) + 0.005,
    buttons,
    item,
    aimZ: e.z,
  };
}

const STILL = { x: 0, y: 0 } as const;

/** A press: the button down this tick only if it was up last tick. */
const edge = (s: Soldier, bit: number): number => ((s.buttons & bit) !== 0 ? 0 : bit);

/** The angle between where a bot aims and a drone (the tests' measure of how well it tracks). */
export const offAim = (s: Soldier, e: DroneEntity): number => Math.abs(angleDiff(s.aim, smath.atan2(e.y - s.y, e.x - s.x)));
