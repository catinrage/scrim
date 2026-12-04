/**
 * A survivor's plan over the soldier brain (sim/nightfall/bots/brain.ts; sim/bot-plan.ts). It sees, fights and backs
 * off from a Hollow too close as every soldier does — its flashlight on, as every bot's is at night —; on top:
 *
 * - **first** — its flare: once its difficulty's `swarm` of Hollow its side has seen in the last moment are on it
 *   (within NIGHT_BOTS.swarm m), it strikes its flare and throws it a few metres toward them — a circle of light they burn in —,
 *   at most one every NIGHT_BOTS.flareGap s, before it fights;
 * - **errand** (out of a fight, firm: it never goes looking into the dark after what it lost or heard):
 *   - its side's light went out where it held (a switch, a fuse box) and it is the first of its side's bots, with no
 *     Hollow seen a while: it goes and puts it back (E at the switch, held through a fuse box's channel);
 *   - else it keeps with its side at their holdout (sim/nightfall/bots/holdouts.ts: lit, a wall at its back) — at its
 *     place round it, watching out from the wall, its aim sweeping; a map with none, it stays by its side's middle.
 *     Every NIGHT_BOTS.move s of the night the side moves on to the next lit holdout (the nearest the last): through
 *     the dark between, where the Hollow wait.
 */
import { angleDiff } from "../../../core/math";
import * as smath from "../../../core/smath";
import type { BotBrain } from "../../bot-brain";
import type { BotDifficultyDef } from "../../bot-difficulty";
import { walkClear } from "../../bot-nav";
import { firm, type BotPlan, type Errand } from "../../bot-plan";
import type { Intent } from "../../bots";
import { BUTTON } from "../../command";
import { ITEMS } from "../../content";
import { nightSkillOf } from "../../content/nightfall";
import type { SimContext } from "../../context";
import { carried, type ItemInstance } from "../../items/inventory";
import { lampLit } from "../../lamps/lamps";
import { switchOn } from "../../lamps/switch";
import type { SwitchEntity } from "../../lamps/types";
import type { Soldier } from "../../state";
import { isHollow, nightfallOf, nightOn } from "../state";
import type { NightfallState } from "../types";
import { edge, goTo, holding, still, useAt } from "./acts";
import { holdoutFor, holdouts, nextHoldout, placeAt } from "./holdouts";
import { atSwitch, mindOf, rankOf, switchToLight, thinkNow } from "./mind";
import { NIGHT_BOTS, type NightfallMind } from "./types";

/** The flare it carries (a light to throw: its hints' role), or null. */
function flareOf(ctx: SimContext, s: Readonly<Soldier>): ItemInstance | null {
  return s.items.find((it) => ITEMS.get(it.def).bot?.role === "light" && carried(it, ctx.state.rules)) ?? null;
}

/** The Hollow its side has seen in the last moment (the radar's sightings) within NIGHT_BOTS.swarm m of it: how many, and their middle. */
function swarmOn(ctx: SimContext, s: Readonly<Soldier>): { n: number; x: number; y: number } {
  const now = ctx.state.time;
  let n = 0;
  let x = 0;
  let y = 0;
  const side = s.team;
  for (const r of ctx.state.sightings) {
    if (r.team !== side || now - r.at > NIGHT_BOTS.swarmFresh || smath.hypot(r.x - s.x, r.y - s.y) > NIGHT_BOTS.swarm) continue;
    const o = ctx.state.soldiers.find((q) => q.id === r.id);
    if (!o || !o.alive || !isHollow(o)) continue;
    n++;
    x += r.x;
    y += r.y;
  }
  return n > 0 ? { n, x: x / n, y: y / n } : { n, x: s.x, y: s.y };
}

/** A flare throw under way: up in hand, the striker pulled once it faces the spot, let go — it flies (sim/items/throw.ts). */
function throwing(s: Readonly<Soldier>, m: NightfallMind, flare: ItemInstance): Intent {
  const aim = smath.atan2(m.flareY - s.y, m.flareX - s.x);
  const dist = Math.max(1, smath.hypot(m.flareX - s.x, m.flareY - s.y));
  if (s.grenadeHold !== 0) return { ...still(aim, 0, flare.uid), aimDist: dist };
  const up = holding(s, flare.uid) && s.drawTimer <= 0 && s.actionTimer <= 0;
  const facing = Math.abs(angleDiff(s.aim, aim)) <= 0.2;
  return { ...still(aim, up && facing ? edge(s, BUTTON.Fire) : 0, flare.uid), aimDist: dist };
}

/** Its flare, when the Hollow swarm it (see the header): the throw's intent, or null. */
function flareStep(ctx: SimContext, s: Soldier, _b: BotBrain, m: NightfallMind, d: BotDifficultyDef): Intent | null {
  const flare = flareOf(ctx, s);
  const now = ctx.state.time;
  if (m.flareX >= 0) {
    // Gone from its hand (thrown), or not done in time: over.
    if (!flare || now > m.flareUntil) {
      m.flareX = -1;
      return null;
    }
    return throwing(s, m, flare);
  }
  if (!flare || (m.flaredAt >= 0 && now - m.flaredAt < NIGHT_BOTS.flareGap)) return null;
  const swarm = swarmOn(ctx, s);
  if (swarm.n < nightSkillOf(d.id).swarm) return null;
  // A few metres toward them, the floor clear to it: else at its feet.
  const dx = swarm.x - s.x;
  const dy = swarm.y - s.y;
  const len = Math.max(1e-6, smath.hypot(dx, dy));
  const out = Math.min(NIGHT_BOTS.flareOut, len);
  const fx = s.x + (dx / len) * out;
  const fy = s.y + (dy / len) * out;
  const clear = walkClear(ctx.map, s.x, s.y, fx, fy);
  m.flareX = clear ? fx : s.x + (dx / len) * 0.8;
  m.flareY = clear ? fy : s.y + (dy / len) * 0.8;
  m.flareUntil = now + NIGHT_BOTS.flareTime;
  m.flaredAt = now;
  return throwing(s, m, flare);
}

