/**
 * Bots at a gun (docs/tracks/emplacements.md): a seated bot's command (sim/bots.ts hands it here), by what its seat's
 * mount fires.
 *
 * - **A machine gun**: it holds its sector. Its target is the enemy it sees in the gun's arc (its screen, as ever:
 *   sim/bot-senses.ts), else one its team sees now in the arc, near enough and in line of sight from the gun (the
 *   team's sightings). It reacts, aims with its difficulty's error settling, and fires bursts once the gun bears on
 *   it — stopping to let the barrel cool before it locks, ducking behind the bags while it cools or the box is
 *   changed. It leaves the gun when it is flanked (an enemy it knows of close by outside the arc), or after a while
 *   with nothing to shoot at.
 * - **A mortar**: it shells what its team knows of — enemies seen now, or within OPERATOR.memory s — inside the tube's
 *   reach and clear of its friends (its blast and its dispersion round them), firing once the tube is laid on the
 *   target, with the same dispersion as anyone's. It leaves when an enemy comes close, or when there is nothing to shell
 *   for a while.
 *
 * Leaving is E (a press); it then leaves emplacements alone for a while (`manCooldown`).
 */
import { angleDiff, type Vec2 } from "../core/math";
import * as smath from "../core/smath";
import { difficultyOf, type BotDifficultyDef } from "./bot-difficulty";
import { leadOf } from "./bot-memory";
import { visibleEnemy } from "./bot-senses";
import { BUTTON, type Command } from "./command";
import { AMMO, ITEMS, PROJECTILES } from "./content";
import type { SimContext } from "./context";
import { blindness } from "./damage/status";
import { dispersionAt } from "./items/dispersion";
import { arcRange } from "./projectiles/arc";
import { randomRange } from "./random";
import { bears } from "./seats/control";
import { pivotOf } from "./seats/mount";
import { crewOf, seatedIn } from "./seats/seats";
import type { CrewedEntity, EmplacementDef, MountDef } from "./seats/types";
import { eyeOf, type Eye } from "./perception/look";
import { eyeToEye } from "./perception/sight";
import type { BotBrain, Soldier } from "./state";
import { sightingOf } from "./team-sight";
import { friendly, hostile } from "./teams/teams";
import { TICK_DT } from "./types";
import { underRoof } from "./roofs";

export const OPERATOR = {
  /** A gunner opens up on what its team sees this far into its arc (m), in line of sight from its gun. */
  teamReach: 60,
  /** It holds its fire to let the barrel cool from this heat, and fires again below `coolTo`. */
  hot: 0.8,
  coolTo: 0.35,
  /** Rounds in a burst, and the pause between bursts (s). */
  burst: [5, 11] as readonly [number, number],
  pause: [0.3, 0.7] as readonly [number, number],
  /** Flanked: an enemy it knows of this close (m), outside its arc — seen, or heard of within `heard` s. */
  flank: 16,
  heard: 3,
  /** It gives up a gun with nothing to shoot at after this long (s), and leaves emplacements alone this long after (s). */
  idle: 25,
  cooldown: 30,
  /** A crew shells what its team saw this recently (s); it leaves when an enemy it sees is this close (m). */
  memory: 6,
  danger: 22,
  /** The tube laid within this of its target's bearing (rad) before a shell goes. */
  laid: 0.02,
} as const;

/** Whether an emplacement's first mount throws shells on a solved arc (a mortar), not rounds along its aim. */
export function shells(def: EmplacementDef): boolean {
  const fire = ITEMS.get(def.mounts[0]!.item).fire;
  return fire?.kind === "projectile" && fire.pitch !== "level";
}

/** The least and most range of each launcher (by what it fires, how fast, from how high): solved once (costly). */
const reaches = new Map<string, { min: number; max: number }>();

/** How near and how far mount `m` of `crew` puts its shells down (m, round its pivot). */
export function reachOf(mount: MountDef, ammo: string): { min: number; max: number } {
  const fire = ITEMS.get(mount.item).fire;
  if (fire?.kind !== "projectile") return { min: 0, max: 0 };
  const projectile = AMMO.find(ammo)?.projectile ?? fire.projectile;
  const key = `${projectile}|${fire.speed}|${mount.at.z}`;
  let r = reaches.get(key);
  if (!r) {
    r = arcRange(PROJECTILES.get(projectile), fire.speed, mount.at.z);
    reaches.set(key, r);
  }
  return r;
}

const pivot = { x: 0, y: 0 };

/**
 * What a mortar at `e` (its mount `index`) could shell for `s`'s team, nearest first: enemies its team sees now or saw
 * within OPERATOR.memory s, inside the tube's reach, not under a roof (a shell bursts up on it: sim/roofs.ts), with
 * none of `s`'s friends within its blast and dispersion.
 */
