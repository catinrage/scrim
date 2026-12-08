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
 * - **engage** (an enemy in sight, sim/bot-senses.ts): react after its
 *   difficulty's reaction (Normal: 250–400 ms; 250–300 ms on a target just
 *   lost), turn at its turn rate, aim with an error that starts at
 *   aimErrorStart and shrinks while the target stays in sight (swaying slowly
 *   either side; trailing a moving target by `trackLag`; pulling against the
 *   kick by `recoilControl`). Fire bursts — stop first, so the shots land
 *   (counter-strafe) — and strafe between them; close in when out of the
 *   weapon's range, back off when too close. Reload when empty; scope what
 *   scopes. How far a weapon reaches, the range it likes and its bursts are
 *   the item's hints (`ItemDef.bot`); which one is in hand is `weaponChoice`,
 *   over everything the bot carries.
 * - **search**: go to where its memory leads (sim/bot-memory.ts `leadOf`):
 *   where it last SAW the enemy — pre-aiming the spot, if its difficulty does,
 *   maybe a grenade there first (sim/bot-grenades.ts) — or where it has HEARD
 *   something since, which is only ever a place to walk to and look at; look
 *   round, and after BOT.searchTime give up and patrol.
 * - **blind** (a flashbang, sim/bot-blind.ts): a partly blinded bot sees a
 *   smaller screen, aims worse and turns slower; a fully blinded one panics
 *   (may spray, turns away, staggers back), then searches with a fresh
 *   reaction plus a daze.
 * Dying, dropping the gun and respawning are the soldiers' rules; a bot comes
 * back with a fresh mind (sim/respawn.ts).
 *
 * What it saw and what it heard are different things (docs/plan M2.3): a bot
 * fires — at its foe, blind, or suppressing where its foe went — only at a
 * sight of its own (`BotBrain.memory`, written here as it sees); a sound never
 * gives it a target, an aim or a trigger.
 *
 * How well it does all this is its difficulty (sim/bot-difficulty.ts, data:
 * reaction, aim, spray control, awareness, utility, strafing and crouching);
 * Normal is the bots as they were before the table.
 *
 * A mode's brain may lay a plan over this one (`soldierThink`'s `plan`,
 * sim/bot-plan.ts: Strike's bomb, sim/strike/bot-brain.ts): what it must finish
 * before a fight, and an errand instead of patrolling.
 */
import { angleDiff, wrapAngle, type Vec2 } from "../core/math";
import * as smath from "../core/smath";
import { blindAimError, isBlinded, panic, recover, turnScale } from "./bot-blind";
import { beginNavTick, endNavTick, navigate, patrolPoints, setGoal, NAV, type Steer } from "./bot-nav";
import { unstick } from "./bot-traffic";
import { straightWay, wayRound } from "./bot-close-in";
import { steerClear } from "./bot-hazards";
import { doorPress } from "./bot-doors";
import { foeSeen, isSight, leadOf, see, seenOf, ageOf } from "./bot-memory";
import { investigate, visibleEnemy } from "./bot-senses";
import { brainOf, type BrainDef } from "./brain-registry";
import { armoury, backup, charging, hintsOf, noRanged, refuelChoice, strikeReach, weaponChoice, type Armoury } from "./bot-arms";
import { launchClear, splashChoice } from "./bot-launchers";
import { stunChoice } from "./bot-stun";
import { difficultyOf, type BotDifficultyDef } from "./bot-difficulty";
import { THROW_STAGE, throwStep } from "./bot-grenades";
import { lobStep } from "./bot-lobs";
import { avoidMines, mineInWay, plantStep } from "./bot-mines";
import { heldShield, shieldBash, shieldLetsFire, shieldSwing } from "./bot-shield";
import { goggled, kitEquip, kitStep } from "./bot-kit";
import { botStance, inLineOfFire } from "./bot-stance";
import { manIntent } from "./bot-man";
import { operate } from "./bot-operator";
import { droneBuzz, droneIntent, droneThreat } from "./bot-drone";
import { structureIntent, structureThreat } from "./bot-buildings";
import { siegeTarget } from "./bot-siege";
import { FIGHT, ride, rideIntent } from "./bot-vehicles";
import { orderIntent, orderFeet } from "./bot-orders";
import { scriptOrderFeet, scriptOrderIntent, scriptPreferredTarget, scriptRolePatrolIntent } from "./ai/script-orders";
import type { BotPlan, Errand } from "./bot-plan";
import { BUTTON, idleCommand, type Command } from "./command";
import type { SimContext } from "./context";
import { blindness, statusMod } from "./damage/status";
import { ITEMS } from "./content";
import { behaviourOf } from "./items/behaviour-registry";
import { heldDef, wielded, wieldedDef, type ItemInstance } from "./items/inventory";
import { fireOf } from "./items/modes";
import type { BotHints, ItemDef } from "./items/types";
import { heldItem } from "./loadout";
import { closeLook, openLook } from "./perception/look";
import { traceLine } from "./hitscan";
import { aimedOf, recoilAt } from "./items/spread";
import { botRandom, botRange } from "./random";
import { botLampsOn, botThinks, modeOf } from "./teams/mode-registry";
import { BOMB_PLAN } from "./bot-bomb";
import { actorOf } from "./teams/actors";
import { canReload, isReloading } from "./items/reload";
import { isClip } from "./items/clip";
import { runSpeedOf } from "./items/scoped-speed";
import { charged } from "./items/trigger";
import { wornLamp } from "./lamp";
import type { BotBrain, SimRules, Soldier } from "./state";
import { AIM_HEIGHT, TICK_DT } from "./types";
import { vestPress } from "./bot-vest";
import { scavengeStep } from "./bot-scavenge";
import { swimming } from "./water";

