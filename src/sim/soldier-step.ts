import { movementInput } from "./hooks/control-input";
/**
 * A soldier's own step: what one command does to one living soldier in one
 * tick — `stepSoldier` — apart from the sim that calls it for each soldier in
 * roster order (sim/sim.ts). It reads the soldier, the command, the map and
 * the bodies round it, and writes the soldier; whatever else it does it does
 * through its context: an event (`ctx.emit`), an entity made or taken out
 * (`ctx.world`), a blow (`ctx.hooks`), a draw of the dice (`ctx.state`). So a
 * client can take the same step for its own soldier on a replica, with a
 * context that keeps all of that to itself (sim/predict.ts), and the server
 * need not be asked where the player's own body is.
 *
 * In order:
 *
 *   spawn protection wears → (held by a status: `stepHeld`) → (seated: its
 *   seat takes the command) → aim → stance → movement against walls, props,
 *   bodies and hulls → a portal it walked into → the forces that draw it
 *   (sim/forces/forces.ts: a pull carries it on top of its own step) → its
 *   footstep → its flashlight → its hands (sim/items/hands.ts: timers,
 *   switching, E, G, reload, the item's actions)
 *
 * What a soldier's tick has outside this step, and so outside a prediction
 * (docs/plan/spikes/net.md, answer 3): its statuses (the status phase), the
 * separation pass, what its seat does to the thing it mans, death and
 * respawn, the mode's freeze, and its command when none came (`missingCommand`,
 * which the sim asks before the step).
 */
import * as smath from "../core/smath";
import { gripAt } from "./areas/ground";
import { BUTTON, holdCommand, idleCommand, pressedNow, type Command } from "./command";
import { moveCircle, NO_BOXES, type BoxObstacle, type CircleObstacle } from "./collision";
import type { SimContext, SimRead } from "./context";
import { heldRigid, isDisarmed, isHeld } from "./damage/status";
import { DUMMY, type DummyEntity } from "./dummies";
import { soldierDrift } from "./forces/forces";
import { actorOf } from "./teams/actors";
import { carryItems } from "./items/carry";
import { stepHands } from "./items/hands";
import { channelLegs } from "./items/channel";
import { legsOf, settleHandsUp, stepHandsUp } from "./hands-up";
import { heftAim } from "./melee/heft";
import { soldierThrough } from "./portals/transit";
import { releaseSeat, stepSeated } from "./seats/control";
import { bodyRadius } from "./separate";
import { moveSoldier } from "./soldiers";
import { stepFar, stepLoud } from "./armour/steps";
import { stepVest } from "./armour/vest";
import { wearGuard } from "./spawn-guard";
import { stepStance } from "./stance";
import type { Soldier } from "./state";
import { TICK_DT } from "./types";
import { solidBoxesNear } from "./world/blockers";
import { LAYER } from "./world/entity";
import { kindOf } from "./world/kind-registry";
import { wornLamp } from "./lamp";
import type { Obb } from "./world/obb";
import type { KnownSoldier } from "./known";
import { askFootstep } from "./hooks/sound";
import { swimming } from "./water";
import { stepAirborne } from "./br/plane";
import { isAirborne } from "./br/types";

/**
 * How far round a moving soldier the bodies it may bump are looked for (m):
 * far more than a tick's move carries it, pushes out of bodies, props and
 * walls included (a soldier runs 0.08 m a tick; a push is at most two radii).
 */
const MOVE_REACH = 2;

// One soldier's move at a time: its bodies, their circles, the query's ids, the boxes and their pool (reused).
const moveBodies: CircleObstacle[] = [];
const circles: CircleObstacle[] = [];
const nearIds: number[] = [];
const moveBoxes: BoxObstacle[] = [];
const boxPool: Obb[] = [];

function circle(out: CircleObstacle[], x: number, y: number, r: number): void {
  const c = circles[out.length] ?? (circles[out.length] = { x: 0, y: 0, r: 0 });
  c.x = x;
  c.y = y;
  c.r = r;
  out.push(c);
}

/**
 * The living bodies round soldier `s` it may bump into as it moves, as
 * collision circles, in the order they are resolved: soldiers in roster
 * order (the roster is in id order) — when `rules.solidSoldiers` holds and
 * `soldiers` asks for them; one it already overlaps only as big as the gap
 * left (sim/separate.ts `bodyRadius`) — then standing dummies in id order:
 * a scan of everything in that order, less what is too far to touch
 * (sim/world's hash). The list and its circles are reused: use it before the
 * next call.
 */
