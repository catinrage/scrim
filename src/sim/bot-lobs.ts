/**
 * Bots' lobs (the freeze grenade; an item whose hints' role is "lob": `BotHints.lob`): a bot carrying one throws it
 * at foes it knows of when they are worth it —
 *
 * - **a group**: at least `lob.group` foes within `lob.radius` m of the one it fights (or, with none in sight, of one
 *   its team sees now: sim/team-sight.ts `teamSees`) — thrown at their middle;
 * - **a holder or a camper**: the foe it fights holds its spot — it has stayed within `lob.spot` m of where it was for
 *   `lob.camp` s while the bot watched it (the brain's `campId`, `campX`, `campY`, `campTime`) — or mans a gun;
 *
 * between the hints' `minRange` and `fireRange` m off, a lob's line clear (sim/bot-grenades.ts BOT_GRENADE.lob: over
 * low cover, not a tall wall), the floor in front of it clear, and — with friendly fire on — no friend near the spot.
 *
 * The throw is the grenades' (sim/bot-grenades.ts: the item raised, the pin on Fire once it faces the spot, let go
 * aimed at the spot at its distance), standing still while it lasts — `throwStage`, flagged `lobbing` so the search
 * grenade's code leaves it be —; once it has left the hand the bot fights on (its fuse runs on its own). A throw not
 * under way within BOT_GRENADE.timeout is given up. Its cooldown is the bot's grenade cooldown: at least
 * BOT_LOB.cooldown. Deterministic and random-free; nothing is read or written for a bot that carries no lob.
 *
 * A grenade that hurts (hints' role "grenade": an HE, a Molotov) is thrown the same way, but only by a bot with nothing
 * else to fight with (a throw-only game: Wildcard's Frag Factory) — at the foe it fights, where it will be a moment on,
 * once every BOT_LOB.volley s at the most.
 */
import { angleDiff } from "../core/math";
import * as smath from "../core/smath";
import type { BotDifficultyDef } from "./bot-difficulty";
import { BOT_GRENADE, THROW_STAGE } from "./bot-grenades";
import { walkClear } from "./bot-nav";
import type { Intent } from "./bots";
import { BUTTON } from "./command";
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import { carried, held, type ItemInstance } from "./items/inventory";
import type { BotHints } from "./items/types";
import { clearLine } from "./los";
import type { BotBrain, Soldier } from "./state";
import { teamSees } from "./team-sight";
import { friendly, hostile } from "./teams/teams";
import { TICK_DT } from "./types";

export const BOT_LOB = {
  /** Seconds between two lobs at the least (a difficulty's grenade cooldown, if longer). */
  cooldown: 9,
  /** With friendly fire on, no friend this close to the spot (m): the burst's and a little more. */
  friendClear: 3.5,
  /** Seconds between two throws of a grenade that hurts by a bot with nothing else (role "grenade"). */
  volley: 1.25,
  /** It throws where the foe will be this many seconds on (its velocity: a grenade is slow to get there). */
  lead: 0.4,
} as const;

const STILL = { x: 0, y: 0 } as const;

/**
 * What the bot lobs (its first carried item whose hints say "lob"; with nothing else to fight with — `unarmed` — else
 * its first grenade that hurts) and its hints, or null.
 */
function lobOf(ctx: SimContext, s: Soldier, unarmed: boolean): { readonly item: ItemInstance; readonly hints: BotHints } | null {
  let hurts: { readonly item: ItemInstance; readonly hints: BotHints } | null = null;
  for (const it of s.items) {
    const hints = ITEMS.get(it.def).bot;
    if (!hints || !carried(it, ctx.state.rules)) continue;
    if (hints.role === "lob" && hints.lob) return { item: it, hints };
    if (hints.role === "grenade" && unarmed) hurts ??= { item: it, hints };
  }
  return hurts;
}

/**
 * The bot's lob this tick: the intent of a lob under way (or begun now), or null — none, or a search grenade's throw
 * under way (sim/bot-grenades.ts). `target`: the enemy it fights, in sight (null: none); `unarmed`: it has nothing
 * to fight with at range (sim/bot-arms.ts `noRanged`: no gun it can use — a blade at most), so a grenade that hurts is its
 * weapon there (6–18 m off: a blade fights closer).
 */
