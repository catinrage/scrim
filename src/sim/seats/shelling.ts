/**
 * What a tube may shell — the one rule of whoever lays a mortar by itself: a pit's bot crew (sim/bot-operator.ts)
 * and a building that shells what its team's radar shows (sim/build/sentry-senses.ts "radar").
 *
 * An enemy is shelled where the side's team knows it to be (sim/team-sight.ts: where a member sees it now, or last
 * saw it within `memory` s), if that point is
 * - inside the tube's reach, a margin in from its least and its most range (`reachOf`: its steepest and its
 *   farthest arc over flat ground);
 * - not under a roof (a shell bursts up on it: sim/roofs.ts);
 * - clear of the side's own: none of its friends — itself too — within the round's blast and its dispersion there.
 *
 * Reads only; draws no dice.
 */
import * as smath from "../../core/smath";
import { AMMO, ITEMS, PROJECTILES } from "../content";
import type { SimRead } from "../context";
import { dispersionAt } from "../items/dispersion";
import type { DispersionDef } from "../items/types";
import { arcRange } from "../projectiles/arc";
import { underRoof } from "../roofs";
import type { Sighting } from "../state";
import { sightingOf } from "../team-sight";
import { friendly, hostile, type Side } from "../teams/teams";
import { pivotOf } from "./mount";
import type { CrewedEntity, MountDef } from "./types";
import type { KnownSoldier } from "../known";

/** A point is shelled only this far (m) inside the tube's least and most range. */
export const SHELL_MARGIN = 2;
/** The blast a round without one is taken to have, for the friends round its target (m): a smoke shell's. */
const NO_BLAST = 3;

/** The least and most range of each launcher (by what it fires, how fast, from how high): solved once (costly). */
const reaches = new Map<string, { min: number; max: number }>();

/** How near and how far `mount`, loaded with `ammo`, puts its rounds down (m, round its pivot). */
export function reachOf(mount: MountDef, ammo: string): { min: number; max: number } {
  const fire = ITEMS.get(mount.item).fire;
  if (fire?.kind !== "projectile") return { min: 0, max: 0 };
  const projectile = AMMO.find(ammo)?.projectile ?? fire.projectile;
  const key = `${projectile}|${fire.speed}|${mount.at.z}`;
  let r = reaches.get(key);
  if (!r) {
    r = arcRange(PROJECTILES.get(projectile), fire.speed, mount.at.z);
    reaches.set(key, r);
  }
  return r;
}

/** A tube as the rule reads it: where it pivots, how near and far it reaches, how wide its round bursts and scatters. */
export interface Tube {
  x: number;
  y: number;
  min: number;
  max: number;
  /** Its loaded round's blast radius (m). */
  blast: number;
  dispersion: DispersionDef | null;
}

export const newTube = (): Tube => ({ x: 0, y: 0, min: 0, max: 0, blast: 0, dispersion: null });

const pivot = { x: 0, y: 0 };

/** Mount `mount` of `e`, loaded with `ammo`, as a tube (into `out`). */
export function tubeOf(e: CrewedEntity, mount: MountDef, ammo: string, out: Tube): Tube {
  const fire = ITEMS.get(mount.item).fire;
  const launcher = fire?.kind === "projectile" ? fire : null;
  const reach = reachOf(mount, ammo);
  pivotOf(e, mount, pivot);
  out.x = pivot.x;
  out.y = pivot.y;
  out.min = reach.min;
  out.max = reach.max;
  const payload = PROJECTILES.get(AMMO.find(ammo)?.projectile ?? launcher?.projectile ?? "").payload;
  out.blast = payload.kind === "blast" ? payload.radius : NO_BLAST;
  out.dispersion = launcher?.dispersion ?? null;
  return out;
}

/**
 * Where `side`'s `tube` may shell soldier `o` now: its team's record of it (the point is the record's `x`, `y`) —
 * or null: no enemy of its, not known of (seen now, or within `memory` s), out of reach, under a roof, or too near
 * one of its own.
 */
export function shellSpot(ctx: SimRead, side: Readonly<Side>, tube: Readonly<Tube>, o: Readonly<KnownSoldier>, memory: number): Readonly<Sighting> | null {
  const st = ctx.state;
  if (!o.alive || !hostile(st, side, o)) return null;
  const seen = sightingOf(st, side.team, o.id);
  if (!seen || (!seen.seen && st.time - seen.at > memory)) return null;
  const d = smath.hypot(seen.x - tube.x, seen.y - tube.y);
  if (d < tube.min + SHELL_MARGIN || d > tube.max - SHELL_MARGIN || underRoof(ctx.map, seen.x, seen.y)) return null;
  const safe = tube.blast + (tube.dispersion ? dispersionAt(tube.dispersion, d) : 0);
  for (const f of st.soldiers) if (f.alive && f.id !== o.id && friendly(st, side, f) && smath.hypot(f.x - seen.x, f.y - seen.y) < safe) return null;
  return seen;
}