export function bodiesNear(ctx: SimRead, s: Readonly<KnownSoldier>, soldiers = true): CircleObstacle[] {
  const out = moveBodies;
  out.length = 0;
  const world = ctx.world;
  const ids = world.near(s.x, s.y, MOVE_REACH, LAYER.Body, nearIds);
  if (soldiers && ctx.state.rules.solidSoldiers) {
    for (const id of ids) {
      const o = world.soldier(id);
      if (o && o.alive && !o.hidden && !isAirborne(o) && o.id !== s.id) circle(out, o.x, o.y, bodyRadius(s, o));
    }
  }
  for (const id of ids) {
    const d = world.get(id);
    if (d?.kind === DUMMY.id && (d as DummyEntity).resetTimer <= 0) circle(out, d.x, d.y, (d as DummyEntity).radius);
  }
  // What stands on the floor to walk round (its kind's `footprint`): the guns on their tripods and the mortars' tubes
  // (sim/seats/emplacement.ts), the drone stations' tables (sim/drone/station.ts), a safe (sim/heist/safe.ts), where
  // the map has any.
  if (world.hasFootprints()) {
    for (const id of world.near(s.x, s.y, MOVE_REACH, LAYER.Interact, nearIds)) {
      const e = world.get(id);
      const f = e ? kindOf(e).footprint?.(e) : null;
      if (f) circle(out, f.x, f.y, f.r);
    }
  }
  return out;
}

/** The solid boxes round soldier `s` it may walk into (hulls, wrecks, buildings — and what stops it alone, a gate not its side's: sim/world/blockers.ts); none in a world without. */
function boxesNear(ctx: SimRead, s: Readonly<KnownSoldier>): readonly BoxObstacle[] {
  if (!ctx.world.hasBlockers()) return NO_BOXES;
  // (Not the box whose deck it stands on: sim/build/work-platform.ts.)
  return solidBoxesNear(ctx, s.x, s.y, MOVE_REACH, boxPool, moveBoxes, s.perch, s);
}

const drift = { x: 0, y: 0 };

/**
 * Soldier `s` carried by the forces that hold now (sim/forces/forces.ts: a pull toward its point), on top of its own
 * step: against the same walls, props, bodies and hulls. Its velocity is its legs': it stays.
 */
function carried(ctx: SimContext, s: Soldier): void {
  if (!soldierDrift(ctx, s, drift)) return;
  const bodies = bodiesNear(ctx, s);
  const props = ctx.map.obstacles;
  const to = moveCircle(ctx.map, props.length > 0 ? [...bodies, ...props] : bodies, s.x, s.y, s.radius, drift.x, drift.y, boxesNear(ctx, s));
  s.x = to.x;
  s.y = to.y;
}

/**
 * One tick of living soldier `s` under command `cmd` (sanitised; `s.buttons` still holds last tick's: the caller
 * sets them after). `hands` false: its aim, stance, movement, footstep and flashlight alone — what a client predicts
 * first — and its hands' timers stand.
 */
export function stepSoldier(ctx: SimContext, s: Soldier, cmd: Command, hands = true): void {
  // Its spawn protection runs out (sim/spawn-guard.ts).
  wearGuard(s);
  // The plan it holds up, if any (a builder's kit puts it down: sim/build/kit.ts).
  s.plan = cmd.build ?? null;
  // A blast vest's Detonate key, whatever else it does: held, armed; let go, nothing (sim/armour/vest.ts).
  if (hands) stepVest(ctx, s, cmd);
  // The deck it stood on is gone from under it (sim/build/work-platform.ts sets it down as it goes: this is for one that did not).
  if (s.perch >= 0 && !ctx.world.get(s.perch)) {
    s.perch = -1;
    s.lift = 0;
  }
  // Held by a status (a taser's stun: sim/damage/status.ts `isHeld`): its command does nothing (stepHeld).
  if (isHeld(s)) {
    s.handsUp = false;
    stepHeld(ctx, s, cmd);
    return;
  }
  // Seated (an MG nest, a mortar pit): its command drives the seat, not its legs and hands (sim/seats/control.ts);
  // the tick it gets out it stands where it was, on its feet from the next.
  if (s.seat >= 0) {
    s.handsUp = false;
    stepSeated(ctx, s, cmd);
    return;
  }
  // Airborne (Battle Royale plane or canopy glide, sim/br/plane.ts): steered above ground, no weapons or footsteps.
  if (stepAirborne(ctx, s, cmd)) return;
  // Its hands up or down (sim/hands-up.ts): up, its legs walk at most.
  stepHandsUp(s, cmd);
  // As the command points it — slower with something heavy in hand (a chainsaw: sim/melee/heft.ts).
  s.aim = heftAim(s, cmd.aimAngle);
  s.aimDist = cmd.aimDist;
  // A vertical aim when the command gives one (a drone overhead, a mine on the floor): else chest to chest.
  s.aimZ = cmd.aimZ ?? null;
  // Down or up first: the stance sets how fast it may move and the height its hands work at (sim/stance.ts).
  stepStance(ctx, s, cmd);
  // (A channel under way holds it still, CS's way: sim/items/channel.ts.) As far as the ground under it grips (sim/areas/ground.ts: an ice pool's fraction; 1 on a dry floor).
  const moved = moveSoldier(s, legsOf(s, channelLegs(s, movementInput(ctx, s, cmd))), ctx.map, bodiesNear(ctx, s), TICK_DT, boxesNear(ctx, s), gripAt(ctx, s.x, s.y));
  // Against a linked portal and going into it: out of the other end (sim/portals/transit.ts).
  soldierThrough(ctx, s, moved.vx, moved.vy, cmd.moveX, cmd.moveY);
  carried(ctx, s);
  if (moved.step) {
    const speed = smath.hypot(s.vx, s.vy);
    // (Loud running — and crouched, in armour whose steps are; heard further in a heavy suit: sim/armour/steps.ts.)
    let far = stepFar(s);
    let loud = stepLoud(s, speed);
    // Its hooks may make it louder, quieter or silent (sim/hooks/sound.ts).
    const asked = ctx.hooks.footstep.size === 0 ? undefined : askFootstep(ctx, ctx.hooks.footstep, s.id, s.x, s.y, loud, far);
    if (asked) ({ loud, far } = asked);
    if (asked !== null) {
      ctx.emit("step", {
        soldierId: s.id,
        x: s.x,
        y: s.y,
        foot: s.foot,
        surface: ctx.map.floorSurface(Math.floor(s.x), Math.floor(s.y)),
        speed,
        loud,
        ...(far !== 1 ? { far } : {}),
        ...(swimming(s) ? { swim: true } : {}),
      });
    }
  }
  // F switches the lamp it wears (a flashlight: sim/lamp.ts); with none — or a body that carries no light, ActorDef.
  // flashlight false: the Hollow — there is nothing to switch.
  if (pressedNow(cmd.buttons, s.buttons, BUTTON.Flashlight) && actorOf(s).flashlight !== false && wornLamp(s) !== null) switchLight(ctx, s, !s.flashlight);
  // Hands that a status keeps from attacking (a round's freeze: sim/damage/status.ts `isDisarmed`) get the command
  // without its attacks; everything else they do, they do.
  if (hands) stepHands(ctx, s, s.status.length > 0 && isDisarmed(s) ? unarmed(cmd) : cmd);
  // Something came into its hands: they are down.
  settleHandsUp(s);
  // A lamp taken off (K), swapped or given away takes its light with it.
  if (s.flashlight && wornLamp(s) === null) switchLight(ctx, s, false);
}