export function mortarTargets(ctx: SimContext, s: Soldier, e: CrewedEntity, index: number): Vec2[] {
  const mount = crewOf(e)?.mounts[index];
  const m = e.mounts[index];
  if (!mount || !m) return [];
  const fire = ITEMS.get(mount.item).fire;
  const st = ctx.state;
  const reach = reachOf(mount, m.item.ammo);
  pivotOf(e, mount, pivot);
  const projectile = PROJECTILES.get(AMMO.find(m.item.ammo)?.projectile ?? (fire?.kind === "projectile" ? fire.projectile : ""));
  const blast = projectile.payload.kind === "blast" ? projectile.payload.radius : 3;
  const out: (Vec2 & { d: number })[] = [];
  for (const o of st.soldiers) {
    if (!o.alive || !hostile(st, s, o)) continue;
    const seen = sightingOf(st, s.team, o.id);
    if (!seen || (!seen.seen && st.time - seen.at > OPERATOR.memory)) continue;
    const d = smath.hypot(seen.x - pivot.x, seen.y - pivot.y);
    if (d < reach.min + 2 || d > reach.max - 2 || underRoof(ctx.map, seen.x, seen.y)) continue;
    const safe = blast + (fire?.kind === "projectile" && fire.dispersion ? dispersionAt(fire.dispersion, d) : 0);
    if (st.soldiers.some((f) => f.alive && f.id !== o.id && friendly(st, s, f) && smath.hypot(f.x - seen.x, f.y - seen.y) < safe)) continue;
    out.push({ x: seen.x, y: seen.y, d });
  }
  return out.sort((a, b) => a.d - b.d);
}

/** A press: the button down this tick only if it was up last tick. */
const edge = (s: Soldier, bit: number): number => ((s.buttons & bit) !== 0 ? 0 : bit);

/** Aim `s` at (x, y) from where it stands. */
function aimAt(s: Soldier, x: number, y: number, buttons: number, error = 0): Command {
  return { moveX: 0, moveY: 0, aimAngle: smath.atan2(y - s.y, x - s.x) + error, aimDist: Math.max(1, smath.hypot(x - s.x, y - s.y)), buttons, slot: -1 };
}

/** Get up and leave the gun (E), and leave emplacements alone for a while. */
function leave(s: Soldier, b: BotBrain): Command {
  b.manCooldown = OPERATOR.cooldown;
  b.manGoal = -1;
  b.manIdle = 0;
  return { moveX: 0, moveY: 0, aimAngle: s.aim, aimDist: 4, buttons: edge(s, BUTTON.Use), slot: -1 };
}

/** A seated bot's command: its gun's (a machine gun's gunner, a mortar's crew). */
export function operate(ctx: SimContext, s: Soldier, b: BotBrain): Command {
  const seated = seatedIn(ctx, s);
  const index = seated?.crew.seats[s.seatIndex]?.mounts[0];
  if (!seated || index === undefined) return leave(s, b);
  const d = difficultyOf(ctx.state.rules, s);
  return shells(seated.crew as EmplacementDef) ? crew(ctx, s, b, seated.e, index) : gunner(ctx, s, b, seated.e, seated.crew as EmplacementDef, index, d);
}

/** The enemy a gunner fights: one it sees in the arc, else one its team sees now in the arc, near and in sight of the gun. */
function gunnerTarget(ctx: SimContext, s: Soldier, e: CrewedEntity, def: EmplacementDef, index: number): Soldier | null {
  const seen = visibleEnemy(ctx, s);
  if (seen && bears(e, def, index, seen.x, seen.y)) return seen;
  const st = ctx.state;
  let best: Soldier | null = null;
  let bestD = Infinity;
  let eye: Eye | null = null;
  for (const o of st.soldiers) {
    if (!o.alive || !hostile(st, s, o) || !sightingOf(st, s.team, o.id)?.seen) continue;
    const dist = smath.hypot(o.x - s.x, o.y - s.y);
    if (dist > OPERATOR.teamReach || dist >= bestD || !bears(e, def, index, o.x, o.y)) continue;
    // In line of sight from the gun: the perception service's line between their eyes (walls; smoke, unless it sees heat).
    if (!eyeToEye(ctx, (eye ??= eyeOf(ctx, s)), s, o)) continue;
    best = o;
    bestD = dist;
  }
  return best;
}

/**
 * Flanked: an enemy it knows of close by, outside its gun's arc — one it sees, or what its memory leads to lately (a
 * sound, or where it lost someone: sim/bot-memory.ts). It gets off the gun; it does not fire at a sound.
 */
function flanked(ctx: SimContext, s: Soldier, b: BotBrain, e: CrewedEntity, def: EmplacementDef, index: number): boolean {
  const seen = visibleEnemy(ctx, s);
  if (seen && smath.hypot(seen.x - s.x, seen.y - s.y) < OPERATOR.flank && !bears(e, def, index, seen.x, seen.y)) return true;
  const lead = b.mode === "search" ? leadOf(b.memory) : null;
  if (!lead || ctx.state.time - lead.at >= OPERATOR.heard) return false;
  return smath.hypot(lead.x - s.x, lead.y - s.y) < OPERATOR.flank && !bears(e, def, index, lead.x, lead.y);
}

