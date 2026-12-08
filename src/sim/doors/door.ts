import { control } from "../hooks/control";
/**
 * The `door` entity kind (docs/plan M14): a door fills a one-tile doorway in a wall, where the map placed one
 * (`SPAWNERS` "door", sim/placements.ts), configured by its definition (DOORS, content/doors.ts).
 *
 * - **Shut, its tile is wall**: solid at wall height, written through the sim's one tile-change path
 *   (sim/damage/tiles.ts `changeTile`: kept in `state.tiles`, announced by `tile`). So everything that reads the tile
 *   field treats it as wall with no rule of its own: bodies, the 2.5D line rule (sight, rounds, blasts), smoke and gas
 *   floods, echoes, and on the client light, shadow and the fog of war. **Open, its tile is floor.**
 * - **E toggles it** (its kind's InteractDef: within DOOR_REACH of its centre, the floor clear to the near edge of its
 *   tile). It is passable the moment it starts to open; shutting, the doorway closes only when its leaf has swung home
 *   (its definition's `swing` s) — and never on a body standing in it: it swings back open.
 * - **Locked**, it opens at once for someone carrying keys (an item tagged `keys`), and to a held E — the progress
 *   dial, its definition's `pick` s — for someone carrying a lockpick (tagged `lockpick`); anyone else only rattles
 *   it. Once unlocked it stays so.
 * - **It is heard** (sim/noise.ts): opened, and when it latches shut — louder when whoever did it was running.
 * - A `door` event says each thing it does: "open", "close" (it starts to swing shut), "shut" (it latched: its tile is
 *   wall again), "unlock", "locked" (rattled), "blocked" (a body in the way).
 *
 * Bots plan through doors they can open and open them on the way (sim/bot-doors.ts).
 */
import { DOORS, ITEMS } from "../content";
import type { SimContext } from "../context";
import { changeTile } from "../damage/tiles";
import type { Carrying, CountedItem } from "../items/inventory";
import type { EntityPlacement } from "../map-placements";
import { SOLID, SOLID_HEIGHT, WALL } from "../map-types";
import { makeNoise, movesLoudly } from "../noise";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { LAYER, PHASE, type EntityKindDef, type HoldDef } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import type { DoorDef, DoorEntity } from "./types";
import type { Known, KnownSoldier } from "../known";

/** How near a soldier's centre must be to a door's (m) to work it: about a metre from its face. */
export const DOOR_REACH = 1.7;
/** The item tags a locked door asks for: a lockpick picks it (a held E), keys open it at once. */
export const DOOR_TAGS = { pick: "lockpick", keys: "keys" } as const;
/** What a lock being picked is called (`Soldier.busy.what`, the `busy` event: the dial's label is by it). */
export const PICK_LOCK = "pick-lock";
/** The hand reaches for a door this far outside its tile (m): the floor there is the doorway's, never the door's. */
const EDGE = 0.02;
/** A body overlapping a door's tile by less than this (m) is not in it (it leans on the frame). */
const CLEAR = 0.01;

export const DOOR: EntityKindDef<DoorEntity> = {
  id: "door",
  phase: PHASE.Static,
  layers: LAYER.Interact,
  extent: () => DOOR_REACH,
  interpolate: false,
  roundScoped: false,
  step: stepDoor,
  interact: {
    reach: DOOR_REACH,
    hold: 0,
    prompt: "door",
    can: (_ctx, s) => s.alive,
    use: useDoor,
    at: handAt,
    channel: pickFor,
    done: picked,
  },
};

/** The item `s` carries that is tagged `tag` (the first, in its inventory's order), if any. */
export function carried<I extends CountedItem>(s: Carrying<I>, tag: string): I | undefined {
  return s.items.find((it) => it.count > 0 && ITEMS.find(it.def)?.tags.includes(tag) === true);
}

/** Is it shut: its leaf home, its tile wall? */
export const isShut = (e: Readonly<Known<DoorEntity>>): boolean => !e.open && e.swing <= 0;

/** Could `s` open it now without picking it: it is not locked, or `s` carries keys. */
export const opensFor = (s: Carrying<CountedItem>, e: Readonly<Known<DoorEntity>>): boolean => !e.locked || carried(s, DOOR_TAGS.keys) !== undefined;

/** Where the hand reaches for it: the point of its tile's edge nearest the soldier, a little outside (in the doorway: where it stands). */
function handAt(s: Pick<KnownSoldier, "x" | "y">, e: Pick<DoorEntity, "tx" | "ty">, out: { x: number; y: number }): void {
  const x = Math.min(e.tx + 1, Math.max(e.tx, s.x));
  const y = Math.min(e.ty + 1, Math.max(e.ty, s.y));
  const dx = s.x - x;
  const dy = s.y - y;
  const d = Math.sqrt(dx * dx + dy * dy);
  out.x = d > EDGE ? x + (dx / d) * EDGE : s.x;
  out.y = d > EDGE ? y + (dy / d) * EDGE : s.y;
}

