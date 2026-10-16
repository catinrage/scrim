/**
 * Player commands: the ONLY input to the simulation. One per soldier per tick.
 * Buttons are the held state for that tick; the sim derives edges by comparing
 * with the soldier's previous buttons (`Soldier.buttons`) — except the
 * IMPULSE_BUTTONS, which the sim obeys whenever they are set. One-shot inputs
 * (wheel, number keys) are latched by the client until a tick consumes them.
 */
import * as smath from "../core/smath";
import { BUILDINGS, CATEGORIES, PINGS } from "./content";
import { WORN_SLOTS } from "./items/types";
import { TICK_RATE } from "./types";

/** Button bits. APPEND-ONLY (bits are part of the network format later). */
export const BUTTON = {
  /** Fire / throw the held grenade (hold to see the arc, release to throw). */
  Fire: 1 << 0,
  /** Alternate: sniper scope, knife heavy stab (nothing with a grenade in hand). */
  Alt: 1 << 1,
  Reload: 1 << 2,
  /** Pick up a weapon from the floor or a rack. */
  Use: 1 << 3,
  /** Walk: slower, silent, more accurate. */
  Walk: 1 << 4,
  Flashlight: 1 << 5,
  /** Next weapon (wheel down). */
  Next: 1 << 6,
  /** Previous weapon (wheel up). */
  Prev: 1 << 7,
  /** Last-used weapon (Q). */
  Last: 1 << 8,
  /** Respawn now (sandbox: Space). */
  Respawn: 1 << 9,
  /** Drop the held weapon. */
  Drop: 1 << 10,
  // appended (the crouch round, sim/stance.ts)
  /** Crouch while held: lower (eye, chest, body), slower, silent, steadier. The client turns a toggle into a hold. */
  Crouch: 1 << 11,
  // appended (foundation P3c)
  /**
   * The gadget (V): the arm slot's action — the riot shield's bash (Phase 4). Nothing in the sim reads it yet: its
   * first item does.
   */
  Gadget: 1 << 12,
  // appended (the vehicles, sim/vehicles/): the driver's horn (H). The handbrake is Space: the Respawn bit, which only
  // the dead read otherwise.
  Horn: 1 << 13,
  // appended (the owner's ask, 2026-10-07): 0 puts the hands away (sim/items/switching.ts `holster`)
  /** Holster: the hands hold nothing — no weapon, Fire does nothing; a slot's key, Q or the wheel takes one up again. */
  Holster: 1 << 14,
  // appended (body armour: the blast vest, sim/armour/vest.ts)
  /** Detonate (Y): held, it arms a blast vest worn — its `hold` s all along, and it goes off; let go, nothing. */
  Detonate: 1 << 15,
  // appended (a vehicle's engine: sim/vehicles/switches.ts)
  /** The engine (O): pressed at the wheel, it switches the vehicle's engine on or off. */
  Engine: 1 << 16,
  // appended (the owner, 2026-10-16: hands up, sim/hands-up.ts)
  /** Hands up (J): a press raises the empty hands high, or lowers them. Only with nothing in hand. (Bit 16 is the vehicles' engine key: track/vehicle-lights.) */
  HandsUp: 1 << 17,
} as const;

/** Every button bit there is: what a command's buttons are cut to. */
const ALL_BUTTONS = (BUTTON.HandsUp << 1) - 1;
export type ButtonName = keyof typeof BUTTON;

/**
 * One-shot buttons: the client sets them on exactly one tick per press and
 * never while a key is merely held, so the sim acts on every tick they are set
 * (use `hasButton`, not `pressedNow`) — two wheel notches on consecutive ticks
 * are two weapon switches, not one held button.
 */
export const IMPULSE_BUTTONS = BUTTON.Next | BUTTON.Prev | BUTTON.Last;