type Span = readonly [number, number];

/**
 * What every bot shares, whatever its difficulty. (Reaction, turning, aim error, pauses between bursts, firing speed
 * and strafing are its difficulty's: sim/bot-difficulty.ts. Rounds per burst, the range it likes, how far it opens fire
 * from and a blade's reach are each item's hints: ItemDef.bot.)
 */
export const BOT = {
  /** Seeing the same enemy again within `reacquire` seconds: its difficulty's quicker reaction, never quicker. */
  reacquire: 2,
  /** Seconds of each strafe. */
  strafe: [0.35, 0.8] as Span,
  /**
   * A bot on a backup gun (a better one it carries is out of reach: the Scattergun on a long sightline) takes the
   * better one back inside this share of its fire range.
   */
  swapBack: 0.75,
  /** Closer than this (m) it backs off. */
  tooClose: 2.5,
  /** Pre-aiming (a difficulty's `preAim`): the spot it last saw its enemy at, when this close (m); farther — or going after a sound — it looks where it walks. */
  preAimRange: 14,
  /** Search: give up after this long; look round this long at the spot, turning this fast (rad/s). */
  searchTime: 7,
  lookAround: 1.5,
  lookRate: 2.5,
  /** Out of a fight, reload below this share of the magazine. */
  reloadBelow: 0.4,
  /** Behind a riot shield it walks in on its foe until this close (m). */
  shieldClose: 3.5,
} as const;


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
  /** Pulled against the kick (rad, in `aim`): the shot leaves `pull` off the aim the trigger is judged on (0: none). */
  pull?: number;
  /** Hold this item (a uid: a grenade to throw), over the weapon choice (-1 or absent: the choice's). */
  item?: number;
  // appended (Phase 5: a mine shot clear, sim/bot-mines.ts)
  /** The aim point's height (m: `Command.aimZ`): a round aimed down at a mine (absent: chest to chest). */
  aimZ?: number;
  // appended (Phase 4: the riot shield, sim/bot-shield.ts)
  /** A shield in hand goes aside, to fire (it has its shot); absent or false: in front. */
  aside?: boolean;
}

const ZERO: Vec2 = { x: 0, y: 0 };

/**
 * Commands for every living bot that was not given one this tick. With the AI
 * off — the rules', or its mode's for it (sim/teams/modes.ts `thinks`: a
 * heist's guards until their brain comes) — a bot stands still (no command),
 * except to switch its flashlight to what `rules.botFlashlights` asks (night).
 */
export function botCommands(ctx: SimContext, given: ReadonlyMap<number, Command>): Map<number, Command> {
  const out = new Map<number, Command>();
  const rules = ctx.state.rules;
  // The drones' buzz, for the bots in earshot (sim/bot-drone.ts: nothing where none flies): a sound, never a target.
  if (rules.botsAi) droneBuzz(ctx);
  // One look for all of them (sim/perception/look.ts): nobody moves while the bots think, so each one's eyes are made
  // once and the line between two of them is traced once, whichever asks.
  openLook(ctx);
  beginNavTick(ctx);
  try {
    if (ctx.state.soldiers.length > NAV.budgetRoster) {
      for (const s of ctx.state.soldiers) ctx.world.touch(s);
    }
    const stagger = ctx.state.soldiers.length > 16;
    for (const s of ctx.state.soldiers) {
      if (!s.bot || !s.alive || given.has(s.id)) continue;
      // Each with its own brain (sim/brains.ts: its mode's for it, else its actor's).
      if (rules.botsAi && botThinks(ctx, s)) {
        // Large rosters (>16): stagger full perception/decision ticks for non-engaging bots on foot (16 Hz)
        // while smoothly coasting along their already-planned path on intervening ticks.
        if (stagger && s.seat < 0 && s.lift <= 0 && !s.hidden && s.bot.mode !== "engage" && (ctx.state.tick + s.id) % 4 !== 0) {
          out.set(s.id, coastPath(s, s.bot));
        } else {
          out.set(s.id, brainOf(ctx, s).think(ctx, s, s.bot));
        }
      } else if (s.flashlight !== botLampsOn(ctx)) out.set(s.id, { ...idleCommand(s.aim), buttons: lamp(ctx, s) });
    }
  } finally {
    endNavTick();
    closeLook(ctx);
  }
  return out;
}

