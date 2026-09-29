/**
 * Bots (PLAN §4 "Targets and bots"): each tick, before anyone moves, every
 * living bot turns what it knows (its brain, in the state) into a Command,
 * inside the sim — so a server runs them exactly as the sandbox does. A
 * command given to a bot from outside drives it instead (a puppet: tests,
 * replays). `rules.botsAi` off leaves bots standing; `rules.botsFire` off
 * lets them aim but never shoot.
 *
 * The state machine:
 * - **patrol**: walk to a random patrol point (waypoints and spawns) along an
 *   A* path, looking where it walks; then pick another.
 * - **engage** (an enemy in sight, sim/bot-senses.ts): react after 250–400 ms
 *   (250–300 ms on a target just lost), turn at BOT.turnRate, aim with an
 *   error that starts at aimErrorStart and shrinks while the target stays in
 *   sight (swaying slowly either side). Fire bursts — stop first, so the shots
 *   land (counter-strafe) — and strafe between them; close in when out of the
 *   weapon's range, back off when too close. Reload when empty; scope the
 *   Longshot.
 * - **search**: go to where the enemy was last seen or heard, look round,
 *   and after BOT.searchTime give up and patrol.
 * - **blind** (a flashbang, sim/bot-blind.ts): a partly blinded bot sees a
 *   smaller screen, aims worse and turns slower; a fully blinded one panics
 *   (may spray, turns away, staggers back), then searches with a fresh
 *   reaction plus a daze.
 * Dying, dropping the gun and respawning are the soldiers' rules; a bot comes
 * back with a fresh mind (sim/respawn.ts).
 */
import { angleDiff, wrapAngle, type Vec2 } from "../core/math";
import { blindAimError, isBlinded, panic, recover, turnScale } from "./bot-blind";
import { navigate, patrolPoints, setGoal, unstick, NAV, type Steer } from "./bot-nav";
import { visibleEnemy } from "./bot-senses";
import { botStance } from "./bot-stance";
import { BUTTON, idleCommand, type Command } from "./command";
import type { SimContext } from "./context";
import { blindness, statusMod } from "./damage/status";
import { CATEGORIES } from "./content";
import { behaviourOf } from "./items/behaviours";
import { handCategory, heldDef, pickOf } from "./items/inventory";
import type { ItemDef } from "./items/types";
import { heldItem } from "./loadout";
import { nextRandom, randomRange } from "./random";
import { canReload, isReloading } from "./items/reload";
import type { BotBrain, SimRules, Soldier } from "./state";
import { TICK_DT, type GunId } from "./types";

type Span = readonly [number, number];

export const BOT = {
  /** Seconds before a bot that sees an enemy starts shooting (PLAN §4: 250–400 ms). */
  react: [0.25, 0.4] as Span,
  /** Seeing the same enemy again within `reacquire` seconds: the quick end of that range, never quicker. */
  reactAgain: [0.25, 0.3] as Span,
  reacquire: 2,
  /** Turn rate (rad/s). */
  turnRate: 6,
  /** Aim error (rad): on first sight, on a quick re-sight, the floor, and how fast it settles (1/s). */
  aimErrorStart: 0.14,
  aimErrorReacquire: 0.05,
  aimErrorMin: 0.012,
  aimSettle: 1.6,
  /** How fast the error sways from side to side (rad/s). */
  aimSway: 2.3,
  /** Rounds per burst, by weapon. */
  burst: { carbine: [3, 6], sidearm: [2, 3], scattergun: [1, 1], longshot: [1, 1], knife: [1, 1] } as Readonly<Record<GunId | "knife", Span>>,
  /** Seconds between bursts, and of each strafe. */
  pause: [0.3, 0.7] as Span,
  strafe: [0.35, 0.8] as Span,
  /** Distance a bot likes to fight at, by weapon (it closes in beyond it), and too close (it backs off). */
  range: { carbine: 22, sidearm: 14, scattergun: 4, longshot: 45, knife: 0 } as Readonly<Record<GunId | "knife", number>>,
  /**
   * Farthest a bot opens fire from, by weapon: beyond it the gun does next to
   * nothing (the Scattergun's pellets fall off, the sidearm's spread), so it
   * holds its fire and closes in at a run instead of standing to shoot.
   */
  fireRange: { carbine: 60, sidearm: 30, scattergun: 13, longshot: 90, knife: 60 } as Readonly<Record<GunId | "knife", number>>,
  /** A bot on its sidearm (its primary out of reach) takes the primary back inside this share of its reach. */
  swapBack: 0.75,
  tooClose: 2.5,
  /** Shoot only below this share of the weapon's run speed (where moving costs no accuracy). */
  fireSpeed: 0.55,
  /** Knife reach (m, centre to centre). */
  knifeReach: 1.25,
  /** Search: give up after this long; look round this long at the spot, turning this fast (rad/s). */
  searchTime: 7,
  lookAround: 1.5,
  lookRate: 2.5,
  /** Out of a fight, reload below this share of the magazine. */
  reloadBelow: 0.4,
} as const;

