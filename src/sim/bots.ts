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
 *   weapon's range, back off when too close. Reload when empty; scope what
 *   scopes. How far a weapon reaches, the range it likes and its bursts are
 *   the item's hints (`ItemDef.bot`); which one is in hand is `weaponChoice`,
 *   over everything the bot carries.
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
import { CATEGORIES, ITEMS } from "./content";
import { behaviourOf } from "./items/behaviours";
import { BEST, carried, held, heldDef, inCategory, type ItemInstance } from "./items/inventory";
import { fireOf } from "./items/modes";
import type { BotHints, ItemDef } from "./items/types";
import { heldItem } from "./loadout";
import { nextRandom, randomRange } from "./random";
import { canReload, isReloading } from "./items/reload";
import { charged } from "./items/trigger";
import type { BotBrain, SimRules, Soldier } from "./state";
import { SOLDIER_RADIUS, TICK_DT } from "./types";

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
  // (Rounds per burst, the range it likes, how far it opens fire from and a blade's reach are each item's hints: ItemDef.bot.)
  /** Seconds between bursts, and of each strafe. */
  pause: [0.3, 0.7] as Span,
  strafe: [0.35, 0.8] as Span,
  /**
   * A bot on a backup gun (a better one it carries is out of reach: the Scattergun on a long sightline) takes the
   * better one back inside this share of its fire range.
   */
  swapBack: 0.75,
  /** Closer than this (m) it backs off. */
  tooClose: 2.5,
  /** Shoot only below this share of the weapon's run speed (where moving costs no accuracy). */
  fireSpeed: 0.55,
  /** Search: give up after this long; look round this long at the spot, turning this fast (rad/s). */
  searchTime: 7,
  lookAround: 1.5,
  lookRate: 2.5,
  /** Out of a fight, reload below this share of the magazine. */
  reloadBelow: 0.4,
} as const;

/**
 * What a bot makes of an item without hints (a grenade, bare hands, a test's): it likes 15 m, fires it from any
 * range, one round a burst — and never chooses it to fight with (role "none").
 */
const NO_HINTS: BotHints = { range: 15, fireRange: Infinity, burst: [1, 1], role: "none" };

/** An item's bot hints (NO_HINTS without). */
export const hintsOf = (def: ItemDef): BotHints => def.bot ?? NO_HINTS;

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
  const arms = armoury(s, ctx.state.rules);
  // Flashed past the limit: blind panic. Once it wears off, a fresh start (sim/bot-blind.ts).
  if (isBlinded(s)) return command(ctx, s, b, panic(ctx, s, b), null, arms);
  if (b.mode === "blind") recover(ctx, b);
  const target = visibleEnemy(ctx, s);
  if (target) acquire(ctx, b, target);
  else if (b.mode === "engage") lose(ctx, b);
  const intent = target ? combat(ctx, s, b, target, arms) : b.mode === "search" ? search(ctx, s, b) : patrol(ctx, s, b);
  return command(ctx, s, b, intent, target, arms);
}