/** Lightweight off-tick command for staggered large-roster bots: follow current waypoint smoothly without re-running perception. */
function coastPath(s: Soldier, b: BotBrain): Command {
  const p = b.path[b.pathIndex];
  if (!p) return idleCommand(s.aim);
  const dx = p.x - s.x;
  const dy = p.y - s.y;
  const d = smath.hypot(dx, dy);
  if (d <= NAV.reach && b.pathIndex < b.path.length - 1) {
    b.pathIndex++;
    const next = b.path[b.pathIndex]!;
    const ndx = next.x - s.x;
    const ndy = next.y - s.y;
    const nd = smath.hypot(ndx, ndy);
    if (nd <= 1e-4) return idleCommand(s.aim);
    return { ...idleCommand(smath.atan2(ndy, ndx)), moveX: ndx / nd, moveY: ndy / nd };
  }
  if (d <= NAV.arrive) return idleCommand(s.aim);
  return { ...idleCommand(smath.atan2(dy, dx)), moveX: dx / d, moveY: dy / d };
}

/**
 * The soldier brain (BRAINS "soldier", sim/brains.ts): this file's state machine. A sound it has heard sends it to
 * look, unless it is fighting.
 */
export const SOLDIER_BRAIN: BrainDef = {
  id: "soldier",
  think: (ctx, s, b) => soldierThink(ctx, s, b, modeOf(ctx).bombs ? BOMB_PLAN : null),
  heard(_ctx, _s, b) {
    if (b.mode !== "engage") investigate(b);
  },
};

/**
 * The soldier brain's tick (see the file's comment), with a mode's plan laid over it (sim/bot-plan.ts: Strike's bomb;
 * null: none — the bots as they always were): what the plan must finish comes before the fight, and its errand,
 * out of one, instead of patrolling (and of searching, when it is firm).
 */
export function soldierThink(ctx: SimContext, s: Soldier, b: BotBrain, plan: BotPlan | null): Command {
  // A search's clock runs whatever else the bot does meanwhile (an order, a gun to man, a seat): searches time out.
  // (Not while it throws at the spot and waits for the blast: that is the search, and it goes on looking after.)
  if (b.mode === "search" && b.throwStage === THROW_STAGE.None) b.lostTimer += TICK_DT;
  // At a gun or a mortar: it works it (sim/bot-operator.ts); in a vehicle, its gun or its wheel (sim/bot-vehicles.ts) —
  // or, a quad's pillion, it fights from the saddle as on its feet, its legs the seat's (`fromSaddle`).
  const rode = s.seat >= 0 ? ride(ctx, s, b) : null;
  if (s.seat >= 0 && rode !== FIGHT) return rode ?? operate(ctx, s, b);
  const out = onFoot(ctx, s, b, plan);
  return s.seat >= 0 ? fromSaddle(out) : out;
}