/** The categories a bot fights with, by index (P3c: bots choose among any items by their hints). */
const PRIMARY = CATEGORIES.get("primary").index;
const SIDEARM = CATEGORIES.get("secondary").index;
const MELEE = CATEGORIES.get("melee").index;

/** What a bot wants this tick, before turning limits and the trigger. */
export interface Intent {
  move: Vec2;
  aim: number;
  aimDist: number;
  /** Wants the trigger down, if the aim is within `tolerance` of `exact` (the true direction to the target). */
  fire: boolean;
  exact: number;
  tolerance: number;
  /** Other buttons (reload, scope). */
  buttons: number;
}

const ZERO: Vec2 = { x: 0, y: 0 };

/**
 * Commands for every living bot that was not given one this tick. With the AI
 * off a bot stands still (no command), except to switch its flashlight to
 * what `rules.botFlashlights` asks (night).
 */
export function botCommands(ctx: SimContext, given: ReadonlyMap<number, Command>): Map<number, Command> {
  const out = new Map<number, Command>();
  const rules = ctx.state.rules;
  for (const s of ctx.state.soldiers) {
    if (!s.bot || !s.alive || given.has(s.id)) continue;
    if (rules.botsAi) out.set(s.id, think(ctx, s, s.bot));
    else if (s.flashlight !== rules.botFlashlights) out.set(s.id, { ...idleCommand(s.aim), buttons: lamp(s, rules) });
  }
  return out;
}

function think(ctx: SimContext, s: Soldier, b: BotBrain): Command {
  // Flashed past the limit: blind panic. Once it wears off, a fresh start (sim/bot-blind.ts).
  if (isBlinded(s)) return command(ctx, s, b, panic(ctx, s, b), null);
  if (b.mode === "blind") recover(ctx, b);
  const target = visibleEnemy(ctx, s);
  if (target) acquire(ctx, b, target);
  else if (b.mode === "engage") lose(ctx, b);
  const intent = target ? combat(ctx, s, b, target) : b.mode === "search" ? search(ctx, s, b) : patrol(ctx, s, b);
  return command(ctx, s, b, intent, target);
}

/** An intent made a command: its stance, moving round what is in the way, turning at its (blinded) rate, the trigger. */
function command(ctx: SimContext, s: Soldier, b: BotBrain, intent: Intent, target: Soldier | null): Command {
  const rules = ctx.state.rules;
  // Crouch or stand (sim/bot-stance.ts): it may hold the fire (a covered target) and the feet (shooting far).
  const crouch = botStance(ctx, s, b, intent, target, BOT.range[heldDef(s).id as GunId | "knife"] ?? 0);
  const move = unstick(ctx, s, b, intent.move.x, intent.move.y);
  const aim = turn(s.aim, intent.aim, BOT.turnRate * turnScale(blindness(s)) * statusMod(s, "turn") * TICK_DT);
  let buttons = intent.buttons | crouch;
  if (intent.fire && Math.abs(angleDiff(aim, intent.exact)) <= intent.tolerance) buttons |= trigger(s);
  if (!target) buttons |= tidy(s, rules);
  buttons |= lamp(s, rules);
  return { moveX: move.x, moveY: move.y, aimAngle: aim, aimDist: intent.aimDist, buttons, slot: weaponSlot(s, rules, target ? Math.hypot(target.x - s.x, target.y - s.y) : 0) };
}

