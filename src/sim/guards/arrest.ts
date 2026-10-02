/**
 * The arrest (docs/plan M14: "guards do not kill: within a few metres they stun you with a taser, then cuff you"):
 * what a guard does about a thief it clearly sees.
 *
 * - **After it**: at a run, along its path — and, close by with nothing between them, straight at it.
 * - **The taser**: within its reach of a thief on its feet that the stun can still take (not stunned, not numb after
 *   one), it aims — ahead of a running thief, by the probes' speed — and, its difficulty's `taseDelay` after the
 *   thief came into reach, fires. At arm's length, where the probes would pass it, it drives the contacts in instead
 *   (the item's other action, when that stuns). It reloads a spent cartridge. It never does either to a thief with
 *   ARREST.spare hit points or fewer: guards do not kill.
 * - **The cuffs**: a thief held by the stun, it walks up to within their reach, stands, and holds E for as long as
 *   they take (sim/items/restrain.ts: the hold that exists).
 *
 * What it carries says what it can do (the item whose hints say it stuns, the item with a restrain action): no item
 * is named. And all of it is only ever begun on a thief in its clear sight this tick — never on a sound.
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import { navigate, walkClear } from "../bot-nav";
import { BUTTON, hasButton } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { canTake, statusAmount } from "../damage/status";
import type { ItemInstance } from "../items/inventory";
import { canReload, isReloading } from "../items/reload";
import { restrainOf, restrainTarget } from "../items/restrain";
import type { MeleeAction, RestrainAction, StatusId } from "../items/types";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import type { Step } from "./tasks";
import type { GuardDef, GuardMind } from "./types";
import type { KnownSoldier } from "../known";

export const ARREST = {
  /** It fires from within this share of its taser's reach (the wire is no longer than that). */
  share: 0.85,
  /** It never tases a thief with this few hit points or fewer. */
  spare: 10,
  /** It stands this far inside its cuffs' reach to use them (m). */
  inside: 0.25,
  /** Its shot leaves when its aim is within this share of the thief's body. */
  onBody: 0.7,
  /** Within this (m) of a thief with nothing between them it goes straight at it; and it comes no nearer than `close` m to one on its feet. */
  direct: 5,
  close: 0.9,
  /** Nearer than this (m) the probes would pass the thief: it closes in for the contacts instead. */
  muzzle: 1.5,
  /** The contacts are driven in from within this share of their reach, the aim within this share of their arc. */
  driveShare: 0.85,
  /** Seconds before it looks again for a way to a thief it sees and found no way to. */
  retry: 0.75,
} as const;

/** What a guard carries for an arrest. */
export interface Kit {
  /** The item that stuns (its hints say so), the status it gives, how far it reaches and how near it likes to be (m), its probes' speed (m/s). */
  taser: ItemInstance | null;
  stuns: StatusId | null;
  reach: number;
  near: number;
  speed: number;
  /** Its contacts driven in at arm's length (the item's other action, a blade's swing that stuns), or null: it has none. */
  drive: MeleeAction | null;
  /** Its restraint's action (the cuffs'). */
  cuffs: RestrainAction | null;
}

const kit: Kit = { taser: null, stuns: null, reach: 0, near: 0, speed: 0, drive: null, cuffs: null };

/** What `s` carries for an arrest (one record, read at once: the next call rewrites it). */
export function kitOf(s: Readonly<Pick<Soldier, "items">>): Readonly<Kit> {
  kit.taser = null;
  kit.stuns = null;
  kit.reach = 0;
  kit.near = 0;
  kit.speed = 0;
  kit.drive = null;
  kit.cuffs = null;
  for (const it of s.items) {
    if (it.count <= 0) continue;
    const def = ITEMS.get(it.def);
    const hints = def.bot;
    if (!kit.taser && hints?.stuns !== undefined && def.fire?.kind === "projectile") {
      kit.taser = it;
      kit.stuns = hints.stuns;
      kit.reach = hints.fireRange;
      kit.near = hints.range;
      kit.speed = def.fire.speed;
      kit.drive = def.alt?.kind === "melee" && def.alt.stun !== undefined ? def.alt : null;
    }
    kit.cuffs ??= restrainOf(def);
  }
  return kit;
}

/** A press: the button down this tick only if it was up last tick. */
const edge = (s: Readonly<Pick<Soldier, "buttons">>, bit: number): number => (hasButton(s.buttons, bit) ? 0 : bit);

/**
 * After the thief at a run, looking along `aim`: along its path — or, close by with nothing between them, straight
 * at it, no nearer than `keep` m (a path ends half a metre short of where the thief was a moment ago).
 */
