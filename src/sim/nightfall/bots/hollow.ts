/**
 * A Hollow's plan over the soldier brain (sim/nightfall/bots/brain.ts; sim/bot-plan.ts). It sees in the dark (its
 * body's eyes), fights with its claws — weaving in, as the soldier brain closes a blade in — and goes to look at what
 * it hears, as every soldier does; on top:
 *
 * - **first** —
 *   - seared by a flare's light: out of it, away from the flare (it burns);
 *   - shot at by a survivor it does not see: the way the blow came from, until it sees who fired;
 *   - a survivor in sight within NIGHT_BOTS.lunge m, or — its difficulty's `rush` — one reloading or standing alone
 *     (no friend within NIGHT_BOTS.alone m): straight in, claws out (`lunge`), the floor clear between them;
 * - **errand** (out of a fight) —
 *   - the power: now and then (NIGHT_BOTS.cutEvery s, its difficulty's `cut` chance, the bots' dice), when the
 *     survivors its side knows of hold out in a lamp's light, one of them goes to the switch that puts it out — a fuse
 *     box first — and throws it (E held through a fuse box's channel); never two at once. Then it waits by it in the
 *     dark a while, for whoever comes alone to put the light back;
 *   - the hunt: its side's freshest sighting of a survivor (the radar: what its side has seen) — from a dark spot off
 *     its prey's side, round from where the others come (its difficulty's `flank`), then in; with nothing known, it
 *     prowls the lit places, where the living gather, one after another; and it goes to look at what it hears.
 *
 * Everything goes through the command a player sends, and only what its side may know is read.
 */
import * as smath from "../../../core/smath";
import { AREA } from "../../areas/area";
import type { AreaEntity } from "../../areas/types";
import type { BotBrain } from "../../bot-brain";
import type { BotDifficultyDef } from "../../bot-difficulty";
import { walkClear } from "../../bot-nav";
import { firm, loose, type BotPlan, type Errand } from "../../bot-plan";
import { botRandom } from "../../random";
import { AREAS } from "../../content";
import { HOLLOW_LIGHT, nightSkillOf } from "../../content/nightfall";
import type { SimContext } from "../../context";
import { DARK_SIGHT } from "../../dark-sight";
import { statusOf } from "../../damage/status";
import { isReloading } from "../../items/reload";
import { lampLit, mapLamps } from "../../lamps/lamps";
import { switchOn } from "../../lamps/switch";
import type { SwitchEntity } from "../../lamps/types";
import type { Soldier } from "../../state";
import { TICK_DT } from "../../types";
import { LAYER } from "../../world/entity";
import { isHollow, isSurvivor, nightfallOf, nightOn } from "../state";
import { goTo, lunge, moving, still, useAt } from "./acts";
import { holdouts } from "./holdouts";
import { atSwitch, mindOf, rankOf, switchToDark } from "./mind";
import { NIGHT_BOTS, type NightfallMind } from "./types";

const ids: number[] = [];

/** The nearest burning flare whose light sears `s` (null: none). */
function flareOn(ctx: SimContext, s: Readonly<Soldier>): AreaEntity | null {
  let best: AreaEntity | null = null;
  let bestD = Infinity;
  for (const id of ctx.world.near(s.x, s.y, 12, LAYER.Area, ids)) {
    const a = ctx.world.get(id);
    if (a?.kind !== AREA.id || !HOLLOW_LIGHT.sear.areas.includes((a as AreaEntity).def)) continue;
    const d = smath.hypot(a.x - s.x, a.y - s.y);
    if (d < bestD && d <= (AREAS.get((a as AreaEntity).def).light ?? 0) * (a as AreaEntity).strength + 1) {
      best = a as AreaEntity;
      bestD = d;
    }
  }
  return best;
}

/** A burning flare's light lies between `s` and (gx, gy): it is at the light's edge, the flare nearer the goal than it is. */
function flareInWay(ctx: SimContext, s: Readonly<Soldier>, gx: number, gy: number): boolean {
  for (const id of ctx.world.near(s.x, s.y, 12, LAYER.Area, ids)) {
    const a = ctx.world.get(id);
    if (a?.kind !== AREA.id || !HOLLOW_LIGHT.sear.areas.includes((a as AreaEntity).def)) continue;
    const light = (AREAS.get((a as AreaEntity).def).light ?? 0) * (a as AreaEntity).strength;
    if (light <= 0 || smath.hypot(a.x - s.x, a.y - s.y) > light + NIGHT_BOTS.flareEdge) continue;
    if (smath.hypot(a.x - gx, a.y - gy) < smath.hypot(s.x - gx, s.y - gy)) return true;
  }
  return false;
}

