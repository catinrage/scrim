/**
 * What a body's armour shows now (rig/armour-draw.ts ArmourShown), kept per body by the soldiers system — so a body
 * that falls keeps on what it wore, its corpse too: the armour it wore last while alive, as its look says (ARMOUR_LOOKS,
 * by the item; client/looks/armour/), and what changes with the world and the sim:
 *
 * - its paints: the wearer's team colour, and — a ghillie's strips — the ground's under it, eased from one ground to
 *   the next as it moves (client/looks/armour/ground.ts);
 * - burning (a status whose look is fire): its embers while it burns, and the char it keeps after;
 * - its loose pieces' sway: lagging the body as it starts and stops, swinging in the wind;
 * - its lamp: steady, or (a blast vest) blinking faster as the trigger is held — and the trigger up in the fist;
 * - a stealth suit's cloak: to an enemy, as see-through as the sim says (`Soldier.stealth`: drawn at 1 − it), eased;
 *   to its wearer (and whoever watches through its eyes) the same, a little more of it shown (`cloakViewOf`).
 *
 * Plain numbers, stepped once a frame; nothing allocates.
 */
import { clamp01, damp } from "../core/math";
import { windAt, type WindNow } from "../sim/weather";
import type { GameMap } from "../sim/game-map";
import type { SimRules } from "../sim/state";
import type { KnownSoldier } from "../sim/known";
import { friendly } from "../sim/teams/teams";
import { ownSoldier } from "../sim/view";
import type { ClientContext } from "./system";
import { ITEMS } from "../sim/content";
import { armourItemOf } from "../sim/armour/worn";
import { TICK_DT } from "../sim/types";
import { wornArmour } from "./looks/armour/worn";
import { groundTint } from "./looks/armour/ground";
import type { ArmourLook } from "./looks/armour/types";
import { statusLookOf } from "./looks/status-looks";
import { suitRow } from "./looks/team-looks";
import type { ArmourShown } from "./rig/armour-draw";
import type { Rgb } from "./rig/skins";

/** How fast the char comes on while it burns, and the embers follow the fire (1/s). */
const CHAR_RATE = 0.12;
const EMBER_RATE = 6;
/** How far a body's start or stop throws its loose pieces (rad per m/s²), and the most they swing. */
const LAG = 0.045;
const SWING = 0.5;
/** The wind's sway at a gust (rad) and its pace (rad/s). */
const WIND = { sway: 0.16, rate: 1.7 } as const;

const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };

/** What the wear reads of the match: its map (the ground under a ghillie) and its wind (a fringe's sway). */
export interface WearWorld {
  readonly map: GameMap;
  readonly rules: Readonly<Pick<SimRules, "windX" | "windY">>;
}

/**
 * How far soldier `s`'s blast vest has armed at tick `tick` (0..1; −1: it is not arming): the sim's `arming` tick, over
 * the hold its piece's `detonate` asks (sim/armour/vest.ts `armingShare`'s rule, for a body as a client knows it).
 */
export function armingOf(s: Readonly<Pick<KnownSoldier, "items" | "arming">>, tick: number): number {
  if (s.arming < 0) return -1;
  const it = armourItemOf(s);
  const hold = it ? ITEMS.find(it.def)?.armour?.detonate?.hold : undefined;
  return hold ? Math.min(1, Math.max(0, ((tick - s.arming) * TICK_DT) / hold)) : -1;
}

/** Does `s` burn (a status whose look is fire)? */
const burning = (s: Readonly<Pick<KnownSoldier, "status">>): boolean => s.status.some((x) => statusLookOf(x.id)?.body?.kind === "fire");

export class ArmourWear implements ArmourShown {
  /** The armour it wears (null: none). */
  look!: ArmourLook;
  worn = false;
  team: Rgb = [0, 0, 0];
  readonly ground: [number, number, number] = [0.3, 0.27, 0.2];
  scorch = 0;
  embers = 0;
  led = 0;
  armed = false;
  /** A blast vest arming: how far (0..1; −1 not arming), and its lamp's phase (blinks). */
  arming = -1;
  private blink = 0;
  cloak = 0;
  cloakOwn = false;
  swayPitch = 0;
  swayRoll = 0;
  suitRow = 0;
  /** Its ground's colour known yet (the first frame takes it at once). */
  private grounded = false;
  private vx = 0;
  private vy = 0;
  private lagX = 0;
  private lagY = 0;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  /** A phase of its own for the wind's sway. */
  private readonly seed: number;

  constructor(id = 0) {
    this.seed = (id * 0.618034) % 1;
  }

  /** What it shows, if it wears anything (rig/draw.ts SoldierLook.armour). */
  get shown(): ArmourShown | null {
    return this.worn ? this : null;
  }

  /** Taken off everything (a respawn: the body is new). */
  reset(): void {
    this.worn = false;
    this.scorch = this.embers = this.cloak = this.led = 0;
    this.armed = this.cloakOwn = false;
    this.arming = -1;
    this.grounded = false;
    this.lastX = this.lastY = Number.NaN;
    this.vx = this.vy = this.lagX = this.lagY = 0;
  }