/** A machine gun's gunner. */
function gunner(ctx: SimContext, s: Soldier, b: BotBrain, e: CrewedEntity, def: EmplacementDef, index: number, d: BotDifficultyDef): Command {
  if (flanked(ctx, s, b, e, def, index)) return leave(s, b);
  const m = e.mounts[index]!;
  const target = gunnerTarget(ctx, s, e, def, index);
  if (!target) {
    b.manIdle += TICK_DT;
    if (b.targetId >= 0 && b.mode === "engage") b.mode = "patrol";
    b.targetId = -1;
    if (b.manIdle > OPERATOR.idle) return leave(s, b);
    // Watching its sector: a slow sweep across the arc.
    const sweep = e.angle + smath.sin(ctx.state.time * 0.35 + s.id) * def.mounts[index]!.arc * 0.6;
    return { moveX: 0, moveY: 0, aimAngle: sweep, aimDist: 20, buttons: 0, slot: -1 };
  }
  b.manIdle = 0;
  if (b.targetId !== target.id) {
    b.targetId = target.id;
    b.mode = "engage";
    b.reactTimer = randomRange(ctx.state, d.react[0], d.react[1]);
    b.aimError = d.aimErrorStart;
    b.burstLeft = 0;
    b.burstTimer = 0;
  }
  const reacted = b.reactTimer <= 0;
  b.reactTimer = Math.max(0, b.reactTimer - TICK_DT);
  b.aimError = Math.max(d.aimErrorMin, b.aimError * smath.exp(-d.aimSettle * TICK_DT));
  const error = (b.aimError + blindness(s) * 0.3) * smath.sin(ctx.state.time * d.aimSway + s.id * 1.7);
  // Locked hot or its box off: down behind the bags until it is ready again.
  const item = m.item;
  if (item.locked || m.reloadStage !== "idle") {
    b.burstLeft = 0;
    return aimAt(s, target.x, target.y, BUTTON.Crouch, error);
  }
  // Bursts: a round of the burst went last tick (the gun's own clock); an empty burst starts a pause — a long one to
  // let a hot barrel cool (down behind the bags meanwhile).
  const heat = ITEMS.get(item.def).heat;
  if (b.burstLeft > 0 && m.sinceShot === 0) {
    b.burstLeft--;
    if (b.burstLeft === 0) b.burstTimer = randomRange(ctx.state, OPERATOR.pause[0], OPERATOR.pause[1]);
  } else if (b.burstLeft === 0) b.burstTimer = Math.max(0, b.burstTimer - TICK_DT);
  if (heat && item.heat >= OPERATOR.hot) {
    b.burstLeft = 0;
    b.burstTimer = Math.max(b.burstTimer, (item.heat - OPERATOR.coolTo) / heat.coolPerSecond);
  }
  if (b.burstLeft === 0 && b.burstTimer > 1.2) return aimAt(s, target.x, target.y, BUTTON.Crouch, error);
  const on = Math.abs(angleDiff(m.yaw, bearing(e, def, index, target.x, target.y))) <= smath.atan2(target.radius, Math.max(1, smath.hypot(target.x - s.x, target.y - s.y))) + b.aimError + 0.01;
  if (ctx.state.rules.botsFire && reacted && on && b.burstLeft === 0 && b.burstTimer <= 0) b.burstLeft = Math.round(randomRange(ctx.state, OPERATOR.burst[0], OPERATOR.burst[1]));
  const fire = ctx.state.rules.botsFire && reacted && on && b.burstLeft > 0 ? BUTTON.Fire : 0;
  return aimAt(s, target.x, target.y, fire, error);
}

/** Where (x, y) lies from mount `index`'s pivot (rad). */
function bearing(e: CrewedEntity, def: EmplacementDef, index: number, x: number, y: number): number {
  pivotOf(e, def.mounts[index]!, pivot);
  return smath.atan2(y - pivot.y, x - pivot.x);
}

/** A mortar's crew. */
function crew(ctx: SimContext, s: Soldier, b: BotBrain, e: CrewedEntity, index: number): Command {
  const near = visibleEnemy(ctx, s);
  if (near && smath.hypot(near.x - s.x, near.y - s.y) < OPERATOR.danger) return leave(s, b);
  const targets = mortarTargets(ctx, s, e, index);
  const def = crewOf(e) as EmplacementDef | null;
  const target = targets[0];
  if (!target || !def) {
    b.manIdle += TICK_DT;
    return b.manIdle > OPERATOR.idle ? leave(s, b) : { moveX: 0, moveY: 0, aimAngle: s.aim, aimDist: Math.max(4, e.mounts[index]!.aimDist), buttons: 0, slot: 0 };
  }
  b.manIdle = 0;
  const m = e.mounts[index]!;
  const laid = Math.abs(angleDiff(m.yaw, bearing(e, def, index, target.x, target.y))) <= OPERATOR.laid;
  const ready = m.fireCooldown <= 0 && m.reloadStage === "idle" && m.item.mag > 0 && !m.item.locked;
  const fire = ctx.state.rules.botsFire && laid && ready ? edge(s, BUTTON.Fire) : 0;
  return { ...aimAt(s, target.x, target.y, fire), slot: 0 };
}