/** Seared: out of the flare's light, straight away from it (along a wall, if one is in the way). */
function flee(ctx: SimContext, s: Soldier): ReturnType<typeof moving> | null {
  if (!statusOf(s, HOLLOW_LIGHT.sear.status)) return null;
  const f = flareOn(ctx, s);
  if (!f) return null;
  const dx = s.x - f.x;
  const dy = s.y - f.y;
  const len = Math.max(1e-6, smath.hypot(dx, dy));
  let ux = dx / len;
  let uy = dy / len;
  // A wall in the way: slide along it, the way that leads further off.
  if (!walkClear(ctx.map, s.x, s.y, s.x + ux * 1.5, s.y + uy * 1.5)) {
    const side = walkClear(ctx.map, s.x, s.y, s.x - uy * 1.5, s.y + ux * 1.5) ? 1 : -1;
    [ux, uy] = [-uy * side, ux * side];
  }
  return moving(ux, uy, smath.atan2(uy, ux));
}

/**
 * Shot at by one it does not see (from the dark, from far down a lit tunnel): it goes the way the blow came from —
 * along it, as far as the floor lets it —, until it sees who fired (then it fights). Null: no fresh blow.
 */
function shotAt(ctx: SimContext, s: Soldier, b: BotBrain): ReturnType<typeof still> | null {
  const hit = s.lastHit;
  if (!hit || hit.attackerId < 0 || (ctx.state.tick - hit.tick) * TICK_DT > NIGHT_BOTS.blowFresh) return null;
  const by = ctx.state.soldiers.find((o) => o.id === hit.attackerId);
  if (!by || !isSurvivor(by)) return null;
  const back = hit.angle + Math.PI;
  for (let far = NIGHT_BOTS.blowAlong; far >= 3; far -= 3) {
    const x = s.x + smath.cos(back) * far;
    const y = s.y + smath.sin(back) * far;
    if (!ctx.map.isWalkable(Math.floor(x), Math.floor(y))) continue;
    const go = goTo(ctx, s, b, x, y, back);
    if (!go.failed && !go.arrived) return go.intent;
  }
  return null;
}

/** No other survivor stands within NIGHT_BOTS.alone m of `t`. */
function alone(ctx: SimContext, t: Readonly<Soldier>): boolean {
  for (const o of ctx.state.soldiers) if (o !== t && o.alive && isSurvivor(o) && smath.hypot(o.x - t.x, o.y - t.y) < NIGHT_BOTS.alone) return false;
  return true;
}