export interface Command {
  /** Desired movement in world axes, length <= 1 (x right, y down). */
  moveX: number;
  moveY: number;
  /** Aim direction (radians, atan2 in world axes). */
  aimAngle: number;
  /** Distance from the soldier to the aim point (m): where a grenade is thrown to (sim/projectiles/throw.ts), the scope push. */
  aimDist: number;
  /** BUTTON bitmask held this tick. */
  buttons: number;
  /**
   * The category jumped to this tick (its index: keys 1–4 the primary, the
   * sidearm, the knife and the grenades as ever, 5–7 heavy, deployables,
   * consumables — sim/content/categories.ts), or -1. A belt's key again
   * while it is held moves to its next kind (HE → flash → smoke).
   * (Foundation P3b widened it from today's four slots.)
   */
  slot: number;
  // appended (foundation P3c: docs/design/foundation.md §3.5 "Commands"; optional, so today's literal commands stay valid)
  /**
   * Height of the aim point (m, 0..AIM_Z_MAX): a round flies from the muzzle through it, `aimDist` along the aim
   * (sim/shot-line.ts) — at a drone overhead, at a mine on the floor. Absent: chest to chest, the aim every soldier
   * takes without a thought (a round goes to the chest of the first body along the aim, else level).
   */
  aimZ?: number;
  /** Hold this item (a uid the soldier carries) now: the bots' choice, later a loadout wheel. -1 (or absent): none. */
  item?: number;
  /** Toggle the equipment worn in this slot (WORN_SLOTS: 0 face, 1 eyes, 2 arm). -1 (or absent): none. */
  equip?: number;
  /** Move to this seat of what the soldier rides (phases 7–8; nothing reads it yet). -1 (or absent): none. */
  seat?: number;
  // appended (team pings, sim/pings.ts)
  /** A ping for the soldier's side this tick (absent: none). The sim checks it all (sim/pings.ts). */
  ping?: PingCommand;
  // appended (Buildings: the builder's kit, sim/build/kit.ts)
  /**
   * The plan the soldier holds up this tick (absent: none): Fire pressed with a builder's kit in hand puts it down
   * as a site where the aim holds it. Held state, like the aim: given every tick the plan is up.
   */
  build?: BuildOrder;
  // appended (lag compensation, sim/rewind.ts)
  /**
   * How old the picture of the others was that this command was given by, in ticks and parts of one (a server's to
   * write, from what its client says it saw; never a bot's): what strikes at once on this tick — a round, a beam, a
   * blade — is judged against the other bodies as they stood that long ago. Absent: at the present.
   */
  rewind?: number;
  // appended (every item droppable: sim/drop-hand.ts `dropGear`)
  /**
   * Take off and drop equipment this tick: what is worn in this slot (WORN_SLOTS: 0 face, 1 eyes, 2 arm), or
   * DROP_GEAR_ANY — the first piece of equipment carried, worn in a slot or not (a lockpick, a defuse kit). Absent: none.
   */
  dropGear?: number;
  // appended (late commands are run, not dropped: server/command-buffer.ts)
  /**
   * Present: this command is no step of its own — the soldier takes these steps this tick instead, in order, each a
   * tick of its own for it (its move, its hands, its buttons; the world's tick is the same), null one that brought no
   * command (the sim's rule for a missing one); none: it takes no step this tick at all, and waits. A server's to
   * write (a player's own commands that came late, run as they come — never more than `STEPS_MOST` a tick); what is
   * in the command beside it is not read.
   */
  steps?: readonly (Command | null)[];
}

/** The most steps one command may carry (`Command.steps`): a soldier never takes more than this many in a tick. */
export const STEPS_MOST = 8;

/** `Command.dropGear`'s "the first piece of equipment carried" (0..WORN_SLOTS.length - 1 name a worn slot). */
export const DROP_GEAR_ANY = WORN_SLOTS.length;

/** A plan held up (`Command.build`): which building (an index into BUILDINGS) and how it is turned (steps of its definition's `turns`). */
export interface BuildOrder {
  def: number;
  turn: number;
}

/** The most steps a plan's turn may name (the finest any building turns by). */
export const BUILD_TURNS_MAX = 64;

/**
 * A ping asked for (`Command.ping`): its kind (an index into PINGS), the spot (m) and what the pointer was on — an
 * enemy's id or an entity's (-1: nothing). What it becomes is the sim's: on an enemy its side sees, "Enemy spotted";
 * on a thing E acts on, "Item here"; anything else, the spot (sim/pings.ts).
 */
export interface PingCommand {
  kind: number;
  x: number;
  y: number;
  target: number;
}

/** The highest aim point a command may give (m): above any roof and a drone's flight. */
export const AIM_Z_MAX = 20;
/** The farthest aim point a command may give (m): a mortar's targeting reaches across a big map. */
export const AIM_DIST_MAX = 512;
/** Seats a command may name (phases 7–8: the most any vehicle or emplacement has). */
export const SEAT_MAX = 16;
/** The oldest picture a command may be given by (`Command.rewind`, ticks): 200 ms. An older one is judged at this. */
export const REWIND_MOST = 0.2 * TICK_RATE;

export function idleCommand(aimAngle = 0): Command {
  return { moveX: 0, moveY: 0, aimAngle, aimDist: 4, buttons: 0, slot: -1 };
}

export const hasButton = (buttons: number, b: number): boolean => (buttons & b) !== 0;

/** True on the tick a button goes down. */
export const pressedNow = (cur: number, prev: number, b: number): boolean => (cur & b) !== 0 && (prev & b) === 0;