/** The soldier brain's tick for a soldier with its own legs and hands — or, from a saddle, its own hands (`fromSaddle`). */
function onFoot(ctx: SimContext, s: Soldier, b: BotBrain, plan: BotPlan | null): Command {
  const saddled = s.seat >= 0;
  const arms = armoury(s, ctx.state.rules);
  const d = difficultyOf(ctx.state.rules, s);
  // Flashed past the limit: blind panic. Once it wears off, a fresh start (sim/bot-blind.ts).
  if (isBlinded(s)) return command(ctx, s, b, panic(ctx, s, b), null, arms, d);
  if (b.mode === "blind") recover(ctx, b);
  const target = swimming(s) ? null : scriptPreferredTarget(ctx, s, b, visibleEnemy(ctx, s));
  const siege = !saddled ? siegeTarget(ctx,s,target) : null;
  if(siege){
    const aimed=structureIntent(ctx,s,b,siege.entity,d,arms);
    const out=command(ctx,s,b,aimed,null,arms,d);out.aimZ=aimed.aimZ;return out;
  }
  if (target) {
    acquire(ctx, b, target, d);
    // What it sees goes into its memory (sim/bot-memory.ts): the only thing it ever fires at, now or a moment after.
    see(b.memory, target.id, target.x, target.y, ctx.state.time);
  } else {
    // No soldier in sight, a hostile drone overhead in its sight: it shoots up at it (sim/bot-drone.ts; one it only
    // hears is a sound to go and look at).
    const drone = droneThreat(ctx, s);
    if (drone) {
      const aimed = droneIntent(ctx, s, b, drone, d, arms);
      const out = command(ctx, s, b, aimed, null, arms, d);
      out.aimZ = aimed.aimZ;
      return out;
    }
    // A building that shot it, in its sight (sim/bot-buildings.ts: none unless one hurt it): it shoots back.
    const built = structureThreat(ctx, s, b);
    if (built) {
      const aimed = structureIntent(ctx, s, b, built, d, arms);
      const out = command(ctx, s, b, aimed, null, arms, d);
      out.aimZ = aimed.aimZ;
      return out;
    }
    if (b.mode === "engage") lose(ctx, b);
  }
  // What the plan must finish now (a defuse nearly done: sim/bot-plan.ts) — before its fight and anything else.
  const urgent = plan?.first(ctx, s, b, target, d) ?? null;
  // Out of a fight: a bandage, a medkit, an ammo box for its friends (sim/bot-kit.ts: nothing without them).
  const kit = urgent ? null : kitStep(ctx, s, b, target);
  // A freeze grenade lobbed at a group or a foe holding its spot, or — nothing else to fight with — a grenade that hurts at
  // its foe (sim/bot-lobs.ts: nothing without one); else a grenade
  // where it lost an enemy, if its difficulty throws them (sim/bot-grenades.ts: nothing at Normal).
  const thrown = urgent ? null : (kit ?? lobStep(ctx, s, b, d, target, noRanged(arms)) ?? throwStep(ctx, s, b, d, target));
  // On patrol in a choke point: a mine laid there (sim/bot-mines.ts: nothing without one) — never off a saddle.
  const planted = urgent ? null : (thrown ?? (saddled ? null : plantStep(ctx, s, b, target)));
  // Out of a fight: a server script's tactical order (M11: sim/ai/script-orders.ts) or a player's ping order.
  const ordered = urgent || planted || target ? null : (scriptOrderIntent(ctx, s, b) ?? orderIntent(ctx, s, b));
  // Out of a fight: the plan's errand (sim/bot-plan.ts) — a firm one (the bomb carried, a light raced to) comes before
  // a gun to man or a seat to take.
  const errand = urgent || planted || target || ordered || !plan ? null : plan.errand(ctx, s, b, d);
  // Out of a fight: an emplacement to man, now and then (sim/bot-man.ts: none on a map without them).
  // Or a vehicle's gun, or its wheel for a friend at the gun (sim/bot-vehicles.ts: none on a map without them).
  const man = urgent || planted || target || ordered || errand?.firm ? null : (manIntent(ctx, s, b) ?? rideIntent(ctx, s, b));
  const manned = man ? { ...man, fire: false, exact: s.aim, tolerance: 0 } : null;
  const loot = urgent || planted || target || ordered || errand?.firm ? null : scavengeStep(ctx, s, b, target);
  const planned = scriptOrderFeet(
    ctx,
    s,
    b,
    orderFeet(ctx, s, b, urgent ?? planted ?? (target ? fight(ctx, s, b, target, arms, d, plan) : (ordered ?? loot ?? manned ?? roam(ctx, s, b, d, errand)))),
  );
  // A known enemy mine in its way: shot clear (sim/bot-mines.ts).
  const intent = (planted || urgent ? null : mineInWay(ctx, s, planned, target)) ?? planned;
  const out = command(ctx, s, b, intent, target, arms, d);
  // A blast vest worn: set off among its enemies (sim/bot-vest.ts: nothing without one).
  out.buttons |= vestPress(ctx, s, b);
  // Worn kit: the mask in gas, night vision at night (-1: nothing to toggle — never mid-reload, and in a fight only the mask).
  const equip = kitEquip(ctx, s, target);
  if (equip >= 0) out.equip = equip;
  return out;
}

/** What a pillion's legs, E and the keys that would leave or change its seat do not do (they are the seat's). */
const SADDLE_BARS = BUTTON.Use | BUTTON.Crouch | BUTTON.Drop | BUTTON.Respawn;

/** A command thought on foot, for a soldier fighting from a saddle (a quad's pillion): its aim, its trigger and its hands', no more. */
const fromSaddle = (c: Command): Command => ({ ...c, moveX: 0, moveY: 0, buttons: c.buttons & ~SADDLE_BARS, seat: -1 });

/**
 * Out of a fight with nothing else to do: the plan's errand (sim/bot-plan.ts) — before a search when it is firm, and
 * always before a patrol —, else its search or its patrol.
 */
function roam(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef, errand: Errand | null): Intent {
  if (errand && (errand.firm || b.mode !== "search")) return errand.intent;
  return b.mode === "search" ? search(ctx, s, b, d) : patrol(ctx, s, b, d);
}

/** The fight with `target` — its feet where the plan pushes them, if it does (sim/bot-plan.ts `push`: into a ring under fire). */
function fight(ctx: SimContext, s: Soldier, b: BotBrain, target: Soldier, arms: Armoury, d: BotDifficultyDef, plan: BotPlan | null): Intent {
  const intent = combat(ctx, s, b, target, arms, d);
  const push = plan?.push?.(ctx, s, b, target, d) ?? null;
  if (push) intent.move = push;
  return intent;
}