/** Its light on or off, said (the `flashlight` event: its click). */
function switchLight(ctx: SimContext, s: Soldier, on: boolean): void {
  s.flashlight = on;
  ctx.emit("flashlight", { soldierId: s.id, on });
}

/** The buttons that attack: what a disarmed soldier's hands do not hear. */
const ATTACKS = BUTTON.Fire | BUTTON.Alt | BUTTON.Gadget;

/** `cmd` without its attacks (the same one when it has none). */
const unarmed = (cmd: Command): Command => ((cmd.buttons & ATTACKS) === 0 ? cmd : { ...cmd, buttons: cmd.buttons & ~ATTACKS });

/**
 * A soldier held by a status (a taser's stun): down on its knees, it brakes to a stop; it neither steers nor turns,
 * and its hands wait — their timers too (a reload, a draw, a pin held out) — whatever `cmd` says. What it carries
 * runs on (heat cools, a spin runs down). Seated, its seat gets no command (a gun stops firing, a vehicle rolls to a
 * halt). Held rigid (frozen in ice: sim/damage/status.ts `heldRigid`), it stops dead and its stance stays as it was.
 */
function stepHeld(ctx: SimContext, s: Soldier, cmd: Command): void {
  const still: Command = { ...idleCommand(s.aim), aimDist: s.aimDist };
  if (s.seat >= 0) {
    stepSeated(ctx, s, still);
    return;
  }
  // Frozen where it stood (rigid): stopped dead, its stance as it was. A stun drops it to its knees, braking.
  if (heldRigid(s)) {
    s.vx = 0;
    s.vy = 0;
  } else stepStance(ctx, s, cmd, true);
  // Braking as far as the ground grips: stunned on ice, it slides on — still stopped by hulls, buildings, and enemy gates.
  moveSoldier(s, still, ctx.map, bodiesNear(ctx, s), TICK_DT, boxesNear(ctx, s), gripAt(ctx, s.x, s.y));
  // Held or not, a force carries it.
  carried(ctx, s);
  carryItems(ctx, s, null, false);
}

/**
 * The command of a soldier given none this tick (sim/sim.ts `CommandSet`): a human's last one held, for up to `hold`
 * ticks in a row (counted on the soldier); then, and for anyone else, idle, aiming where it aims — and once the hold
 * has run out nothing is kept of the command it held.
 */
export function missingCommand(s: Soldier, hold: number): Command {
  const last = s.lastCommand;
  if (s.isBot || !last) return idleCommand(s.aim);
  if (s.missed < hold) {
    s.missed++;
    return holdCommand(last);
  }
  s.lastCommand = null;
  s.missed = 0;
  return idleCommand(s.aim);
}

/**
 * A soldier while play is frozen: where it stands, at rest (a statue, not a runner in place) — and, seated, not at the
 * controls: what it drives or flies gets no input, not its last command's (sim/seats/control.ts `releaseSeat`).
 */
export function standStill(ctx: SimContext, s: Soldier): void {
  s.vx = 0;
  s.vy = 0;
  if (s.alive && s.seat >= 0) releaseSeat(ctx, s);
}