/** True on the tick a button goes up. */
export const releasedNow = (cur: number, prev: number, b: number): boolean => (cur & b) === 0 && (prev & b) !== 0;

/**
 * An aim angle no command has reason to go past (rad, either way: eight turns). One past it is the same direction, back
 * within a turn of zero — a number a client made up is held to its range like any other (a client's own are atan2's).
 */
export const AIM_ANGLE_MOST = 16 * Math.PI;
const TURN = 2 * Math.PI;
/** `a` (finite), the same direction within AIM_ANGLE_MOST: as it is when it is there already (one too large to say a direction of: 0). */
function aimWithin(a: number): number {
  if (Math.abs(a) <= AIM_ANGLE_MOST) return a;
  const r = a - TURN * Math.round(a / TURN);
  return Math.abs(r) <= Math.PI + 1e-9 ? r : 0;
}

/** An index in [0, n), or -1: what `item`, `equip` and `seat` accept (absent, fractional or out of range: none). */
const indexIn = (v: number | undefined, n: number): number => (v !== undefined && Number.isInteger(v) && v >= 0 && v < n ? v : -1);

/**
 * The grids a command's aim and move are held to as the sim takes them (`sanitizeCommand`; docs/plan D23): the aim's
 * turn to 2⁻¹⁵ rad — under a millimetre across at 30 m (0.92 mm) —, its reach and height to 2⁻¹⁰ m (under a
 * millimetre), the move to 2⁻¹⁶ of full speed. Nobody can tell; a replay keeps each as a small whole number, changing
 * a little each tick (src/replay/command-grid.ts), where a hand's raw aim is eight bytes of noise. Powers of two:
 * a place on a grid is a number exactly, and quantising one twice leaves it as it is.
 */
export const AIM_TURN_GRID = 32768;
export const AIM_REACH_GRID = 1024;
export const MOVE_GRID = 65536;
/** … and a rewind (lag compensation's age of the player's picture) to 1/16 of a tick: a millisecond. */
export const REWIND_GRID = 16;

/** `v` to the nearest step of `grid`ths (its sign kept; 0 for −0). */
const onGrid = (v: number, grid: number): number => Math.round(v * grid) / grid + 0;
/** An aim within AIM_ANGLE_MOST, on its grid — a step further in where the grid's step would take it past (taken again, the same). */
function aimOnGrid(a: number): number {
  const turned = onGrid(aimWithin(a), AIM_TURN_GRID);
  return Math.abs(turned) <= AIM_ANGLE_MOST ? turned : turned - Math.sign(turned) / AIM_TURN_GRID;
}

/** `v` to the step of `grid`ths at or toward zero (a move's length never grows past 1, a reach past its most). */
const inGrid = (v: number, grid: number): number => Math.trunc(v * grid) / grid + 0;

/**
 * Clamp a command to valid ranges (the sim never trusts its input). The appended fields come out with their
 * defaults (`item`, `equip`, `seat` -1), `aimZ` only when a finite height was given. The aim and the move are held to
 * their grids (`AIM_TURN_GRID` …): what the sim takes of them is the same whether the command is taken once or again.
 */
export function sanitizeCommand(c: Command): Command {
  let mx = Number.isFinite(c.moveX) ? c.moveX : 0;
  let my = Number.isFinite(c.moveY) ? c.moveY : 0;
  const len = smath.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  mx = inGrid(mx, MOVE_GRID);
  my = inGrid(my, MOVE_GRID);
  // A category there is (sim/items/switching.ts ignores the worn one), or none.
  const slot = Number.isInteger(c.slot) && c.slot >= 0 && c.slot < CATEGORIES.all.length ? c.slot : -1;
  return {
    moveX: mx,
    moveY: my,
    aimAngle: Number.isFinite(c.aimAngle) ? aimOnGrid(c.aimAngle) : 0,
    aimDist: Number.isFinite(c.aimDist) ? inGrid(Math.max(0, Math.min(AIM_DIST_MAX, c.aimDist)), AIM_REACH_GRID) : 4,
    buttons: (c.buttons | 0) & ALL_BUTTONS,
    slot,
    // appended (foundation P3c)
    ...(c.aimZ !== undefined && Number.isFinite(c.aimZ) ? { aimZ: inGrid(Math.max(0, Math.min(AIM_Z_MAX, c.aimZ)), AIM_REACH_GRID) } : {}),
    item: indexIn(c.item, Number.MAX_SAFE_INTEGER),
    equip: indexIn(c.equip, WORN_SLOTS.length),
    seat: indexIn(c.seat, SEAT_MAX),
    // appended (team pings): only a ping of a known kind at a finite spot
    ...pingOf(c.ping),
    // appended (Buildings): only a plan of a building there is, turned by a whole number of steps
    ...buildOf(c.build),
    // appended (lag compensation): only a tick at least, and no more than the oldest allowed
    ...rewindOf(c.rewind),
    // appended (every item droppable): a worn slot there is, or the first piece carried — else none
    ...dropGearOf(c.dropGear),
  };
}

