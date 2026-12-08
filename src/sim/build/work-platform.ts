/**
 * WORKS "platform" (sim/build/types.ts `PlatformWork`): a deck to stand on, up a ladder — the Watchtower's.
 *
 * - **Up** (E held at its ladder side — the back of its box — for the work's `climb` s, by anyone: a ladder is a
 *   ladder): the soldier stands on the deck, its feet `z` m up (`Soldier.lift`, as a gunner in a hull's ring;
 *   `Soldier.perch` names the building). Its hands are its own: it shoots, throws and crouches as on the ground.
 * - **On it** it walks the deck and no further (kept inside the rails, `margin` m in from the box). Everything of
 *   it is `z` higher: its eyes (sim/stance.ts `eyeHeight`), its muzzle and the chest a round is aimed at, the band a
 *   line must cross to meet it. So the one 2.5D line rule gives the tower what it is for, both ways, with no rule of
 *   its own: from 2.8 m an eye sees over a 2.2 m wall whoever stands far enough behind it — and they see it; a round
 *   goes where its line clears the wall's top, and comes back along the same line. The tower's box is solid to its
 *   parapet's top (its definition's height): a soldier crouched on the deck (its chest at 2 m) is behind it for
 *   everyone on the ground — and its own rounds strike it too: as behind sandbags, it stands up to shoot
 *   (sim/items/targets.ts).
 * - **Down** (E held `down` s on the deck): to the ladder's foot, where there is room (sim/warp.ts `roomNear`); with
 *   none, it stays up. One who dies up there falls to the foot; one carried off it (a jump) is simply no longer on it.
 *   The tower wrecked or taken down, whoever stood on it is on the floor where it stood, dazed.
 * - The camera reaches further from it, as at a lookout (the client: client/systems/lookout.ts reads `reach`).
 */