function chase(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, t: Readonly<KnownSoldier>, aim: number, d: number, buttons: number, keep: number): Step {
  const step: Step = { mx: 0, my: 0, aim, aimDist: Math.max(1, d), buttons, run: true };
  if (d <= ARREST.direct && walkClear(ctx.map, s.x, s.y, t.x, t.y)) {
    if (d > keep) {
      step.mx = (t.x - s.x) / d;
      step.my = (t.y - s.y) / d;
    }
    return step;
  }
  // No way to it just now (it sees it across something it cannot cross): it holds its ground, and looks for a way again in a moment.
  if (g.linger > 0) {
    g.linger -= TICK_DT;
    return step;
  }
  const nav = navigate(ctx, s, b, t.x, t.y);
  if (nav.failed) g.linger = ARREST.retry;
  else if (!nav.arrived) {
    step.mx = nav.mx;
    step.my = nav.my;
  }
  return step;
}

/** The thief is down: up to it, to a stop (a run breaks the cuffs' work), and the cuffs — E pressed, then held while they go on. */
function cuff(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, t: Readonly<KnownSoldier>, cuffs: RestrainAction, aim: number, d: number): Step {
  const mine = s.busy !== null;
  const near = cuffs.reach - ARREST.inside;
  if (!mine && (d > near || restrainTarget(ctx, s, cuffs) !== t)) return chase(ctx, s, b, g, t, aim, d, 0, near - 0.1);
  const still = smath.hypot(s.vx, s.vy) <= (cuffs.breaks?.speed ?? Number.POSITIVE_INFINITY);
  return { mx: 0, my: 0, aim, aimDist: Math.max(1, d), buttons: mine ? BUTTON.Use : still ? edge(s, BUTTON.Use) : 0, run: false };
}

/** Guard `s` and thief `t`, in its clear sight this tick: after it, its taser, its cuffs (see the file's comment). */
export function arrest(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, def: GuardDef, t: Readonly<KnownSoldier>): Step {
  b.mode = "engage";
  const k = kitOf(s);
  const dx = t.x - s.x;
  const dy = t.y - s.y;
  const d = Math.max(1e-6, smath.hypot(dx, dy));
  const straight = smath.atan2(dy, dx);
  if (k.cuffs && statusAmount(t, k.cuffs.needs) > 0) {
    g.aimed = 0;
    return cuff(ctx, s, b, g, t, k.cuffs, straight, d);
  }
  const taser = k.taser;
  // A spent cartridge is changed whenever it can be.
  const reload = taser && taser.mag <= 0 && !isReloading(s) && canReload(taser, ITEMS.get(taser.def).ammo, ctx.state.rules) ? edge(s, BUTTON.Reload) : 0;
  if (!taser || k.stuns === null || !canTake(t, k.stuns) || t.hp <= ARREST.spare || d - t.radius > k.reach * ARREST.share) {
    g.aimed = 0;
    return chase(ctx, s, b, g, t, straight, d, reload, ARREST.close);
  }
  const up = s.drawTimer <= 0 && s.hand === taser.uid && !isReloading(s);
  // At arm's length the probes would pass it: the contacts, driven in — the moment it is on it.
  if (k.drive && d < ARREST.muzzle) {
    const on = d <= (k.drive.reach + t.radius) * ARREST.driveShare && Math.abs(angleDiff(s.aim, straight)) <= k.drive.arc * ARREST.driveShare;
    return chase(ctx, s, b, g, t, straight, d, up && on ? edge(s, BUTTON.Alt) : 0, ARREST.close);
  }
  // In reach: it aims where the thief will be when the probes get there, and fires once it has had its moment.
  g.aimed += TICK_DT;
  const lead = k.speed > 0 ? d / k.speed : 0;
  const aim = smath.atan2(dy + t.vy * lead, dx + t.vx * lead);
  const on = Math.abs(angleDiff(s.aim, aim)) <= smath.atan2(t.radius * ARREST.onBody, d);
  const fire = up && taser.mag > 0 && on && g.aimed >= def.taseDelay ? edge(s, BUTTON.Fire) : 0;
  // It closes to the distance its taser likes, then holds its ground (a steady aim).
  if (d > k.near) return chase(ctx, s, b, g, t, aim, d, fire | reload, ARREST.close);
  return { mx: 0, my: 0, aim, aimDist: Math.max(1, d), buttons: fire | reload, run: false };
}

/** The item a guard keeps in hand (its taser's uid; -1: it carries none). */
export const inHand = (s: Readonly<Pick<Soldier, "items">>): number => kitOf(s).taser?.uid ?? -1;