/** A command's equipment to drop, checked: a worn slot, or DROP_GEAR_ANY (anything else: none). */
function dropGearOf(v: number | undefined): { dropGear?: number } {
  const at = indexIn(v, DROP_GEAR_ANY + 1);
  return at >= 0 ? { dropGear: at } : {};
}

/** A command's rewind, checked: a tick at least, `REWIND_MOST` at most (anything else: none — the present). */
function rewindOf(ticks: number | undefined): { rewind?: number } {
  // (On its grid below the cap; at the cap, the cap itself — what is judged there is judged as it was.)
  return ticks !== undefined && ticks >= 1 ? { rewind: ticks >= REWIND_MOST ? REWIND_MOST : inGrid(ticks, REWIND_GRID) } : {};
}

/** A command's plan, checked: a building BUILDINGS has, a whole turn in range (anything else: no plan). */
function buildOf(b: BuildOrder | undefined): { build?: BuildOrder } {
  if (!b || indexIn(b.def, BUILDINGS.size) < 0 || indexIn(b.turn, BUILD_TURNS_MAX) < 0) return {};
  return { build: { def: b.def, turn: b.turn } };
}

/** A command's ping, checked: a kind PINGS has, a finite spot, a target id or -1 (anything else: no ping). */
function pingOf(p: PingCommand | undefined): { ping?: PingCommand } {
  if (!p || indexIn(p.kind, PINGS.size) < 0 || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return {};
  return { ping: { kind: p.kind, x: p.x, y: p.y, target: indexIn(p.target, Number.MAX_SAFE_INTEGER) } };
}

/**
 * The steps a command carries (`Command.steps`), checked: undefined when it carries none (it is a step itself); else
 * the first `STEPS_MOST` of them, each made safe (a step carries no steps of its own) or null — anything that is no
 * command is a step that brought none.
 */
export function stepsOf(c: Command): (Command | null)[] | undefined {
  const steps = (c as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) return undefined;
  const out: (Command | null)[] = [];
  for (let i = 0; i < steps.length && i < STEPS_MOST; i++) {
    const step: unknown = steps[i];
    out.push(step !== null && typeof step === "object" ? sanitizeCommand(step as Command) : null);
  }
  return out;
}

// appended (the sim boundary, M3.5: the missing-command policy; `CommandSet` in sim/sim.ts states it)

/** Ticks a human's last command is held when one goes missing (a quarter of a second): the default `rules.commandHold`. */
export { COMMAND_HOLD_TICKS } from "./types";

/**
 * The command a human soldier is given on a tick that brought none, while its hold lasts: its last command with
 * what was held still held — the move, the aim, the buttons — and no impulse: no slot, item, equipment or seat
 * change, no ping, no wheel notch (IMPULSE_BUTTONS). No button is let go, so nothing is released that the player
 * did not release (a grenade with its pin out stays in the hand), and since the buttons are those of the tick
 * before, no press is made twice either.
 */
export function holdCommand(last: Readonly<Command>): Command {
  return {
    moveX: last.moveX,
    moveY: last.moveY,
    aimAngle: last.aimAngle,
    aimDist: last.aimDist,
    buttons: last.buttons & ~IMPULSE_BUTTONS,
    slot: -1,
    ...(last.aimZ !== undefined ? { aimZ: last.aimZ } : {}),
    // (appended, Buildings) A plan held up stays up: it is held, as the aim is, not pressed.
    ...(last.build !== undefined ? { build: last.build } : {}),
    // (appended, lag compensation) The picture it is held by is as old as it was.
    ...(last.rewind !== undefined ? { rewind: last.rewind } : {}),
  };
}

// appended (replays: a command kept as the sim takes it — sim/replay.ts)

/**
 * A command as the sim takes it: made safe (`sanitizeCommand`) — and, where it carries steps (`Command.steps`: a
 * player's late ones, run as they come), those steps as the sim takes them (`stepsOf`). Taking what this gives again
 * changes nothing: what a replay keeps of a command is what the sim was given, to the bit.
 */
export function takenCommand(c: Command): Command {
  const steps = stepsOf(c);
  return steps === undefined ? sanitizeCommand(c) : { ...sanitizeCommand(c), steps };
}