export function lobStep(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef, target: Soldier | null, unarmed: boolean): Intent | null {
  if (b.throwStage !== THROW_STAGE.None && !b.lobbing) return null;
  const lob = lobOf(ctx, s, unarmed);
  if (!lob) {
    if (b.lobbing) finish(b, 0);
    return null;
  }
  const L = lob.hints.lob;
  if (L) watch(b, target, L.spot);
  if (b.throwStage === THROW_STAGE.None) {
    if (b.grenadeTimer > 0 || s.grenadeHold !== 0) return null;
    if (L ? !pickSpot(ctx, s, b, target, lob.hints, L) : !target || !tryAt(ctx, s, b, target.x + target.vx * BOT_LOB.lead, target.y + target.vy * BOT_LOB.lead, lob.hints)) return null;
    b.throwStage = THROW_STAGE.Raise;
    b.throwTimer = BOT_GRENADE.timeout;
    b.lobbing = true;
  }
  const nade = lob.item;
  if (b.throwStage === THROW_STAGE.Released) {
    // It left the hand (the pin back to 0): fight on, the cooldown running.
    if (s.grenadeHold === 0 || held(s)?.uid !== nade.uid) return finish(b, L ? Math.max(BOT_LOB.cooldown, d.grenadeCooldown) : BOT_LOB.volley);
    return aimAt(s, b, nade.uid, 0);
  }
  b.throwTimer -= TICK_DT;
  if (b.throwTimer <= 0) return finish(b, L ? BOT_LOB.cooldown / 2 : BOT_LOB.volley);
  if (s.grenadeHold !== 0) {
    b.throwStage = THROW_STAGE.Released;
    return aimAt(s, b, nade.uid, 0);
  }
  // Up in hand, the hands free and facing the spot: the pin (Fire, pressed afresh).
  const up = held(s)?.uid === nade.uid && s.drawTimer <= 0 && s.actionTimer <= 0;
  const facing = Math.abs(angleDiff(s.aim, smath.atan2(b.throwY - s.y, b.throwX - s.x))) <= BOT_GRENADE.facing;
  const press = up && facing && (s.buttons & BUTTON.Fire) === 0 ? BUTTON.Fire : 0;
  return aimAt(s, b, nade.uid, press);
}

/** The lob is over (or given up): the next no sooner than `cooldown` s. */
function finish(b: BotBrain, cooldown: number): null {
  b.throwStage = THROW_STAGE.None;
  b.throwTimer = 0;
  b.lobbing = false;
  b.grenadeTimer = Math.max(b.grenadeTimer, cooldown);
  return null;
}

/** Stand still aimed at the lob's spot (the brain's `throwX`, `throwY`) at its distance, holding `uid`. */
function aimAt(s: Soldier, b: BotBrain, uid: number, buttons: number): Intent {
  const dx = b.throwX - s.x;
  const dy = b.throwY - s.y;
  const aim = smath.atan2(dy, dx);
  return { move: STILL, aim, aimDist: smath.hypot(dx, dy), fire: false, exact: aim, tolerance: 0, buttons, item: uid };
}

/** Keep watch on how long the foe it fights has held its spot (within `spot` m of where it was): a camper, a holder. */
function watch(b: BotBrain, target: Soldier | null, spot: number): void {
  if (!target) {
    b.campId = -1;
    b.campTime = 0;
    return;
  }
  if (b.campId !== target.id || smath.hypot(target.x - b.campX, target.y - b.campY) > spot) {
    b.campId = target.id;
    b.campX = target.x;
    b.campY = target.y;
    b.campTime = 0;
    return;
  }
  b.campTime += TICK_DT;
}

/**
 * Where to lob, if anywhere (written to the brain's `throwX`, `throwY`): the middle of a group round the foe it fights or one its team
 * sees, or the foe it fights holding its spot — in range, the way clear, no friend there with friendly fire on.
 */
function pickSpot(ctx: SimContext, s: Soldier, b: BotBrain, target: Soldier | null, hints: BotHints, L: NonNullable<BotHints["lob"]>): boolean {
  const known = knownFoes(ctx, s, target);
  const anchors = target ? [target] : known;
  for (const a of anchors) {
    let n = 0;
    let sx = 0;
    let sy = 0;
    for (const o of known) {
      if (smath.hypot(o.x - a.x, o.y - a.y) > L.radius) continue;
      n++;
      sx += o.x;
      sy += o.y;
    }
    if (n >= L.group && tryAt(ctx, s, b, sx / n, sy / n, hints)) return true;
  }
  if (!target) return false;
  const holding = target.seat >= 0 || (b.campId === target.id && b.campTime >= L.camp);
  return holding && tryAt(ctx, s, b, target.x, target.y, hints);
}

/** The foes it knows of now: the one it fights, and those its team sees (in roster order). */
function knownFoes(ctx: SimContext, s: Soldier, target: Soldier | null): Soldier[] {
  const st = ctx.state;
  const out: Soldier[] = [];
  for (const o of st.soldiers) {
    if (!o.alive || o.hidden || !hostile(st, s, o)) continue;
    if (o === target || teamSees(st, s.team, o.id)) out.push(o);
  }
  return out;
}

/** Lob at (x, y) if it can: in range, a lob's line and the floor in front clear, no friend there with friendly fire. */
function tryAt(ctx: SimContext, s: Soldier, b: BotBrain, x: number, y: number, hints: BotHints): boolean {
  const dx = x - s.x;
  const dy = y - s.y;
  const dist = smath.hypot(dx, dy);
  if (dist < (hints.minRange ?? 0) || dist > hints.fireRange) return false;
  const room = BOT_GRENADE.room / dist;
  if (!walkClear(ctx.map, s.x, s.y, s.x + dx * room, s.y + dy * room)) return false;
  if (!clearLine(ctx.map, s.x, s.y, BOT_GRENADE.lob, x, y, BOT_GRENADE.lob)) return false;
  const st = ctx.state;
  // (A grenade that hurts keeps its friends out of its blast: the search grenade's margin.)
  const clear = hints.role === "grenade" ? BOT_GRENADE.friendClear : BOT_LOB.friendClear;
  if (st.rules.friendlyFire && st.soldiers.some((o) => o !== s && o.alive && friendly(st, s, o) && smath.hypot(o.x - x, o.y - y) < clear)) return false;
  b.throwX = x;
  b.throwY = y;
  return true;
}