/** An enemy came into sight: engage it, after a reaction. */
function acquire(ctx: SimContext, b: BotBrain, t: Soldier): void {
  if (b.mode === "engage" && b.targetId === t.id) return;
  const again = b.targetId === t.id && b.lostTimer < BOT.reacquire;
  b.mode = "engage";
  b.targetId = t.id;
  const react = again ? BOT.reactAgain : BOT.react;
  // Just over a flash: the daze comes on top, once.
  b.reactTimer = randomRange(ctx.state, react[0], react[1]) + b.dazeTimer;
  b.dazeTimer = 0;
  b.aimError = again ? Math.max(b.aimError, BOT.aimErrorReacquire) : BOT.aimErrorStart;
  b.burstLeft = 0;
  b.burstTimer = 0;
  b.strafeTimer = 0;
  b.lostTimer = 0;
  b.stuckCount = 0;
}

/** The enemy went out of sight: search where it was (or patrol, if it died). */
function lose(ctx: SimContext, b: BotBrain): void {
  const t = ctx.state.soldiers.find((o) => o.id === b.targetId);
  b.burstLeft = 0;
  b.stuckCount = 0;
  if (!t || !t.alive) {
    toPatrol(b);
    return;
  }
  b.mode = "search";
  b.lostTimer = 0;
}

function toPatrol(b: BotBrain): void {
  b.mode = "patrol";
  b.targetId = -1;
  b.dazeTimer = 0;
  setGoal(b, -1, -1);
}

function combat(ctx: SimContext, s: Soldier, b: BotBrain, t: Soldier): Intent {
  const st = ctx.state;
  const dx = t.x - s.x;
  const dy = t.y - s.y;
  const dist = Math.max(1e-6, Math.hypot(dx, dy));
  const exact = Math.atan2(dy, dx);
  b.lastKnownX = t.x;
  b.lastKnownY = t.y;
  b.lostTimer = 0;
  b.aimError = Math.max(BOT.aimErrorMin, b.aimError * Math.exp(-BOT.aimSettle * TICK_DT));
  // A whiteout (a flash off to the side, or one wearing off) makes the aim wander much further.
  const error = b.aimError + blindAimError(blindness(s));
  // Judged before this tick's share is spent, so the first shot never comes before the reaction drawn.
  const reacted = b.reactTimer <= 0;
  b.reactTimer = Math.max(0, b.reactTimer - TICK_DT);
  const def = heldDef(s);
  const item = heldItem(s);
  // The burst clock: a shot last tick uses up a round of the burst; an empty burst starts a pause.
  if (b.burstLeft > 0 && s.sinceShot === 0) {
    b.burstLeft--;
    if (b.burstLeft === 0) b.burstTimer = randomRange(st, BOT.pause[0], BOT.pause[1]);
  } else if (b.burstLeft === 0) {
    b.burstTimer = Math.max(0, b.burstTimer - TICK_DT);
  }
  const melee = def.fire?.kind === "melee";
  const loaded = melee || (item !== null && item.mag > 0 && !isReloading(s));
  const inRange = dist <= (BOT.fireRange[def.id as GunId | "knife"] ?? Infinity);
  const ready = st.rules.botsFire && reacted && s.drawTimer <= 0 && loaded && inRange && (!melee || dist <= BOT.knifeReach);
  if (ready && b.burstLeft === 0 && b.burstTimer <= 0) b.burstLeft = randomSpan(ctx, BOT.burst[def.id as GunId | "knife"] ?? [1, 1]);
  const shooting = ready && b.burstLeft > 0;
  const slow = Math.hypot(s.vx, s.vy) <= def.runSpeed * BOT.fireSpeed;
  // On its sidearm because the primary is out of reach (weaponSlot), it walks in as it shoots (walking keeps it accurate).
  const pressing = shooting && !melee && handCategory(s) === SIDEARM && primaryUsable(s, st.rules);
  const hold = !reacted || (shooting && !melee && !pressing);
  let buttons = pressing ? BUTTON.Walk : 0;
  if (!melee && item && item.mag === 0 && !isReloading(s)) buttons |= edge(s, BUTTON.Reload);
  if (def.alt?.kind === "zoom" && s.scope === 0 && s.drawTimer <= 0 && !isReloading(s)) buttons |= edge(s, BUTTON.Alt);
  return {
    move: hold ? ZERO : pressing ? { x: dx / dist, y: dy / dist } : strafe(ctx, s, b, dx / dist, dy / dist, dist, def),
    aim: exact + error * Math.sin(st.time * BOT.aimSway + s.id * 1.7),
    aimDist: dist,
    fire: shooting && (slow || melee),
    exact,
    tolerance: error + Math.atan2(t.radius, dist) + 0.005,
    buttons,
  };
}