/** An intent made a command: its stance, moving round what is in the way, turning at its (blinded) rate, the trigger, the weapon. */
function command(ctx: SimContext, s: Soldier, b: BotBrain, intent: Intent, target: Soldier | null, arms: Armoury, d: BotDifficultyDef): Command {
  const rules = ctx.state.rules;
  // Crouch or stand (sim/bot-stance.ts): it may hold the fire (a covered target) and the feet (shooting far).
  const crouch = botStance(ctx, s, b, intent, target, hintsOf(wieldedDef(s)).range, d.crouch);
  // Wide of the enemy mines its team knows (sim/bot-mines.ts).
  const wide = avoidMines(ctx, s, intent.move.x, intent.move.y);
  // Out of, and round, what would hurt it: fire, gas (sim/bot-hazards.ts).
  const move = steerClear(ctx, s, b, unstick(ctx, s, b, wide.x, wide.y));
  const aim = turn(s.aim, intent.aim, d.turnRate * turnScale(blindness(s)) * statusMod(s, "turn") * TICK_DT);
  // A riot shield in hand: aside while it has its shot, in front otherwise (sim/bot-shield.ts).
  let buttons = intent.buttons | crouch | prespin(s, b, target) | shieldSwing(s, intent.aside ?? false);
  // Pulling against the kick, the shot leaves where the aim was before the pull: that is what must be on the target.
  const shot = intent.pull ? aim - intent.pull : aim;
  if (intent.fire && Math.abs(angleDiff(shot, intent.exact)) <= intent.tolerance) buttons |= trigger(s);
  if (!target) buttons |= tidy(s, rules);
  buttons |= lamp(ctx, s);
  // A shut door in its way that it can open: E (and, on patrol, E again behind it — sim/bot-doors.ts).
  buttons |= doorPress(ctx, s, b, move.x, move.y);
  const dist = target ? smath.hypot(target.x - s.x, target.y - s.y) : 0;
  // A taser against a foe it can still stun (sim/bot-stun.ts); a launcher for its blast (a group, a covered foe:
  // sim/bot-launchers.ts); else the best gun for the distance.
  const stun = stunChoice(s, arms, target, dist);
  const splash = stun >= 0 ? stun : splashChoice(ctx, s, arms, target, dist);
  // Out of a fight, a blade that runs on fuel is taken up to be refuelled when its tank is low (`tidy` reloads it).
  const prefer = splash < 0 && !target ? refuelChoice(s, arms, rules, BOT.reloadBelow) : splash;
  // (A chainsaw is charged with only where the way to the foe is straight: across a low wall, a gun if it has one.)
  const blocked = target !== null && arms.charger !== null && arms.guns.length > 0 && !straightWay(ctx, s, target);
  const item = intent.item !== undefined && intent.item >= 0 ? intent.item : weaponChoice(s, arms, dist, BOT.swapBack, prefer, blocked);
  return { moveX: move.x, moveY: move.y, aimAngle: aim, aimDist: intent.aimDist, buttons, slot: -1, item, ...(intent.aimZ !== undefined ? { aimZ: intent.aimZ } : {}) };
}