/** An intent made a command: its stance, moving round what is in the way, turning at its (blinded) rate, the trigger, the weapon. */
function command(ctx: SimContext, s: Soldier, b: BotBrain, intent: Intent, target: Soldier | null, arms: Armoury): Command {
  const rules = ctx.state.rules;
  // Crouch or stand (sim/bot-stance.ts): it may hold the fire (a covered target) and the feet (shooting far).
  const crouch = botStance(ctx, s, b, intent, target, hintsOf(heldDef(s)).range);
  const move = unstick(ctx, s, b, intent.move.x, intent.move.y);
  const aim = turn(s.aim, intent.aim, BOT.turnRate * turnScale(blindness(s)) * statusMod(s, "turn") * TICK_DT);
  let buttons = intent.buttons | crouch;
  if (intent.fire && Math.abs(angleDiff(aim, intent.exact)) <= intent.tolerance) buttons |= trigger(s);
  if (!target) buttons |= tidy(s, rules);
  buttons |= lamp(s, rules);
  const item = weaponChoice(s, arms, target ? Math.hypot(target.x - s.x, target.y - s.y) : 0);
  return { moveX: move.x, moveY: move.y, aimAngle: aim, aimDist: intent.aimDist, buttons, slot: -1, item };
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

function combat(ctx: SimContext, s: Soldier, b: BotBrain, t: Soldier, arms: Armoury): Intent {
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
  const hints = hintsOf(def);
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
  const inRange = dist <= hints.fireRange;
  const ready = st.rules.botsFire && reacted && s.drawTimer <= 0 && loaded && inRange && dist <= strikeReach(def, hints);
  if (ready && b.burstLeft === 0 && b.burstTimer <= 0) b.burstLeft = randomSpan(ctx, hints.burst);
  const shooting = ready && b.burstLeft > 0;
  const slow = Math.hypot(s.vx, s.vy) <= def.runSpeed * BOT.fireSpeed;
  // On a backup gun because the better one is out of reach (weaponChoice), it walks in as it shoots (walking keeps it accurate).
  const pressing = shooting && !melee && backup(arms) !== null;
  const hold = !reacted || (shooting && !melee && !pressing);
  let buttons = pressing ? BUTTON.Walk : 0;
  if (!melee && item && item.mag === 0 && !isReloading(s)) buttons |= edge(s, BUTTON.Reload);
  if (def.alt?.kind === "zoom" && s.scope === 0 && s.drawTimer <= 0 && !isReloading(s)) buttons |= edge(s, BUTTON.Alt);
  return {
    move: hold ? ZERO : pressing ? { x: dx / dist, y: dy / dist } : strafe(ctx, s, b, dx / dist, dy / dist, dist, def, arms),
    aim: exact + error * Math.sin(st.time * BOT.aimSway + s.id * 1.7),
    aimDist: dist,
    fire: shooting && (slow || melee),
    exact,
    tolerance: error + Math.atan2(t.radius, dist) + 0.005,
    buttons,
  };
}

/** Between bursts: sidestep across the line of fire, closing in or backing off by range. */
function strafe(ctx: SimContext, s: Soldier, b: BotBrain, ux: number, uy: number, dist: number, def: ItemDef, arms: Armoury): Vec2 {
  b.strafeTimer -= TICK_DT;
  if (b.strafeTimer <= 0) {
    const r = nextRandom(ctx.state);
    b.strafe = r < 0.42 ? -1 : r < 0.84 ? 1 : 0;
    b.strafeTimer = randomRange(ctx.state, BOT.strafe[0], BOT.strafe[1]);
  }
  // On a backup gun while the better one is out of reach, it keeps closing in to the better one's range.
  const better = backup(arms);
  const hints = hintsOf(def);
  const want = Math.min(hints.range, better ? hintsOf(ITEMS.get(better.def)).range : Infinity);
  // Out of its gun's reach (or on a backup because the better gun is) it rushes in, weaving only a little.
  const far = dist > hints.fireRange || (better !== null && dist > want);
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

/** How close a bot must be to use what is in hand (m, centre to centre): a blade's hint, else its swing's reach to a body's edge; no limit for the rest. */
function strikeReach(def: ItemDef, hints: BotHints): number {
  if (hints.reach !== undefined) return hints.reach;
  return def.fire?.kind === "melee" ? def.fire.reach + SOLDIER_RADIUS : Infinity;
}

/**
 * The trigger for what is in hand: held down for one that fires while held (automatic fire, a blade), pressed afresh
 * for the rest — and a charge fired on release held until it is full, then let go.
 */
function trigger(s: Soldier): number {
  // As the item's mode makes it (a fire selector's burst is tapped).
  const fire = fireOf(heldDef(s), held(s));
  const press = fire ? behaviourOf(fire).botPress(fire) : "tap";
  if (press === "hold") return BUTTON.Fire;
  if (press === "charge") return fire && "trigger" in fire && charged(s, fire.trigger) ? 0 : BUTTON.Fire;
  return edge(s, BUTTON.Fire);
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
 * A bot's weapons: what it carries whose hints say "fight" — its guns it can
 * use (rounds to fire, or infinite ammo), best first (the primary, a heavy
 * weapon, the sidearm: the inventory's BEST order), and its first blade.
 */
interface Armoury {
  readonly guns: readonly ItemInstance[];
  readonly blade: ItemInstance | null;
  /** When a gun of its own is in hand (usable or not), how many of `guns` rank above it; else -1. */
  readonly inHand: number;
}

function armoury(s: Soldier, rules: SimRules): Armoury {
  const guns: ItemInstance[] = [];
  let blade: ItemInstance | null = null;
  let inHand = -1;
  for (const category of BEST) {
    for (const it of inCategory(s, CATEGORIES.get(category).index)) {
      const def = ITEMS.get(it.def);
      if (def.bot?.role !== "fight") continue;
      if (def.fire?.kind === "melee") {
        if (carried(it, rules)) blade ??= it;
        continue;
      }
      if (it.uid === s.hand) inHand = guns.length;
      if (carried(it, rules) && (!def.ammo || it.mag > 0 || it.reserve > 0 || rules.infiniteAmmo)) guns.push(it);
    }
  }
  return { guns, blade, inHand };
}

/** The better gun a bot on a backup is closing in to use (its best, when a lesser gun is in hand), or null. */
const backup = (arms: Armoury): ItemInstance | null => (arms.inHand > 0 ? arms.guns[0]! : null);

/**
 * The item a bot wants in hand (`Command.item`; -1: what it holds): the first
 * of its guns, best first, whose fire range reaches a target `dist` metres
 * off — one better than the gun in hand only well inside its reach
 * (BOT.swapBack), so it does not flap at the edge — else the last of them (a
 * backup it closes in with: the sidearm, when the Scattergun cannot reach);
 * with no gun to use, its blade. With a pin out it keeps what it holds.
 */
function weaponChoice(s: Soldier, arms: Armoury, dist: number): number {
  if (s.grenadeHold !== 0) return -1;
  const { guns } = arms;
  let want: ItemInstance | null = null;
  for (let i = 0; i < guns.length && !want; i++) {
    const reach = hintsOf(ITEMS.get(guns[i]!.def)).fireRange * (arms.inHand > i ? BOT.swapBack : 1);
    if (dist <= reach) want = guns[i]!;
  }
  want ??= guns.at(-1) ?? arms.blade;
  return want && want.uid !== s.hand ? want.uid : -1;
}

const randomSpan = (ctx: SimContext, [lo, hi]: Span): number => lo + Math.floor(nextRandom(ctx.state) * (hi - lo + 1));