  /**
   * Soldier `s` this frame, alive, its body at (x, y) facing `facing` (world), its team's colour `team`, `snow` of
   * lying snow round it, its cloak seen as `view` says (`cloakViewOf`): what it wears, its paints, its burning, its
   * sway, its lamp, its cloak. A dead one's body keeps what it had (`follow` is not called).
   */
  follow(sim: WearWorld, s: KnownSoldier, x: number, y: number, facing: number, team: Rgb, time: number, dt: number, snow = 0, view: CloakView = "none", arming = -1): void {
    const look = wornArmour(s);
    if (!look) {
      this.worn = false;
      return;
    }
    if (!this.worn || this.look !== look) this.grounded = false;
    this.look = look;
    this.worn = true;
    this.team = team;
    this.suitRow = suitRow(look.suit);
    this.led = look.led ?? 0;
    // A blast vest's lamp: a slow blink while it is worn, quicker and quicker as the trigger is held (its `blink`).
    this.arming = arming;
    this.armed = arming >= 0;
    if (look.vest) {
      const [idle, last] = look.vest.blink;
      const k = Math.max(0, arming);
      this.blink = (this.blink + Math.max(0, dt) * (arming >= 0 ? idle + (last - idle) * k * k + 2 : idle)) % 1;
      this.led = this.blink < (arming >= 0 ? 0.5 : 0.12) ? 1 : 0;
    }
    const fire = burning(s);
    if (dt > 0) {
      this.embers = damp(this.embers, fire ? 1 : 0, EMBER_RATE, dt);
      if (fire) this.scorch = clamp01(this.scorch + CHAR_RATE * dt);
    }
    // The ground under it: a ghillie's strips take its colour, a stealth suit's skin shows it.
    const settle = look.ghillie?.settle ?? look.stealth?.adapt;
    if (settle !== undefined) {
      groundTint(sim, x, y, look.ghillie?.shade ?? 1, this.ground, this.grounded ? settle : 0, dt, snow);
      this.grounded = true;
    }
    this.stepSway(x, y, facing, sim, time, dt);
    // A stealth suit, to an enemy and to its wearer: as see-through as the sim says (still, on the move, whole after
    // it fires), eased; its wearer sees a little more of itself (rig/armour-draw.ts cloakShown).
    const st = look.stealth;
    const target = st && view !== "none" ? Math.min(1, Math.max(0, s.stealth)) : 0;
    this.cloak = dt > 0 ? damp(this.cloak, target, st?.rate ?? 8, dt) : target;
    this.cloakOwn = view === "own";
  }

  /** The loose pieces' sway: lagging the body's starts and stops (along and across its facing), and the wind's. */
  private stepSway(x: number, y: number, facing: number, sim: WearWorld, time: number, dt: number): void {
    if (dt <= 0) return;
    if (Number.isNaN(this.lastX)) {
      this.lastX = x;
      this.lastY = y;
    }
    const vx = (x - this.lastX) / dt;
    const vy = (y - this.lastY) / dt;
    this.lastX = x;
    this.lastY = y;
    const ax = (vx - this.vx) / dt;
    const ay = (vy - this.vy) / dt;
    this.vx = damp(this.vx, vx, 20, dt);
    this.vy = damp(this.vy, vy, 20, dt);
    const c = Math.cos(facing);
    const sn = Math.sin(facing);
    const along = Math.max(-SWING, Math.min(SWING, (ax * c + ay * sn) * LAG));
    const across = Math.max(-SWING, Math.min(SWING, (-ax * sn + ay * c) * LAG));
    this.lagX = damp(this.lagX, along, 6, dt);
    this.lagY = damp(this.lagY, across, 6, dt);
    windAt(sim.rules, time, wind);
    const blow = Math.min(1, 0.35 + wind.speed * 0.12 + wind.gust * 0.5);
    const t = time * WIND.rate + this.seed * 6.283;
    this.swayPitch = -this.lagX + WIND.sway * blow * Math.sin(t) * (0.6 + 0.4 * Math.sin(t * 0.37));
    this.swayRoll = this.lagY + WIND.sway * blow * 0.7 * Math.sin(t * 1.31 + 1.7);
  }
}

/**
 * How the local eye sees soldier `s`'s cloak (a stealth suit's, while it hides: `Soldier.stealth`):
 * - `own` — its wearer's view: the local player itself, or the one it watches through the eyes of (a replay's viewer
 *   following it — `localId` is then whom it follows —, a player who is down following it, a watcher with no soldier):
 *   the optical camouflage, a little more of it shown, so the player can tell where it is;
 * - `enemy` — an enemy's: the sim's `stealth` of it hidden;
 * - `none` — a friend's (solid, a sheen over its weave), or no cloak.
 */
export type CloakView = "none" | "enemy" | "own";

export function cloakViewOf(ctx: Pick<ClientContext, "sim" | "localId" | "deadWatch">, s: KnownSoldier): CloakView {
  if (!(s.stealth > 0) || !s.alive) return "none";
  if (s.id === ctx.localId || s.id === (ctx.deadWatch?.now.follow ?? -1)) return "own";
  const me = ownSoldier(ctx.sim, ctx.localId);
  return me && !friendly(ctx.sim.state, me, s) ? "enemy" : "none";
}

/**
 * How hidden soldier `s` is to the local eye under a stealth suit's cloak (0: not — a friend, or no cloak; else the
 * sim's `stealth`, as an enemy or its wearer sees it: `cloakViewOf`). Its wear eases toward it (ArmourWear `cloak`).
 */
export function cloakToLocal(ctx: Pick<ClientContext, "sim" | "localId" | "deadWatch">, s: KnownSoldier): number {
  return cloakViewOf(ctx, s) === "none" ? 0 : s.stealth;
}