import * as smath from "../../core/smath";
import type { SimContext, SimRead } from "../context";
import { applyStatus } from "../damage/status";
import type { Soldier } from "../state";
import { roomNear } from "../warp";
import { localU, localV, obb } from "../world/obb";
import { boxOf } from "./geometry";
import { say } from "./say";
import type { BuildingDef, BuildingEntity, PlatformWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";
import type { Known, KnownSoldier } from "../known";

/** What its held E is called (`Soldier.busy.what`, the `busy` event): up, and down. */
export const CLIMB = { up: "climb", down: "climb-down" } as const;
/** How far past its foot a soldier coming down is set (m beyond its own radius), and how far it may be nudged to find room. */
const FOOT = { gap: 0.1, nudge: 0.7 } as const;
/** One no longer over the deck by this much (m) has been carried off it (a jump): it is not on it any more. */
const OFF = 0.4;

const box = obb();
const spot = { x: 0, y: 0 };

/** Soldier `s`'s place in building `e`'s frame: along its facing (`u`), and across it (`v`). */
function inFrame(e: Readonly<Known<BuildingEntity>>, def: BuildingDef, s: Readonly<Pick<KnownSoldier, "x" | "y">>): { u: number; v: number } {
  boxOf(def, e, box);
  return { u: localU(box, s.x, s.y), v: localV(box, s.x, s.y) };
}

/** The point (u, v) of building `e`'s frame in the world, into `out`. */
function toWorld(e: Readonly<Known<BuildingEntity>>, u: number, v: number, out: { x: number; y: number }): { x: number; y: number } {
  const c = smath.cos(e.angle);
  const n = smath.sin(e.angle);
  out.x = e.x + c * u - n * v;
  out.y = e.y + n * u + c * v;
  return out;
}

/** Is `s` at the ladder: behind the back of the box, within the work's `ladder` m of it, between its sides? */
function atLadder(e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: PlatformWork, s: Readonly<KnownSoldier>): boolean {
  const g = def.geometry;
  const p = inFrame(e, def, s);
  return p.u <= -g.length / 2 && p.u >= -g.length / 2 - work.ladder && Math.abs(p.v) <= g.width / 2;
}

/** The soldiers standing on building `e`'s deck now, in roster order. */
export function onDeck<C extends Pick<SimRead, "state">>(ctx: C, e: Readonly<Pick<BuildingEntity, "id">>): C["state"]["soldiers"][number][] {
  return ctx.state.soldiers.filter((s) => s.perch === e.id);
}

/** `s` is off whatever deck it stood on: its feet on the floor where it is. */
export function stepOff(s: Soldier): void {
  s.perch = -1;
  s.lift = 0;
}

/** The ladder's foot for soldier `s`: behind the back of the box, level with where it stands (into `out`). */
export function ladderFoot(e: Readonly<Known<BuildingEntity>>, def: BuildingDef, s: Readonly<Pick<KnownSoldier, "x" | "y" | "radius">>, out: { x: number; y: number }): { x: number; y: number } {
  const g = def.geometry;
  const p = inFrame(e, def, s);
  const v = Math.max(-g.width / 2 + s.radius, Math.min(g.width / 2 - s.radius, p.v));
  return toWorld(e, -g.length / 2 - s.radius - FOOT.gap, v, out);
}

/** The ladder's head for soldier `s`: on the deck at its back rail, level with where it stands (into `out`). */
export function ladderHead(e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: PlatformWork, s: Readonly<Pick<KnownSoldier, "x" | "y">>, out: { x: number; y: number }): { x: number; y: number } {
  const g = def.geometry;
  const p = inFrame(e, def, s);
  const v = Math.max(-g.width / 2 + work.margin, Math.min(g.width / 2 - work.margin, p.v));
  return toWorld(e, -g.length / 2 + work.margin, v, out);
}

/** Where a soldier coming down the ladder is set: its foot, where there is room for it (or near enough). */
function footOf(ctx: SimContext, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, s: Readonly<KnownSoldier>, out: { x: number; y: number }): boolean {
  ladderFoot(e, def, s, out);
  return roomNear(ctx, out.x, out.y, s.radius, FOOT.nudge, out);
}

export const PLATFORM: WorkBehaviour<PlatformWork, WorkState> = {
  kind: "platform",
  anyone: true,
  first: true,
  step(ctx, e, def, work) {
    const g = def.geometry;
    const hl = g.length / 2 - work.margin;
    const hw = g.width / 2 - work.margin;
    for (const s of ctx.state.soldiers) {
      if (s.perch !== e.id) continue;
      if (!s.alive) {
        // It falls to the ladder's foot (where there is room), a body on the floor.
        if (footOf(ctx, e, def, s, spot)) {
          s.x = spot.x;
          s.y = spot.y;
        }
        stepOff(s);
        ctx.world.touch(s);
        continue;
      }
      const p = inFrame(e, def, s);
      // Carried off it (a jump): on the floor wherever it now is.
      if (Math.abs(p.u) > g.length / 2 + OFF || Math.abs(p.v) > g.width / 2 + OFF || s.seat >= 0) {
        stepOff(s);
        continue;
      }
      // Kept on the deck, inside its rails: stopped at one, it is not running on against it.
      const u = Math.max(-hl, Math.min(hl, p.u));
      const v = Math.max(-hw, Math.min(hw, p.v));
      if (u !== p.u || v !== p.v) {
        toWorld(e, u, v, spot);
        s.x = spot.x;
        s.y = spot.y;
        const c = smath.cos(e.angle);
        const n = smath.sin(e.angle);
        const vu = u !== p.u ? 0 : s.vx * c + s.vy * n;
        const vv = v !== p.v ? 0 : -s.vx * n + s.vy * c;
        s.vx = c * vu - n * vv;
        s.vy = n * vu + c * vv;
        ctx.world.touch(s);
      }
      s.lift = work.z;
    }
  },
  usable(ctx, s, e, def, work) {
    if (s.perch === e.id) return CLIMB.down;
    if (s.perch >= 0 || s.seat >= 0 || !atLadder(e, def, work, s)) return null;
    return onDeck(ctx, e).length < work.room ? CLIMB.up : null;
  },
  hold(ctx, s, e, def, work, st) {
    const would = this.usable!(ctx, s, e, def, work, st);
    return would === null ? null : { what: would, time: would === CLIMB.up ? work.climb : work.down };
  },
  held(ctx, s, e, def, work, _st, what) {
    if (what === CLIMB.up) {
      if (s.perch >= 0 || onDeck(ctx, e).length >= work.room) return;
      // Onto the deck at the head of the ladder, level with where it stood.
      ladderHead(e, def, work, s, spot);
      s.x = spot.x;
      s.y = spot.y;
      s.vx = 0;
      s.vy = 0;
      s.perch = e.id;
      s.lift = work.z;
      ctx.world.touch(s);
      say(ctx, e, "climbed", s.id);
      return;
    }
    if (what !== CLIMB.down || s.perch !== e.id) return;
    if (!footOf(ctx, e, def, s, spot)) {
      say(ctx, e, "no-room", s.id);
      return;
    }
    s.x = spot.x;
    s.y = spot.y;
    s.vx = 0;
    s.vy = 0;
    stepOff(s);
    ctx.world.touch(s);
    say(ctx, e, "climbed-down", s.id);
  },
  ended(ctx, e, def) {
    // Whoever stood on it is on the floor where it stood, shaken.
    for (const s of onDeck(ctx, e)) {
      stepOff(s);
      if (s.alive) applyStatus(ctx, s, "dazed", 1, { source: def.id, by: -1 });
    }
  },
};

/** The platform soldier `s` stands on and its work, or null: it stands on none. */
export function perchOf(ctx: SimRead, s: Readonly<Pick<KnownSoldier, "perch">>, defOf: (id: string) => BuildingDef): { e: BuildingEntity; work: PlatformWork } | null {
  if (s.perch < 0) return null;
  const e = ctx.world.get(s.perch) as BuildingEntity | undefined;
  if (!e) return null;
  const work = defOf(e.def).works.find((w): w is PlatformWork => w.kind === "platform");
  return work ? { e, work } : null;
}