/** It keeps a holdout (by its middle: x < 0, none). */
const keptOf = (m: Readonly<NightfallMind>): boolean => m.holdX >= 0;

/** Has it seen a Hollow this lately (s)? */
const sawHollow = (ctx: SimContext, b: Readonly<BotBrain>, within: number): boolean => b.memory.seen.some((f) => ctx.state.time - f.at <= within);

/** Putting the light back (see the header): its intent while it goes and works the switch, or null — nothing to do. */
function fixStep(ctx: SimContext, s: Soldier, b: BotBrain, m: NightfallMind): Intent | null {
  if (m.fix < 0) return null;
  const e = ctx.world.get(m.fix) as SwitchEntity | undefined;
  if (!e || switchOn(ctx, e) || sawHollow(ctx, b, 0)) {
    m.fix = -1;
    return null;
  }
  const at = atSwitch(e);
  const face = smath.atan2(e.y - at.y, e.x - at.x);
  m.x = at.x;
  m.y = at.y;
  if (s.busy === null && smath.hypot(at.x - s.x, at.y - s.y) > NIGHT_BOTS.at) {
    const go = goTo(ctx, s, b, at.x, at.y);
    if (go.failed) m.fix = -1;
    if (!go.arrived) return go.intent;
  }
  return still(face, useAt(ctx, s, e));
}

/** Its side's holdout, thought again now and then: kept, changed, or — its light out — one of them goes to put it back. */
function rethink(ctx: SimContext, st: Readonly<NightfallState>, s: Soldier, b: BotBrain, m: NightfallMind, d: BotDifficultyDef): void {
  const was = m.holdX >= 0 ? holdouts(ctx.map).find((h) => h.x === m.holdX && h.y === m.holdY) : undefined;
  // Its light went out where it held: the first of its side's bots goes to put it back, with no Hollow about.
  if (was && !lampLit(ctx.state, was.lamp) && m.fix < 0 && nightSkillOf(d.id).fix && rankOf(ctx, s) === 0 && !sawHollow(ctx, b, NIGHT_BOTS.fixCalm)) {
    m.fix = switchToLight(ctx, s, was.lamp)?.id ?? -1;
  }
  // Every stretch of the night the side moves on to the next lit holdout (the one nearest the last); else it keeps it.
  const stretch = Math.floor((ctx.state.time - st.startedAt) / NIGHT_BOTS.move);
  const moved = stretch > 0 && stretch !== m.stretch && was && lampLit(ctx.state, was.lamp) ? nextHoldout(ctx, was.x, was.y) : null;
  m.stretch = stretch;
  const h = moved ?? holdoutFor(ctx, s, m.holdX, m.holdY);
  m.holdX = h?.x ?? -1;
  m.holdY = h?.y ?? -1;
  m.face = h?.face ?? s.aim;
  m.rank = rankOf(ctx, s);
}

/** Keeping with its side at their holdout (see the header). */
function keep(ctx: SimContext, s: Soldier, b: BotBrain, m: NightfallMind): Intent {
  const h = holdouts(ctx.map).find((o) => o.x === m.holdX && o.y === m.holdY);
  const place = h ? placeAt(ctx, h, m.rank) : null;
  if (!place) {
    m.x = s.x;
    m.y = s.y;
    return still(s.aim);
  }
  m.x = place.x;
  m.y = place.y;
  const off = smath.hypot(place.x - s.x, place.y - s.y);
  // With its side at the holdout, and no nearer its place for a while (others stand there, a post in the way): where it
  // is will do.
  if (off > NIGHT_BOTS.at && smath.hypot(h!.x - s.x, h!.y - s.y) <= NIGHT_BOTS.near) {
    if (m.nearSince < 0) m.nearSince = ctx.state.time;
    else if (ctx.state.time - m.nearSince >= NIGHT_BOTS.settle) {
      m.x = s.x;
      m.y = s.y;
      return still(m.face + NIGHT_BOTS.sweep * smath.sin(ctx.state.time * NIGHT_BOTS.sway + s.id * 1.3));
    }
  } else m.nearSince = -1;
  if (off > NIGHT_BOTS.at) {
    const go = goTo(ctx, s, b, place.x, place.y);
    if (!go.arrived && !go.failed) return go.intent;
    // (No way to its place: it keeps where it stands.)
    if (go.failed) {
      m.x = s.x;
      m.y = s.y;
    }
  }
  // At its place: watching out from the wall, its aim sweeping either side.
  return still(m.face + NIGHT_BOTS.sweep * smath.sin(ctx.state.time * NIGHT_BOTS.sway + s.id * 1.3));
}

export const SURVIVOR_PLAN: BotPlan = {
  first(ctx, s, b, _target, d) {
    const st = nightfallOf(ctx.state);
    if (!st || !nightOn(st)) return null;
    return flareStep(ctx, s, b, mindOf(st, s, b), d);
  },
  errand(ctx, s, b, d): Errand | null {
    const st = nightfallOf(ctx.state);
    if (!st || !nightOn(st)) return null;
    const m = mindOf(st, s, b);
    if (thinkNow(ctx, m) || !keptOf(m)) rethink(ctx, st, s, b, m, d);
    return firm(fixStep(ctx, s, b, m) ?? keep(ctx, s, b, m));
  },
};