/** An enemy came into sight: engage it, after a reaction. */
function acquire(ctx: SimContext, b: BotBrain, t: Soldier, d: BotDifficultyDef): void {
  if (b.mode === "engage" && b.targetId === t.id) return;
  // The one it lost, back in sight soon after it last SAW it (a sound since does not make the reaction quicker).
  const again = b.targetId === t.id && ageOf(seenOf(b.memory, t.id), ctx.state.time) < BOT.reacquire;
  b.mode = "engage";
  b.targetId = t.id;
  const react = again ? d.reactAgain : d.react;
  // Just over a flash: the daze comes on top, once.
  b.reactTimer = botRange(ctx.state, react[0], react[1]) + b.dazeTimer;
  b.dazeTimer = 0;
  b.aimError = again ? Math.max(b.aimError, d.aimErrorReacquire) : d.aimErrorStart;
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

/**
 * Fighting `t`, in sight: the aim, the trigger and the feet of an engagement (reaction, aim error, bursts, strafing).
 * A mode's plan may keep the hands of it and give the feet an errand of its own (sim/ctf/bot-brain.ts: a flag carried
 * home fights on the run).
 */
export function combat(ctx: SimContext, s: Soldier, b: BotBrain, t: Soldier, arms: Armoury, d: BotDifficultyDef): Intent {
  const st = ctx.state;
  const dx = t.x - s.x;
  const dy = t.y - s.y;
  const dist = Math.max(1e-6, smath.hypot(dx, dy));
  // Tracking: a bot with a lag aims where a moving target was a moment ago (and thinks it is on it).
  const exact = d.trackLag > 0 ? smath.atan2(dy - t.vy * d.trackLag, dx - t.vx * d.trackLag) : smath.atan2(dy, dx);
  b.lostTimer = 0;
  b.aimError = Math.max(d.aimErrorMin, b.aimError * smath.exp(-d.aimSettle * TICK_DT));
  // A whiteout (a flash off to the side, or one wearing off) makes the aim wander much further.
  const error = b.aimError + blindAimError(blindness(s));
  // Judged before this tick's share is spent, so the first shot never comes before the reaction drawn.
  const reacted = b.reactTimer <= 0;
  b.reactTimer = Math.max(0, b.reactTimer - TICK_DT);
  // What the hands fight with (a pistol held with a riot shield: sim/items/inventory.ts `wielded`).
  const def = wieldedDef(s);
  const hints = hintsOf(def);
  const item = heldItem(s);
  // The burst clock: a shot last tick uses up a round of the burst; an empty burst starts a pause.
  if (b.burstLeft > 0 && s.sinceShot === 0) {
    b.burstLeft--;
    if (b.burstLeft === 0) b.burstTimer = botRange(st, d.pause[0], d.pause[1]);
  } else if (b.burstLeft === 0) {
    b.burstTimer = Math.max(0, b.burstTimer - TICK_DT);
  }
  letCool(b, item, def, hints);
  const melee = def.fire?.kind === "melee";
  // (An overheated gun — the M134 — is as good as empty until it cools: the bot strafes meanwhile. A blade is always
  // ready, unless it runs on fuel and its tank is dry or being refilled: B4.)
  const fuelled = def.ammo !== undefined;
  const loaded = (melee && !fuelled) || (item !== null && item.mag > 0 && !item.locked && !isReloading(s));
  const inRange = dist <= hints.fireRange;
  // A launcher: never point-blank, never with a wall or a friend behind its tube (sim/bot-launchers.ts).
  const block = launchClear(ctx, s, def);
  // (A round that would only strike the cover between — a low wall, a car's bonnet — starts no burst: it strafes instead.)
  const ready = st.rules.botsFire && reacted && s.drawTimer <= 0 && loaded && inRange && dist <= strikeReach(def, hints) && dist >= (hints.minRange ?? 0) && block === "clear" && inLineOfFire(ctx, s, t);
  if (ready && b.burstLeft === 0 && b.burstTimer <= 0) b.burstLeft = randomSpan(ctx, burstOf(d, hints.burst, dist, hints.range));
  const shooting = ready && b.burstLeft > 0;
  const slow = smath.hypot(s.vx, s.vy) <= runSpeedOf(heldDef(s), s.scope) * d.fireSpeed;
  // On a backup gun because the better one is out of reach (weaponChoice), it walks in as it shoots (walking keeps it accurate);
  // behind a riot shield it walks in all the time, square to its foe, the plate swung aside only to fire (sim/bot-shield.ts).
  const shielded = heldShield(s) !== null;
  const pressing = shooting && !melee && (backup(arms) !== null || shielded);
  const hold = !reacted || (shooting && !melee && !pressing);
  let buttons = pressing || shielded ? BUTTON.Walk : 0;
  // Charging with a blade made for it (a chainsaw: sim/bot-arms.ts): straight at its foe, the throttle open all along.
  // (Only with a straight way to it: across a low wall it takes the way round first, its gun in hand if it has one.)
  const straight = !melee || straightWay(ctx, s, t);
  const charge = reacted && s.hand === arms.charger?.uid && charging(s, arms, dist) && straight;
  if (charge && st.rules.botsFire) buttons |= BUTTON.Fire;
  // Up close behind a shield: the bash.
  if (shielded && reacted && st.rules.botsFire) buttons |= shieldBash(s, dist);
  if ((!melee || fuelled) && item && item.mag === 0 && !isReloading(s)) buttons |= edge(s, BUTTON.Reload);
  if (def.alt?.kind === "zoom" && s.scope === 0 && s.drawTimer <= 0 && !isReloading(s)) buttons |= edge(s, BUTTON.Alt);
  // Spray control: aim against the kick the next round will take (its place in the recoil pattern).
  const aimed = d.recoilControl > 0 ? aimedOf(def, item) : null;
  const pull = aimed ? -d.recoilControl * recoilAt(aimed, s.burst) : 0;
  const aim = exact + error * smath.sin(st.time * d.aimSway + s.id * 1.7);
  // A blade across cover it cannot walk through (a low wall it sees its foe over) reaches nobody: the way round to him
  // (sim/bot-close-in.ts), not the stand-off of a gunner behind cover. (A blade whose tank is dry backs off instead.)
  const round = melee && !straight && !(fuelled && (item?.mag ?? 0) <= 0) ? wayRound(ctx, s, b, t) : null;
  return {
    // With a wall close behind its tube it steps forward, off the wall, before it fires.
    move: round ?? (block === "wall" ? { x: dx / dist, y: dy / dist } : hold ? ZERO : pressing || charge ? { x: dx / dist, y: dy / dist } : strafe(ctx, s, b, dx / dist, dy / dist, dist, def, arms, d)),
    aim: pull !== 0 ? aim + pull : aim,
    aimDist: dist,
    fire: shooting && (slow || melee) && shieldLetsFire(s),
    exact,
    tolerance: error + smath.atan2(t.radius, dist) + 0.005,
    buttons,
    pull,
    aside: ready,
  };
}

/**
 * An item that overheats and whose hints say to let it cool (a laser rifle's `cool`): hot enough, the burst ends
 * and the next waits until it has cooled to `cool.to` — so a bot never lets it lock.
 */
function letCool(b: BotBrain, item: ItemInstance | null, def: ItemDef, hints: BotHints): void {
  const cool = hints.cool;
  const heat = def.heat;
  if (!cool || !heat || !item || item.heat < cool.from) return;
  b.burstLeft = 0;
  b.burstTimer = Math.max(b.burstTimer, (item.heat - cool.to) / heat.coolPerSecond);
}

/**
 * Rounds in its next burst: its gun's hint scaled by its difficulty (at least one), and single taps beyond its
 * difficulty's `tapBeyond` times the range the gun likes (trigger discipline at range).
 */
function burstOf(d: BotDifficultyDef, burst: Span, dist: number, range: number): Span {
  if (d.tapBeyond > 0 && dist > range * d.tapBeyond) return TAP;
  if (d.burst === 1) return burst;
  return [Math.max(1, Math.round(burst[0] * d.burst)), Math.max(1, Math.round(burst[1] * d.burst))];
}

const TAP: Span = [1, 1];

/** Between bursts: sidestep across the line of fire (as often as its difficulty strafes), closing in or backing off by range. */
function strafe(ctx: SimContext, s: Soldier, b: BotBrain, ux: number, uy: number, dist: number, def: ItemDef, arms: Armoury, d: BotDifficultyDef): Vec2 {
  b.strafeTimer -= TICK_DT;
  if (b.strafeTimer <= 0) {
    const r = botRandom(ctx.state);
    b.strafe = r < d.strafe / 2 ? -1 : r < d.strafe ? 1 : 0;
    b.strafeTimer = botRange(ctx.state, BOT.strafe[0], BOT.strafe[1]);
  }
  // On a backup gun while the better one is out of reach, it keeps closing in to the better one's range.
  const better = backup(arms);
  const hints = hintsOf(def);
  const want = Math.min(hints.range, better ? hintsOf(ITEMS.get(better.def)).range : Infinity);
  // Out of its gun's reach (or on a backup because the better gun is) it rushes in, weaving only a little.
  const far = dist > hints.fireRange || (better !== null && dist > want);
  // Behind a shield: straight at its foe (no sidestep: the plate faces it) until it is close.
  const shielded = heldShield(s) !== null;
  // A blade is taken in to its foe — but not one whose tank is dry: it backs off while it refuels (B4).
  const blade = def.fire?.kind === "melee";
  const spent = blade && def.ammo !== undefined && (heldItem(s)?.mag ?? 0) <= 0;
  const approach = spent ? -0.8 : shielded ? (dist > BOT.shieldClose ? 1 : 0) : far ? 1 : blade || dist > want ? 0.8 : dist < BOT.tooClose ? -0.8 : 0;
  const side = shielded ? 0 : far ? b.strafe * 0.3 : b.strafe;
  const mx = -uy * side + ux * approach;
  const my = ux * side + uy * approach;
  const len = smath.hypot(mx, my);
  return len > 1e-9 ? { x: mx / len, y: my / len } : ZERO;
}

function search(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef): Intent {
  const suppressing = suppression(ctx, s, b);
  if (suppressing) return suppressing;
  // Where its memory leads: where it last saw its enemy, or a sound it has heard since.
  const lead = leadOf(b.memory);
  if (!lead || b.lostTimer >= BOT.searchTime) {
    toPatrol(b);
    return patrol(ctx, s, b, d);
  }
  const nav = navigate(ctx, s, b, lead.x, lead.y);
  if (nav.failed) {
    toPatrol(b);
    return patrol(ctx, s, b, d);
  }
  if (nav.arrived) {
    // Look round the spot for a moment, then give up.
    b.lostTimer = Math.max(b.lostTimer, BOT.searchTime - BOT.lookAround);
    return calm(s, s.aim + BOT.lookRate * TICK_DT, ZERO);
  }
  // Pre-aiming: near enough to where it SAW its enemy, it walks there aimed at the spot (where the enemy shows first),
  // not where it walks. A sound gives it no such aim: it only knows roughly where to go.
  const lx = lead.x - s.x;
  const ly = lead.y - s.y;
  if (d.preAim && isSight(lead) && smath.hypot(lx, ly) <= BOT.preAimRange) return calm(s, smath.atan2(ly, lx), { x: nav.mx, y: nav.my }, smath.hypot(lx, ly));
  return walk(s, nav);
}

/**
 * Suppressive fire (a machine gun's hints, `suppress`): for a moment after its foe went out of sight, a bot keeps
 * the trigger down where it last SAW it (sim/bot-memory.ts `foeSeen`: never where it has heard something since) —
 * standing, turning onto the spot — if it can reach it and a wall in front does not stop the rounds within a few
 * metres. Null: it searches as any bot does.
 */
function suppression(ctx: SimContext, s: Soldier, b: BotBrain): Intent | null {
  const def = wieldedDef(s);
  const hints = hintsOf(def);
  const item = heldItem(s);
  const seen = foeSeen(b);
  if (!hints.suppress || !seen || ctx.state.time - seen.at > hints.suppress || !ctx.state.rules.botsFire) return null;
  if (!item || item.mag <= 0 || item.locked || isReloading(s) || s.drawTimer > 0) return null;
  const dx = seen.x - s.x;
  const dy = seen.y - s.y;
  const dist = smath.hypot(dx, dy);
  if (dist < SUPPRESS_CLEAR || dist > hints.fireRange) return null;
  const exact = smath.atan2(dy, dx);
  if (traceLine(ctx.map, s.x, s.y, AIM_HEIGHT, dx / dist, dy / dist, 0, SUPPRESS_CLEAR)) return null;
  return { move: ZERO, aim: exact, aimDist: dist, fire: true, exact, tolerance: 0.06, buttons: 0 };
}

/** Suppressive fire needs this much open line ahead (m): a bot never empties a belt into the wall at its elbow. */
const SUPPRESS_CLEAR = 3;

/**
 * An item that spins up first (the M134) kept spinning on Alt while a bot expects contact: a foe in sight, or one
 * lost or heard within its hints' `prespin` seconds — so its first round goes as soon as it has a shot.
 */
function prespin(s: Soldier, b: BotBrain, target: Soldier | null): number {
  const def = wieldedDef(s);
  const wait = hintsOf(def).prespin;
  if (!def.spin || def.spin.by === "fire" || !wait) return 0;
  return target !== null || (b.mode === "search" && b.lostTimer < wait) ? BUTTON.Alt : 0;
}

function patrol(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef): Intent {
  b.mode = "patrol";
  const roleIntent = scriptRolePatrolIntent(ctx, s, b);
  if (roleIntent) return roleIntent;
  if (b.goalX < 0) pickPatrolPoint(ctx, s, b);
  const nav = navigate(ctx, s, b, b.goalX, b.goalY);
  if (nav.arrived || nav.failed) {
    pickPatrolPoint(ctx, s, b);
    return calm(s, s.aim, ZERO);
  }
  // Checking corners: it looks at the point after the one it heads for — round the corner its path turns — as it goes.
  const next = d.checkCorners ? b.path[b.pathIndex + 1] : undefined;
  if (next) return calm(s, smath.atan2(next.y - s.y, next.x - s.x), { x: nav.mx, y: nav.my }, smath.hypot(next.x - s.x, next.y - s.y));
  return walk(s, nav);
}

/** A random patrol point other than the one it stands at or last headed for. */
function pickPatrolPoint(ctx: SimContext, s: Soldier, b: BotBrain): void {
  const points = patrolPoints(ctx.map);
  const n = points.length;
  const first = Math.floor(botRandom(ctx.state) * n);
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n;
    const p = points[i]!;
    if (n > 1 && (i === b.waypoint && b.goalX >= 0)) continue;
    if (n > 1 && smath.hypot(p.x - s.x, p.y - s.y) <= NAV.arrive * 2) continue;
    b.waypoint = i;
    setGoal(b, p.x, p.y);
    return;
  }
  setGoal(b, s.x, s.y);
}

