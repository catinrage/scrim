/**
 * Bots' grenades (bot difficulty's utility, sim/bot-difficulty.ts): a bot
 * whose difficulty throws them (`grenades`, `grenadeCooldown`; none at Easy
 * and Normal), going to look for an enemy it lost a moment ago, may first
 * throw one where it last SAW it (sim/bot-memory.ts `foeSeen`: a grenade is
 * never thrown at a sound) — when the spot is BOT_GRENADE.near–far metres
 * off (clear of its own blast), a straight lob gets there over low cover (no
 * wall on the way), nothing stands right in front of it, and, with friendly
 * fire on, no teammate is near the spot. At night a flare it carries goes
 * wherever it is going to look, seen or heard: a light hurts nobody.
 *
 * The throw is a player's: the grenade raised (`Command.item`), Fire pressed
 * once it is up and the bot faces the spot (the pin), let go (it leaves the
 * hand once the pin is out: sim/items/throw.ts), aimed at the spot at its
 * distance. The bot stands still meanwhile, and then until the grenade has
 * gone off (its projectile's fuse, and a little more), so it never walks into
 * its own blast; then it goes on looking. An enemy in sight stops it (a
 * grenade with the pin out goes where the bot is looking). A throw that is
 * not under way within BOT_GRENADE.timeout is given up. The brain keeps the
 * stage, its clock and the cooldown (state: hashed, snapshotted).
 * Deterministic and random-free.
 */
import { angleDiff } from "../core/math";
import * as smath from "../core/smath";
import type { BotDifficultyDef } from "./bot-difficulty";
import { foeSeen, leadOf } from "./bot-memory";
import { walkClear } from "./bot-nav";
import type { Intent } from "./bots";
import { BUTTON } from "./command";
import { ITEMS, PROJECTILES } from "./content";
import type { SimContext } from "./context";
import { carried, held, type ItemInstance } from "./items/inventory";
import { clearLine } from "./los";
import type { BotBrain, Soldier } from "./state";
import { friendly } from "./teams/teams";
import { TICK_DT } from "./types";

export const BOT_GRENADE = {
  /** The spot: at least this far (its own HE reaches 4.5 m) and at most this far (m). */
  near: 6,
  far: 18,
  /** Only for an enemy last seen (a flare: or something heard) this recently (s). */
  fresh: 2.5,
  /** Floor in front of it clear for this far (m): a wall right there would send it back. */
  room: 1.5,
  /** How high a lob clears on the way (m): over crates, sandbags and low walls, not tall walls. */
  lob: 2,
  /** With friendly fire on, no teammate this close to the spot (m). */
  friendClear: 5.5,
  /** It faces the spot within this (rad) before it pulls the pin. */
  facing: 0.15,
  /** A throw whose pin is not out this long after it began is given up (s). */
  timeout: 2.5,
  /** After the throw it waits for the grenade to go off, and this much more (s). */
  after: 0.25,
  // appended (Phase 5: flares)
  /** From this dark on (rules.dark: dusk) a bot throws a flare it carries toward an enemy it lost. */
  night: 0.5,
} as const;

/** The stages of a throw (`BotBrain.throwStage`). */
export const THROW_STAGE = { None: 0, Raise: 1, Released: 2, Wait: 3 } as const;

const STILL = { x: 0, y: 0 } as const;

/**
 * The bot's grenade this tick: the intent of a throw under way (or begun now), or null — no throw, or one left to
 * finish on its own while the bot fights (`target`: an enemy in sight).
 */
export function throwStep(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef, target: Soldier | null): Intent | null {
  if (b.grenadeTimer > 0) b.grenadeTimer = Math.max(0, b.grenadeTimer - TICK_DT);
  if (b.throwStage === THROW_STAGE.None) {
    const spot = target ? null : throwSpot(ctx, s, b, d);
    if (!spot) return null;
    b.throwStage = THROW_STAGE.Raise;
    b.throwTimer = BOT_GRENADE.timeout;
    // The spot the throw is for (the brain's `lastKnownX`, `lastKnownY`: all they hold now), kept whatever it hears meanwhile.
    b.lastKnownX = spot.x;
    b.lastKnownY = spot.y;
  }
  if (b.throwStage === THROW_STAGE.Wait) {
    b.throwTimer -= TICK_DT;
    if (target || b.throwTimer <= 0) return finish(b, 0);
    return aimAt(s, b, -1, 0);
  }
  const nade = grenadeOf(ctx, s, d);
  if (b.throwStage === THROW_STAGE.Released) {
    // Thrown (the pin is back to 0 as it leaves the hand): wait for it to go off. Out of the hand otherwise: done.
    if (s.grenadeHold === 0) return target ? finish(b, d.grenadeCooldown) : wait(s, b, d, nade);
    if (held(s)?.uid !== nade?.uid) return finish(b, d.grenadeCooldown);
    return target ? null : aimAt(s, b, nade?.uid ?? -1, 0);
  }
  b.throwTimer -= TICK_DT;
  if (target || !nade || b.throwTimer <= 0) return finish(b, target ? 0 : d.grenadeCooldown / 2);
  if (s.grenadeHold !== 0) {
    b.throwStage = THROW_STAGE.Released;
    return aimAt(s, b, nade.uid, 0);
  }
  // Up in hand, the hands free and facing the spot: the pin (Fire, pressed afresh).
  const up = held(s)?.uid === nade.uid && s.drawTimer <= 0 && s.actionTimer <= 0;
  const facing = Math.abs(angleDiff(s.aim, smath.atan2(b.lastKnownY - s.y, b.lastKnownX - s.x))) <= BOT_GRENADE.facing;
  const press = up && facing && (s.buttons & BUTTON.Fire) === 0 ? BUTTON.Fire : 0;
  return aimAt(s, b, nade.uid, press);
}