/** A survivor where its side saw it, and when. */
interface Prey {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

/**
 * Its side's freshest sighting of a living survivor (the radar's: sim/team-sight.ts) of the last NIGHT_BOTS.remembered
 * s — not one it has been to already and found nobody (`visited`) —, or null.
 */
function freshPrey(ctx: SimContext, s: Readonly<Soldier>, visited: number): Prey | null {
  let best: Prey | null = null;
  const side = s.team;
  for (const r of ctx.state.sightings) {
    if (r.team !== side || ctx.state.time - r.at > NIGHT_BOTS.remembered || r.at <= visited) continue;
    const o = ctx.state.soldiers.find((q) => q.id === r.id);
    if (!o || !o.alive || !isSurvivor(o)) continue;
    // The freshest; on a tie the nearest.
    if (!best || r.at > best.at || (r.at === best.at && smath.hypot(r.x - s.x, r.y - s.y) < smath.hypot(best.x - s.x, best.y - s.y))) best = { id: r.id, x: r.x, y: r.y, at: r.at };
  }
  return best;
}

/** Is (x, y) in a burning lamp's bright pool? Returns that lamp (-1: none). */
function lampOver(ctx: SimContext, x: number, y: number): number {
  const lamps = mapLamps(ctx.map);
  for (let i = 0; i < lamps.length; i++) {
    const l = lamps[i]!;
    const r = l.radius * DARK_SIGHT.lamp;
    if (lampLit(ctx.state, i) && (x - l.x) * (x - l.x) + (y - l.y) * (y - l.y) <= r * r) return i;
  }
  return -1;
}

/** Where it closes in from: a dark, open spot `far` m off its prey with a clear run to it, round from the others by its rank (null: none). */
function flankSpot(ctx: SimContext, s: Readonly<Soldier>, px: number, py: number, far: number = NIGHT_BOTS.flank): { x: number; y: number } | null {
  const rank = rankOf(ctx, s);
  const base = smath.atan2(s.y - py, s.x - px);
  const turn = ((rank % 3) - 1) * 0.9;
  for (let k = 0; k < 6; k++) {
    const a = base + turn + (k % 2 === 0 ? 1 : -1) * Math.floor((k + 1) / 2) * 0.45;
    const x = px + smath.cos(a) * far;
    const y = py + smath.sin(a) * far;
    // (Open floor in the dark, a clear run from it to the prey: not the far side of a wall.)
    const cx = Math.floor(x) + 0.5;
    const cy = Math.floor(y) + 0.5;
    if (ctx.map.isWalkable(Math.floor(x), Math.floor(y)) && lampOver(ctx, cx, cy) < 0 && walkClear(ctx.map, cx, cy, px, py)) return { x: cx, y: cy };
  }
  return null;
}

/**
 * With no prey known, it prowls the lit places — where the living gather (the map's holdouts: sim/nightfall/bots/
 * holdouts.ts) —, one after another from where it is, round the map: loose, so what it hears comes first.
 */
function prowl(ctx: SimContext, s: Soldier, b: BotBrain, m: NightfallMind): Errand | null {
  const all = holdouts(ctx.map);
  if (all.length === 0) return null;
  if (m.prowl < 0 || m.prowl >= all.length) {
    // The nearest to start with (its rank spreads its side over them).
    let best = 0;
    for (let i = 1; i < all.length; i++) if (smath.hypot(all[i]!.x - s.x, all[i]!.y - s.y) < smath.hypot(all[best]!.x - s.x, all[best]!.y - s.y)) best = i;
    m.prowl = (best + rankOf(ctx, s)) % all.length;
  }
  const h = all[m.prowl]!;
  m.x = h.x;
  m.y = h.y;
  const go = goTo(ctx, s, b, h.x, h.y);
  // Near enough to see what is there (or no way to it): the next.
  if (go.failed || smath.hypot(h.x - s.x, h.y - s.y) < NIGHT_BOTS.prowlNear) {
    m.prowl = (m.prowl + 1) % all.length;
    return null;
  }
  return loose(go.intent);
}

/** The power: going to the switch it chose and throwing it (null: nothing to do). */
function cutStep(ctx: SimContext, s: Soldier, b: BotBrain, m: NightfallMind): ReturnType<typeof still> | null {
  if (m.cut < 0) return null;
  const e = ctx.world.get(m.cut) as SwitchEntity | undefined;
  if (!e || !switchOn(ctx, e)) {
    // Put out: it waits by it in the dark for whoever comes to put it back.
    if (e) {
      m.ambush = e.id;
      m.ambushUntil = ctx.state.time + NIGHT_BOTS.ambush;
    }
    m.cut = -1;
    return null;
  }
  const at = atSwitch(e);
  m.x = at.x;
  m.y = at.y;
  if (s.busy === null && smath.hypot(at.x - s.x, at.y - s.y) > NIGHT_BOTS.at) {
    const go = goTo(ctx, s, b, at.x, at.y);
    if (go.failed) m.cut = -1;
    if (!go.arrived) return go.intent;
  }
  return still(smath.atan2(e.y - at.y, e.x - at.x), useAt(ctx, s, e));
}

/** Waiting by the switch it put out, in the dark off it, watching it (null: not now — it is on again, or it has waited its most). */
function ambush(ctx: SimContext, s: Soldier, b: BotBrain, m: NightfallMind): ReturnType<typeof still> | null {
  if (m.ambush < 0) return null;
  const e = ctx.world.get(m.ambush) as SwitchEntity | undefined;
  if (!e || switchOn(ctx, e) || ctx.state.time > m.ambushUntil) {
    m.ambush = -1;
    return null;
  }
  const at = atSwitch(e);
  const spot = flankSpot(ctx, s, at.x, at.y, NIGHT_BOTS.ambushAt);
  const watch = smath.atan2(at.y - s.y, at.x - s.x);
  if (!spot || smath.hypot(spot.x - s.x, spot.y - s.y) <= NIGHT_BOTS.at * 2) return waitHere(s, m, watch);
  m.x = spot.x;
  m.y = spot.y;
  const go = goTo(ctx, s, b, spot.x, spot.y, watch);
  return go.failed ? waitHere(s, m, watch) : go.intent;
}

/** Waiting where it stands, watching `watch` (its mind says so: it is bound nowhere else). */
function waitHere(s: Readonly<Soldier>, m: NightfallMind, watch: number): ReturnType<typeof still> {
  m.x = s.x;
  m.y = s.y;
  return still(watch);
}

/** Now and then, one of its side goes to cut the light its prey holds out in (see the header). */
function thinkOfCutting(ctx: SimContext, s: Soldier, m: NightfallMind, d: BotDifficultyDef, prey: { x: number; y: number } | null): void {
  const now = ctx.state.time;
  if (m.cut >= 0 || !prey || (m.cutAt >= 0 && now - m.cutAt < NIGHT_BOTS.cutEvery)) return;
  m.cutAt = now;
  const chance = nightSkillOf(d.id).cut;
  if (chance <= 0 || botRandom(ctx.state) >= chance) return;
  const lamp = lampOver(ctx, prey.x, prey.y);
  if (lamp < 0) return;
  // Never two of its side at once.
  const side = s.team;
  if (ctx.state.soldiers.some((o) => o !== s && o.alive && o.team === side && (o.bot?.nightfall?.cut ?? -1) >= 0)) return;
  m.cut = switchToDark(ctx, s, lamp)?.id ?? -1;
}

/** The hunt (see the header): its errand toward its prey, or null — it prowls and looks, as a soldier does. */
function hunt(ctx: SimContext, s: Soldier, b: BotBrain, m: NightfallMind, d: BotDifficultyDef, prey: Prey | null): Errand | null {
  if (!prey) {
    m.prey = -1;
    return prowl(ctx, s, b, m);
  }
  m.preyAt = prey.at;
  // Another prey, or this one seen well away from where it was: where it closes in from, chosen again.
  if (m.prey !== prey.id || smath.hypot(prey.x - m.preyX, prey.y - m.preyY) > NIGHT_BOTS.reflank) {
    m.prey = prey.id;
    m.preyX = prey.x;
    m.preyY = prey.y;
    const from = nightSkillOf(d.id).flank ? flankSpot(ctx, s, prey.x, prey.y) : null;
    m.fromX = from?.x ?? -1;
    m.fromY = from?.y ?? -1;
    m.fromUntil = ctx.state.time + NIGHT_BOTS.flankMost;
  }
  // From the dark spot off its side first (given up if it takes too long), then in.
  if (m.fromX >= 0 && ctx.state.time > m.fromUntil) m.fromX = -1;
  if (m.fromX >= 0) {
    m.x = m.fromX;
    m.y = m.fromY;
    const go = goTo(ctx, s, b, m.fromX, m.fromY);
    if (!go.failed && !go.arrived) return firm(go.intent);
    m.fromX = -1;
  }
  // A flare burns between: it waits at the edge of its light, driven back, until it dies down.
  if (flareInWay(ctx, s, prey.x, prey.y)) return firm(waitHere(s, m, smath.atan2(prey.y - s.y, prey.x - s.x)));
  m.x = prey.x;
  m.y = prey.y;
  const go = goTo(ctx, s, b, prey.x, prey.y);
  // There, and nobody: that sighting is spent for it.
  if (go.arrived || go.failed) {
    m.visited = prey.at;
    return null;
  }
  // Where its side saw a survivor comes before a sound (a guess at a step's place, through walls).
  return firm(go.intent);
}

/**
 * Is it the moment to go in on its prey? Its pack is near enough — NIGHT_BOTS.pack of its side within
 * NIGHT_BOTS.packNear m of the prey (all of them, if fewer live; never one alone) —, or no lamp burns where its prey
 * stands (the dark is the Hollow's: only the beams show them), or it has waited its most.
 */
function goIn(ctx: SimContext, s: Readonly<Soldier>, m: Readonly<NightfallMind>, t: Readonly<Soldier>): boolean {
  if (m.stalk >= 0 && ctx.state.time - m.stalk > NIGHT_BOTS.stalkMost) return true;
  if (lampOver(ctx, t.x, t.y) < 0) return true;
  const side = s.team;
  let living = 0;
  let near = 0;
  for (const o of ctx.state.soldiers) {
    if (!o.alive || o.team !== side || o.summon !== null) continue;
    living++;
    if (smath.hypot(o.x - t.x, o.y - t.y) <= NIGHT_BOTS.packNear) near++;
  }
  return near >= Math.max(2, Math.min(NIGHT_BOTS.pack, living));
}

/** Where it waits for its pack, NIGHT_BOTS.stalkAt m off prey `t`: off its side (its difficulty's `flank`), else straight back from it — open floor in the dark; else where it stands. */
function waitSpot(ctx: SimContext, s: Readonly<Soldier>, d: BotDifficultyDef, t: Readonly<Soldier>): { x: number; y: number } {
  const flanked = nightSkillOf(d.id).flank ? flankSpot(ctx, s, t.x, t.y, NIGHT_BOTS.stalkAt) : null;
  if (flanked) return flanked;
  const len = Math.max(1e-6, smath.hypot(s.x - t.x, s.y - t.y));
  const x = Math.floor(t.x + ((s.x - t.x) / len) * NIGHT_BOTS.stalkAt) + 0.5;
  const y = Math.floor(t.y + ((s.y - t.y) / len) * NIGHT_BOTS.stalkAt) + 0.5;
  return ctx.map.isWalkable(Math.floor(x), Math.floor(y)) && lampOver(ctx, x, y) < 0 ? { x, y } : { x: s.x, y: s.y };
}

/**
 * Waiting for its pack (see the header): back in the dark, NIGHT_BOTS.stalkAt m off its prey — off its side, round from
 * the others' (its difficulty's `flank`) —, watching it; the spot chosen once for its prey, and again only once the prey
 * is seen well away from where it was. Null: a light is on it near its prey (it is seen: it goes in).
 */
function stalk(ctx: SimContext, s: Soldier, b: BotBrain, m: NightfallMind, d: BotDifficultyDef, t: Readonly<Soldier>): ReturnType<typeof still> | null {
  if (statusOf(s, HOLLOW_LIGHT.glare.status) && smath.hypot(t.x - s.x, t.y - s.y) < NIGHT_BOTS.stalkAt * 0.6) return null;
  const watch = smath.atan2(t.y - s.y, t.x - s.x);
  if (m.waitX < 0 || m.waitFor !== t.id || smath.hypot(t.x - m.waitPreyX, t.y - m.waitPreyY) > NIGHT_BOTS.reflank) {
    const spot = waitSpot(ctx, s, d, t);
    m.waitFor = t.id;
    m.waitPreyX = t.x;
    m.waitPreyY = t.y;
    m.waitX = spot.x;
    m.waitY = spot.y;
  }
  if (smath.hypot(m.waitX - s.x, m.waitY - s.y) <= NIGHT_BOTS.at * 2) return waitHere(s, m, watch);
  m.x = m.waitX;
  m.y = m.waitY;
  const go = goTo(ctx, s, b, m.waitX, m.waitY, watch);
  return go.failed ? waitHere(s, m, watch) : go.intent;
}

export const HOLLOW_PLAN: BotPlan = {
  first(ctx, s, b, target, d) {
    const st = nightfallOf(ctx.state);
    if (!st || !nightOn(st)) return null;
    const m = mindOf(st, s, b);
    const out = flee(ctx, s);
    if (out) return out;
    if (!target || !isSurvivor(target)) return shotAt(ctx, s, b);
    const dist = smath.hypot(target.x - s.x, target.y - s.y);
    const rush = nightSkillOf(d.id).rush && (isReloading(target) || alone(ctx, target));
    if (dist <= NIGHT_BOTS.lunge || rush) return lunge(ctx, s, target);
    // Among others in their light, it waits in the dark for its pack — or goes to put their light out; together, in the
    // dark, or tired of waiting, it goes in.
    // (A stalk is one while its prey is in and out of its sight: a new one after a while without it.)
    if (m.stalk < 0 || ctx.state.time - m.stalkSeen > NIGHT_BOTS.stalkGap) {
      m.stalk = ctx.state.time;
      m.waitX = -1;
    }
    m.stalkSeen = ctx.state.time;
    if (!goIn(ctx, s, m, target)) {
      thinkOfCutting(ctx, s, m, d, target);
      const wait = cutStep(ctx, s, b, m) ?? stalk(ctx, s, b, m, d, target);
      if (wait) return wait;
    }
    // (Gone in, it stays in: the stalk's clock is not set back until its prey has been out of its sight a while.)
    return lunge(ctx, s, target);
  },
  errand(ctx, s, b, d) {
    const st = nightfallOf(ctx.state);
    if (!st || !nightOn(st) || !isHollow(s)) return null;
    const m = mindOf(st, s, b);
    const prey = freshPrey(ctx, s, m.visited);
    thinkOfCutting(ctx, s, m, d, prey);
    const cutting = cutStep(ctx, s, b, m) ?? ambush(ctx, s, b, m);
    if (cutting) return firm(cutting);
    return hunt(ctx, s, b, m, d, prey);
  },
};