const walk = (s: Soldier, nav: Steer): Intent => calm(s, nav.mx === 0 && nav.my === 0 ? s.aim : smath.atan2(nav.my, nav.mx), { x: nav.mx, y: nav.my });

const calm = (s: Soldier, aim: number, move: Vec2, aimDist = 4): Intent => ({ move, aim, aimDist, fire: false, exact: s.aim, tolerance: 0, buttons: 0 });

/** Turn from one angle toward another by at most `max` radians. */
function turn(from: number, to: number, max: number): number {
  const d = angleDiff(from, to);
  return wrapAngle(Math.abs(d) <= max ? from + d : from + Math.sign(d) * max);
}

/**
 * The trigger for what is in hand: held down for one that fires while held (automatic fire, a blade), pressed afresh
 * for the rest — and a charge fired on release held until it is full, then let go.
 */
function trigger(s: Soldier): number {
  // As the item's mode makes it (a fire selector's burst is tapped).
  const fire = fireOf(wieldedDef(s), wielded(s));
  const press = fire ? behaviourOf(fire).botPress(fire) : "tap";
  if (press === "hold") return BUTTON.Fire;
  if (press === "charge") return fire && "trigger" in fire && charged(s, fire.trigger) ? 0 : BUTTON.Fire;
  return edge(s, BUTTON.Fire);
}