/** The throw is over (or given up): the next no sooner than `cooldown` seconds. */
function finish(b: BotBrain, cooldown: number): null {
  b.throwStage = THROW_STAGE.None;
  b.throwTimer = 0;
  b.grenadeTimer = Math.max(b.grenadeTimer, cooldown);
  return null;
}

/** It left the hand: the cooldown starts, and the bot holds back until it has gone off. */
function wait(s: Soldier, b: BotBrain, d: BotDifficultyDef, nade: ItemInstance | null): Intent {
  b.grenadeTimer = Math.max(b.grenadeTimer, d.grenadeCooldown);
  b.throwStage = THROW_STAGE.Wait;
  b.throwTimer = fuseOf(nade) + BOT_GRENADE.after;
  return aimAt(s, b, -1, 0);
}

/** Seconds from the throw until what it throws goes off by itself (its projectile's fuse; 0: none). */
function fuseOf(nade: ItemInstance | null): number {
  const fire = nade ? ITEMS.get(nade.def).fire : undefined;
  const fuse = fire?.kind === "throw" ? (PROJECTILES.find(fire.projectile)?.fuse ?? 0) : 0;
  return Math.max(0, fuse);
}

/** Stand still aimed at the throw's spot at its distance, holding `uid` (a grenade; -1: its weapon choice). */
function aimAt(s: Soldier, b: BotBrain, uid: number, buttons: number): Intent {
  const dx = b.lastKnownX - s.x;
  const dy = b.lastKnownY - s.y;
  const aim = smath.atan2(dy, dx);
  return { move: STILL, aim, aimDist: smath.hypot(dx, dy), fire: false, exact: aim, tolerance: 0, buttons, item: uid };
}

/**
 * What it throws: at night a flare it carries (hints' role "light", Phase 5: it lights the spot and shows the
 * enemy there to its team), whatever its difficulty; else the first grenade its difficulty throws that it carries
 * (null: none).
 */
function grenadeOf(ctx: SimContext, s: Soldier, d: BotDifficultyDef): ItemInstance | null {
  const light = ctx.state.rules.dark >= BOT_GRENADE.night ? s.items.find((i) => ITEMS.get(i.def).bot?.role === "light" && carried(i, ctx.state.rules)) : undefined;
  if (light) return light;
  for (const kind of d.grenades) {
    const it = s.items.find((i) => i.def === kind && carried(i, ctx.state.rules));
    if (it) return it;
  }
  return null;
}

/** An item a bot throws for its light (a flare: its hints' role "light"), not to hurt. */
const lights = (it: ItemInstance): boolean => ITEMS.get(it.def).bot?.role === "light";

/**
 * Where a throw would go now, if it is the moment for one (null: it is not): searching, what it throws in reach of a
 * lob, the way clear, no friend there. What hurts goes only where it lost an enemy it SAW a moment ago; a light,
 * wherever it is going to look — a sound's place too.
 */
function throwSpot(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef): { readonly x: number; readonly y: number } | null {
  if (b.grenadeTimer > 0 || b.mode !== "search" || s.grenadeHold !== 0) return null;
  if (d.grenades.length === 0 && ctx.state.rules.dark < BOT_GRENADE.night) return null;
  const nade = grenadeOf(ctx, s, d);
  if (!nade) return null;
  const spot = lights(nade) ? leadOf(b.memory) : foeSeen(b);
  if (!spot || ctx.state.time - spot.at > BOT_GRENADE.fresh) return null;
  const dx = spot.x - s.x;
  const dy = spot.y - s.y;
  const dist = smath.hypot(dx, dy);
  if (dist < BOT_GRENADE.near || dist > BOT_GRENADE.far) return null;
  const room = BOT_GRENADE.room / dist;
  if (!walkClear(ctx.map, s.x, s.y, s.x + dx * room, s.y + dy * room)) return null;
  if (!clearLine(ctx.map, s.x, s.y, BOT_GRENADE.lob, spot.x, spot.y, BOT_GRENADE.lob)) return null;
  const st = ctx.state;
  if (st.rules.friendlyFire && st.soldiers.some((o) => o !== s && o.alive && friendly(st, s, o) && smath.hypot(o.x - spot.x, o.y - spot.y) < BOT_GRENADE.friendClear)) return null;
  return spot;
}
