/**
 * What one pass of the filter makes once for every player (docs/plan principle 6; M7): a server asks for each of its
 * clients in turn, tick after tick, and most of what it answers does not depend on who looks — an enemy's body as an
 * onlooker may know it, a door as it stands, everyone's row. A `Pass` holds those for the players of one pass:
 *
 * - **the things** (`briefsOf`): each of the world's, with what every player's `learnThings` asks of it — its kind's
 *   rule, whether it is kept, how far it reaches, sounds and throws light — and its copies (`thingCopy`), one for
 *   each set of groups asked for, made at the first need. A copy is kept from pass to pass while the thing has not
 *   changed (one comparison a thing a pass, whoever asks), so a thing that stands still is the same copy for every
 *   player tick after tick — and a player that holds it has nothing to learn;
 * - **the bodies** (`bodyOf`): a soldier's copy for one set of groups, shared by everyone who knows it so;
 * - **the roster** (`rosterIn`), where the mode hides nothing of it.
 *
 * A pass is the players of one moment: between two of them nothing is written to the sim. Whoever runs the filter
 * says when a new one begins (`beginPass`: sim/interest/filter.ts does, by the tick and the order it is asked in).
 * What a pass hands out is to be read, never written — as everything a share holds.
 */
import type { SimWhole } from "../context";
import { entityUnchanged, GROUPS, projectEntity } from "../field-groups";
import { nobodys, type PlayerView } from "../perception/player";
import type { RosterRow, Soldier } from "../state";
import { modeById } from "../teams/mode-registry";
import type { Entity } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import { bodyCopy } from "./bodies";
import { interestOf, type KindInterest } from "./kinds";
import { rosterFor } from "./roster";

/** One of the world's things, as every player's `learnThings` asks of it in a pass. */
export interface Brief {
  readonly e: Entity;
  readonly rule: KindInterest;
  /** Kept as last seen, once known. */
  readonly keeps: boolean;
  /** How far round its middle the cheap half of "is it seen" looks (m): as far as its kind says it reaches and a little, or as far as it throws light. */
  readonly pad: number;
  /** How far the sound it makes all along carries now (m; 0: none). */
  readonly hum: number;
  /** Its copies made this pass, by `COPY` (null: not asked for yet). */
  readonly copies: (Entity | null)[];
}

export interface Pass {
  /** The world's things, in the state's order (null: not asked for yet in this pass). */
  briefs: Brief[] | null;
  /** The copies handed out, from pass to pass: by thing and whose they are (`id * COPY.length + which`). */
  readonly kept: Map<number, Entity>;
  /** The soldiers' copies made this pass, by soldier and groups. */
  readonly bodies: Map<number, Soldier>;
  /** Everyone's row, where the mode hides nothing of it (null: not asked for yet). */
  roster: RosterRow[] | null;
}

const ONLOOKER = GROUPS.public | GROUPS.presence;
const SIDE = ONLOOKER | GROUPS.team;
const OWN = SIDE | GROUPS.owner;
/** Whose a thing's copy is: an onlooker's, its side's, its owner's (a spectator's too: all but the server's own). */
const COPY = [ONLOOKER, SIDE, OWN] as const;
/** The fields a body's copy is made of (the groups' bits; what else a caller's `groups` says — how it knows the body — is not the copy's). */
const TOLD = GROUPS.public | GROUPS.presence | GROUPS.team | GROUPS.owner | GROUPS.server;

export const newPass = (): Pass => ({ briefs: null, kept: new Map(), bodies: new Map(), roster: null });

/** A new pass begins: the sim may have been written to since the last. (The things' copies stay: each is looked at again before it is handed out.) */
export function beginPass(pass: Pass): void {
  pass.briefs = null;
  pass.bodies.clear();
  pass.roster = null;
}

/** The world's things for this pass (made once). */
export function briefsOf(pass: Pass, ctx: SimWhole): readonly Brief[] {
  if (pass.briefs) return pass.briefs;
  const out: Brief[] = [];
  for (const e of ctx.state.entities) {
    const rule = interestOf(e.kind);
    const light = rule.light ? rule.light(ctx, e) : 0;
    out.push({ e, rule, keeps: rule.keeps !== undefined && rule.keeps(e), pad: Math.max(kindOf(e).extent(e) + 1, light), hum: rule.hum ? rule.hum(ctx, e) : 0, copies: [null, null, null] });
  }
  // (Copies of things that are no more go, now and then.)
  if (pass.kept.size > (out.length + 16) * COPY.length * 2) {
    const live = new Set<number>();
    for (const b of out) live.add(b.e.id);
    for (const key of pass.kept.keys()) if (!live.has(Math.floor(key / COPY.length))) pass.kept.delete(key);
  }
  return (pass.briefs = out);
}

/**
 * The copy of thing `b` for `groups` (an onlooker's, its side's or its owner's): the one handed out before, while
 * the thing is as it was; else a new one. The same object for every player that asks in this pass.
 */
export function thingCopy(pass: Pass, b: Brief, groups: number): Entity | null {
  const which = groups === ONLOOKER ? 0 : groups === SIDE ? 1 : 2;
  const made = b.copies[which];
  if (made) return made;
  const key = b.e.id * COPY.length + which;
  const had = pass.kept.get(key);
  const rec = had && entityUnchanged(b.e, had, COPY[which]!) ? had : (projectEntity(b.e, COPY[which]!) as Entity | null);
  if (rec) pass.kept.set(key, rec);
  b.copies[which] = rec;
  return rec;
}

/** How a body is known beside its groups (sim/interest/bodies.ts BY_EAR, BY_LIGHT, BY_TEAM, LATELY: bits 16 to 19), as four bits of a copy's key. */
const HOW = 15 << 16;

/** Soldier `s` as `groups` may know it (sim/interest/bodies.ts `bodyCopy`): one copy for everyone who knows it so in this pass. */
export function bodyOf(pass: Pass, s: Readonly<Soldier>, groups: number): Soldier {
  const key = s.id * 512 + (groups & TOLD) + ((groups & HOW) >> 11);
  let copy = pass.bodies.get(key);
  if (!copy) pass.bodies.set(key, (copy = bodyCopy(s, groups)));
  return copy;
}

/** Everyone's row as the player with view `view` may know it (sim/interest/roster.ts): one list for every player the mode hides nothing from. */
export function rosterIn(pass: Pass, ctx: Pick<SimWhole, "state">, view: Readonly<PlayerView>): RosterRow[] {
  if (!nobodys(view) && modeById(ctx.state.mode.id).hidesDead === true) return rosterFor(ctx, view);
  return (pass.roster ??= rosterFor(ctx, view));
}