/** A locked door and a lockpick, and no keys: E must be held for its definition's `pick` s, on the pick. Else a press. */
function pickFor(_ctx: SimContext, s: Soldier, e: DoorEntity): HoldDef | null {
  if (!e.locked || carried(s, DOOR_TAGS.keys)) return null;
  const pick = carried(s, DOOR_TAGS.pick);
  return pick ? { what: PICK_LOCK, time: DOORS.get(e.def).pick, tool: pick.uid } : null;
}

/** The lock gave to the pick: unlocked, and it opens. */
function picked(ctx: SimContext, s: Soldier, e: DoorEntity): void {
  if (e.locked) unlock(ctx, s, e);
  if (e.locked) return;
  if (!e.open) openDoor(ctx, s, e);
}

/** E on a door: locked, keys open it (anyone else rattles it); else it opens, or starts to shut. */
function useDoor(ctx: SimContext, s: Soldier, e: DoorEntity): void {
  if (e.locked) {
    if (!carried(s, DOOR_TAGS.keys)) {
      say(ctx, e, s.id, "locked", false);
      makeNoise(ctx, { x: e.x, y: e.y, z: 1, reach: DOORS.get(e.def).noise.lock, by: s.id, source: e.def, sourceId: e.id });
      return;
    }
    unlock(ctx, s, e);
    if (e.locked) return;
  }
  if (e.open) shutDoor(ctx, s, e);
  else openDoor(ctx, s, e);
}

function say(ctx: SimContext, e: DoorEntity, by: number, what: string, loud: boolean): void {
  ctx.emit("door", { entityId: e.id, def: e.def, soldierId: by, what, loud, x: e.x, y: e.y });
}

/** Its lock gives (keys, or a pick that has done its work): it stays unlocked. */
function unlock(ctx: SimContext, s: Soldier, e: DoorEntity): void {
  if (ctx.hooks.doorStateChange.size && !control(ctx, "doorStateChange", { entityId: e.id, soldierId: s.id, open: e.open, locked: false, reason: "unlock" })) return;
  e.locked = false;
  say(ctx, e, s.id, "unlock", false);
  makeNoise(ctx, { x: e.x, y: e.y, z: 1, reach: DOORS.get(e.def).noise.lock, by: s.id, source: e.def, sourceId: e.id });
}

/**
 * A lockdown (a heist's alarm: sim/heist/police.ts) on it: standing open, it starts to swing shut — nobody's hand, unless
 * a body stands in it —; shut, it locks. True once it is locked (or was already); false while it is still on its way.
 */
export function lockDown(ctx: SimContext, e: DoorEntity): boolean {
  if (e.locked) return true;
  if (e.open || e.swing > 0) {
    if (e.open && !occupied(ctx, e)) {
      e.open = false;
      e.loud = false;
      say(ctx, e, e.by, "close", false);
    }
    return false;
  }
  e.locked = true;
  return true;
}

/** `s` opens it: the doorway is clear from now, its leaf swinging; heard as far as `s` was loud. */
export function openDoor(ctx: SimContext, s: Soldier, e: DoorEntity): void {
  if (ctx.hooks.doorStateChange.size && !control(ctx, "doorStateChange", { entityId: e.id, soldierId: s.id, open: true, locked: e.locked, reason: "open" })) return;
  const def = DOORS.get(e.def);
  const shut = e.swing <= 0;
  e.open = true;
  e.by = s.id;
  e.loud = movesLoudly(s);
  if (shut) setTile(ctx, e, def, false);
  say(ctx, e, s.id, "open", e.loud);
  makeNoise(ctx, { x: e.x, y: e.y, z: 1, reach: e.loud ? def.noise.run : def.noise.open, by: s.id, source: def.id, sourceId: e.id });
}

/** `s` shuts it: its leaf starts home (the doorway closes when it gets there) — unless a body stands in it. */
export function shutDoor(ctx: SimContext, s: Soldier, e: DoorEntity): void {
  if (occupied(ctx, e)) {
    say(ctx, e, s.id, "blocked", false);
    return;
  }
  if (ctx.hooks.doorStateChange.size && !control(ctx, "doorStateChange", { entityId: e.id, soldierId: s.id, open: false, locked: e.locked, reason: "close" })) return;
  e.open = false;
  e.by = s.id;
  e.loud = movesLoudly(s);
  say(ctx, e, s.id, "close", e.loud);
}