/** A press: the button down this tick only if it was up last tick. */
const edge = (s: Soldier, bit: number): number => ((s.buttons & bit) !== 0 ? 0 : bit);

/**
 * Press F until the flashlight agrees with the rule (on at night, where the mode lets it; off behind night vision,
 * sim/bot-kit.ts) — never, for a body that carries no light, or one with no lamp on (sim/lamp.ts: F does nothing).
 */
const lamp = (ctx: SimContext, s: Soldier): number =>
  s.flashlight !== (botLampsOn(ctx) && !goggled(s)) && actorOf(s).flashlight !== false && wornLamp(s) !== null ? edge(s, BUTTON.Flashlight) : 0;

/** Out of a fight: reload a gun that is running low (an en-bloc clip only once it is empty: its rounds would go with it). */
function tidy(s: Soldier, rules: SimRules): number {
  const def = wieldedDef(s);
  const ammo = def.ammo;
  const item = heldItem(s);
  const low = ammo ? (isClip(def) ? 1 : ammo.magazine * BOT.reloadBelow) : 0;
  if (!item || !ammo || isReloading(s) || item.mag >= low || !canReload(item, ammo, rules)) return 0;
  return edge(s, BUTTON.Reload);
}

const randomSpan = (ctx: SimContext, [lo, hi]: Span): number => lo + Math.floor(botRandom(ctx.state) * (hi - lo + 1));