/** Between bursts: sidestep across the line of fire, closing in or backing off by range. */
function strafe(ctx: SimContext, s: Soldier, b: BotBrain, ux: number, uy: number, dist: number, def: ItemDef): Vec2 {
  b.strafeTimer -= TICK_DT;
  if (b.strafeTimer <= 0) {
    const r = nextRandom(ctx.state);
    b.strafe = r < 0.42 ? -1 : r < 0.84 ? 1 : 0;
    b.strafeTimer = randomRange(ctx.state, BOT.strafe[0], BOT.strafe[1]);
  }
  // On the sidearm while the primary is out of reach, it keeps closing in to the primary's range.
  const rules = ctx.state.rules;
  const primary = handCategory(s) === SIDEARM && primaryUsable(s, rules) ? (pickOf(s, PRIMARY, rules)?.def as GunId | undefined) : undefined;
  const want = Math.min(BOT.range[def.id as GunId | "knife"] ?? 15, primary ? (BOT.range[primary] ?? Infinity) : Infinity);
  // Out of its gun's reach (or on the sidearm because the primary is) it rushes in, weaving only a little.
  const far = dist > (BOT.fireRange[def.id as GunId | "knife"] ?? Infinity) || (primary !== undefined && dist > want);
  const approach = far ? 1 : def.fire?.kind === "melee" || dist > want ? 0.8 : dist < BOT.tooClose ? -0.8 : 0;
  const side = far ? b.strafe * 0.3 : b.strafe;
  const mx = -uy * side + ux * approach;
  const my = ux * side + uy * approach;
  const len = Math.hypot(mx, my);
  return len > 1e-9 ? { x: mx / len, y: my / len } : ZERO;
}

function search(ctx: SimContext, s: Soldier, b: BotBrain): Intent {
  b.lostTimer += TICK_DT;
  if (b.lostTimer >= BOT.searchTime) {
    toPatrol(b);
    return patrol(ctx, s, b);
  }
  const nav = navigate(ctx, s, b, b.lastKnownX, b.lastKnownY);
  if (nav.failed) {
    toPatrol(b);
    return patrol(ctx, s, b);
  }
  if (nav.arrived) {
    // Look round the spot for a moment, then give up.
    b.lostTimer = Math.max(b.lostTimer, BOT.searchTime - BOT.lookAround);
    return calm(s, s.aim + BOT.lookRate * TICK_DT, ZERO);
  }
  return walk(s, nav);
}

function patrol(ctx: SimContext, s: Soldier, b: BotBrain): Intent {
  b.mode = "patrol";
  if (b.goalX < 0) pickPatrolPoint(ctx, s, b);
  const nav = navigate(ctx, s, b, b.goalX, b.goalY);
  if (nav.arrived || nav.failed) {
    pickPatrolPoint(ctx, s, b);
    return calm(s, s.aim, ZERO);
  }
  return walk(s, nav);
}