/** One tick: its leaf swings toward where it is going; home, its tile is wall again and its latch is heard. */
function stepDoor(ctx: SimContext, e: DoorEntity): void {
  if (e.open ? e.swing >= 1 : e.swing <= 0) return;
  const def = DOORS.get(e.def);
  const step = TICK_DT / Math.max(def.swing, TICK_DT);
  if (e.open) {
    e.swing = Math.min(1, e.swing + step);
    return;
  }
  // Never shut on a body standing in it: it swings back open.
  if (occupied(ctx, e)) {
    e.open = true;
    say(ctx, e, e.by, "blocked", false);
    return;
  }
  e.swing = Math.max(0, e.swing - step);
  if (e.swing > 0) return;
  setTile(ctx, e, def, true);
  say(ctx, e, e.by, "shut", e.loud);
  makeNoise(ctx, { x: e.x, y: e.y, z: 1, reach: e.loud ? def.noise.run : def.noise.shut, by: e.by, source: def.id, sourceId: e.id });
}

/** Its tile as wall (`shut`: solid at wall height, of its definition's material) or as the floor the map has there. */
function setTile(ctx: SimContext, e: DoorEntity, def: DoorDef, shut: boolean): void {
  const map = ctx.map;
  const flags = map.flagsAt(e.tx, e.ty);
  if (shut) changeTile(ctx, e.tx, e.ty, { hp: 0, solid: SOLID.Wall, height: SOLID_HEIGHT[SOLID.Wall]!, wall: WALL[def.wall], flags });
  else changeTile(ctx, e.tx, e.ty, { hp: 0, solid: SOLID.Floor, height: 0, wall: map.data.wall[map.index(e.tx, e.ty)]!, flags });
}

/** Does a circle at (x, y) of radius `r` reach into its tile? */
function reaches(e: Readonly<Known<DoorEntity>>, x: number, y: number, r: number): boolean {
  const dx = x - Math.min(e.tx + 1, Math.max(e.tx, x));
  const dy = y - Math.min(e.ty + 1, Math.max(e.ty, y));
  const reach = Math.max(0, r - CLEAR);
  return dx * dx + dy * dy < reach * reach || (dx === 0 && dy === 0);
}

/**
 * Is anything in its doorway that it must not shut on: a living soldier whose body reaches into its tile, a body
 * entity there (a dummy, a mine, a hull), or a loose thing lying or flying in it (a weapon on the floor, a grenade)?
 */
export function occupied(ctx: SimContext, e: Readonly<Known<DoorEntity>>): boolean {
  for (const s of ctx.state.soldiers) if (s.alive && !s.hidden && reaches(e, s.x, s.y, s.radius)) return true;
  for (const o of ctx.state.entities) {
    if (o.dead || o.id === e.id) continue;
    const kind = kindOf(o);
    const body = kind.body?.(o);
    if (body) {
      if (reaches(e, o.x, o.y, body.r)) return true;
    } else if ((kind.phase === PHASE.Loose || kind.phase === PHASE.Projectile) && reaches(e, o.x, o.y, 0)) return true;
  }
  return false;
}

/** The door filling tile (tx, ty), if any. */
export function doorAt(ctx: Pick<SimContext, "world">, tx: number, ty: number): DoorEntity | null {
  for (const d of ctx.world.all(DOOR)) if (d.tx === tx && d.ty === ty) return d;
  return null;
}

/** A quarter turn: a door's facing is square to its wall. */
const QUARTER = Math.PI / 2;

/**
 * A door in the tile placement `p` stands on, facing its angle squared to the nearest quarter turn: of the definition
 * its `params.def` names (the first when it names none), locked as that says unless `params.locked` does, shut unless
 * `params.open`. Shut, it makes its tile wall at once. Its id is from the map's range.
 */
export function placeDoor(ctx: SimContext, p: EntityPlacement): DoorEntity {
  const named = p.params?.def;
  const def = (typeof named === "string" ? DOORS.find(named) : undefined) ?? DOORS.all[0]!;
  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  const open = p.params?.open === true;
  const locked = typeof p.params?.locked === "boolean" ? p.params.locked : def.locked;
  const e = ctx.world.place(DOOR, {
    x: tx + 0.5,
    y: ty + 0.5,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: Math.round(p.angle / QUARTER) * QUARTER,
    owner: -1,
    team: -1,
    def: def.id,
    tx,
    ty,
    open,
    swing: open ? 1 : 0,
    locked: locked && !open,
    by: -1,
    loud: false,
  });
  if (!open) setTile(ctx, e, def, true);
  return e;
}