/** A random patrol point other than the one it stands at or last headed for. */
function pickPatrolPoint(ctx: SimContext, s: Soldier, b: BotBrain): void {
  const points = patrolPoints(ctx.map);
  const n = points.length;
  const first = Math.floor(nextRandom(ctx.state) * n);
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n;
    const p = points[i]!;
    if (n > 1 && (i === b.waypoint && b.goalX >= 0)) continue;
    if (n > 1 && Math.hypot(p.x - s.x, p.y - s.y) <= NAV.arrive * 2) continue;
    b.waypoint = i;
    setGoal(b, p.x, p.y);
    return;
  }
  setGoal(b, s.x, s.y);
}

const walk = (s: Soldier, nav: Steer): Intent => calm(s, Math.atan2(nav.my, nav.mx), { x: nav.mx, y: nav.my });

const calm = (s: Soldier, aim: number, move: Vec2): Intent => ({ move, aim, aimDist: 4, fire: false, exact: s.aim, tolerance: 0, buttons: 0 });

/** Turn from one angle toward another by at most `max` radians. */
function turn(from: number, to: number, max: number): number {
  const d = angleDiff(from, to);
  return wrapAngle(Math.abs(d) <= max ? from + d : from + Math.sign(d) * max);
}

/** The trigger for what is in hand: held down for one that fires while held (automatic fire, a blade), pressed afresh for the rest. */
function trigger(s: Soldier): number {
  const fire = heldDef(s).fire;
  return fire && behaviourOf(fire).botPress(fire) === "hold" ? BUTTON.Fire : edge(s, BUTTON.Fire);
}

/** A press: the button down this tick only if it was up last tick. */
const edge = (s: Soldier, bit: number): number => ((s.buttons & bit) !== 0 ? 0 : bit);

/** Press F until the flashlight agrees with the rule (on at night). */
const lamp = (s: Soldier, rules: SimRules): number => (s.flashlight !== rules.botFlashlights ? edge(s, BUTTON.Flashlight) : 0);

/** Out of a fight: reload a gun that is running low. */
function tidy(s: Soldier, rules: SimRules): number {
  const ammo = heldDef(s).ammo;
  const item = heldItem(s);
  if (!item || !ammo || isReloading(s) || item.mag >= ammo.magazine * BOT.reloadBelow || !canReload(item, ammo, rules)) return 0;
  return edge(s, BUTTON.Reload);
}

/**
 * The category a bot wants in hand (`Command.slot`): a primary with ammo,
 * else the sidearm, else the knife (-1: already there). A primary that
 * cannot reach a target `dist` metres off (the Scattergun on a long
 * sightline) gives way to the sidearm until the target is well within its
 * reach.
 */
function weaponSlot(s: Soldier, rules: SimRules, dist: number): number {
  const usable = (index: number): boolean => gunUsable(s, index, rules);
  const primary = pickOf(s, PRIMARY, rules)?.def as GunId | undefined;
  const reach = primary ? (BOT.fireRange[primary] ?? Infinity) : Infinity;
  const inHand = handCategory(s);
  // Hysteresis: out past its reach, the sidearm; back to the primary only well inside it.
  const outReached = dist > (inHand === SIDEARM ? reach * BOT.swapBack : reach);
  const want = usable(PRIMARY) && !(outReached && usable(SIDEARM)) ? PRIMARY : usable(SIDEARM) ? SIDEARM : MELEE;
  return inHand === want || s.grenadeHold !== 0 ? -1 : want;
}

/** A gun in that category with rounds to fire (or infinite ammo). */
function gunUsable(s: Soldier, index: number, rules: SimRules): boolean {
  const it = pickOf(s, index, rules);
  return it !== null && (it.mag > 0 || it.reserve > 0 || rules.infiniteAmmo);
}

const primaryUsable = (s: Soldier, rules: SimRules): boolean => gunUsable(s, PRIMARY, rules);

const randomSpan = (ctx: SimContext, [lo, hi]: Span): number => lo + Math.floor(nextRandom(ctx.state) * (hi - lo + 1));
