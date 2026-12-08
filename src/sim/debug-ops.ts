/**
 * Debug operations: what the shot harness and the console poke into the sim
 * that no rule of play does — an item put straight into a hand, drawn and
 * ready; an area, a mine or a projectile put down by hand; a vehicle hurt.
 * Each is a function of the sim's context and plain-JSON arguments (an
 * argument left out arrives as null), run by the `debug` action
 * (sim/actions.ts), so a poke is an input like any other: checked, logged
 * with its tick, replayed with the session.
 *
 * A code registry: a track adds its pokes here (or in a file of its own that
 * this one spreads in) and calls them through `debugAction`; an operation
 * answers plain JSON (an id, a count, null). Never play: a server offers them
 * only where its operator allows debugging.
 */
import * as smath from "../core/smath";
import type { SimAction } from "./actions";
import { AREA, endArea, spawnArea, startArea, type AreaFields } from "./areas/area";
import { AREAS, ITEMS, MINES, PROJECTILES } from "./content";
import type { SimContext } from "./context";
import { applyDamage } from "./damage/damage";
import { MINE, type MineEntity } from "./deployables/mine";
import { TILES_ONLY, traceLine } from "./hitscan";
import { WALL_Z } from "./items/deploy";
import type { ItemInstance } from "./items/inventory";
import { holdNow, putIn } from "./loadout";
import { blast } from "./projectiles/blast";
import { launchProjectile, type Launch } from "./projectiles/launch";
import type { Soldier } from "./state";
import type { JsonValue } from "./teams/mode-registry";
import { VEHICLE } from "./vehicles/vehicle";
import { BUILD_DEBUG_OPS } from "./build/debug";
import { fillMouth, SAFE } from "./heist/safe";
import type { SafeEntity } from "./heist/types";

/** An item instance's fields a kit shortcut may set. */
export type ItemFields = Partial<Pick<ItemInstance, "mag" | "reserve" | "count">>;

/** An area put down by hand (`areas.add`): where, which definition (default: a smoke cloud), whose, and any of the record's fields. */
export interface AreaSpec extends AreaFields {
  readonly x: number;
  readonly y: number;
  readonly def?: string;
  readonly owner?: number;
  readonly team?: number;
  readonly item?: string;
}

/** How a mine is planted by hand: still arming (default: armed at once), and the item it counts as (default: its definition). */
export interface MineSpec {
  readonly arming?: boolean;
  readonly item?: string;
}

const soldierOf = (ctx: SimContext, id: number): Soldier | undefined => ctx.state.soldiers.find((s) => s.id === id);

/** A mine of `def` planted at `at` by soldier `owner`, as its kind's factory makes it; its id. Throws for no such soldier. */
function plant(ctx: SimContext, def: string, owner: number, at: { x: number; y: number; z: number; angle: number }, o: MineSpec | null | undefined): number {
  const by = soldierOf(ctx, owner);
  if (!by) throw new Error(`No soldier ${owner} to own the mine`);
  const m: MineEntity = MINE.deploy!(ctx, by, MINES.get(def).id, at);
  if (!o?.arming) m.armIn = 0;
  m.item = o?.item ?? m.def;
  return m.id;
}

/** `fields` as numbers only (a field that is no finite number is left as the item has it). */
function setFields(it: ItemInstance, fields: ItemFields | null | undefined): void {
  if (!fields) return;
  for (const k of ["mag", "reserve", "count"] as const) {
    const v = fields[k];
    if (typeof v === "number" && Number.isFinite(v)) it[k] = v;
  }
}

/** A fresh `item` in soldier `id`'s category (sim/loadout.ts `putIn`), its fields set: the instance, or null. */
function stowed(ctx: SimContext, id: number, item: string, fields: ItemFields | null | undefined): { s: Soldier; it: ItemInstance } | null {
  const s = soldierOf(ctx, id);
  if (!s || !ITEMS.has(item)) return null;
  const it = putIn(ctx.state, s, item);
  setFields(it, fields);
  return { s, it };
}

export const DEBUG_OPS = {
  /** `item` in soldier `id`'s hand at once, drawn and at rest: no draw, reload, cycle, swing or pin under way. Its uid (-1: none). */
  "kit.arm"(ctx: SimContext, id: number, item: string, fields?: ItemFields | null): number {
    const got = stowed(ctx, id, item, fields);
    if (!got) return -1;
    holdNow(got.s, got.it);
    Object.assign(got.s, { drawTimer: 0, reloadStage: "idle", reloadTimer: 0, fireCooldown: 0, actionTimer: 0, grenadeHold: 0 });
    return got.it.uid;
  },
  /** A fresh `item` in its category, the hands left alone (unless it took the place of what was in them). Its uid (-1: none). */
  "kit.stow"(ctx: SimContext, id: number, item: string, fields?: ItemFields | null): number {
    return stowed(ctx, id, item, fields)?.it.uid ?? -1;
  },
  /** The carried `item` in hand at once, the timers untouched. Its uid (-1: not carried). */
  "kit.pick"(ctx: SimContext, id: number, item: string): number {
    const s = soldierOf(ctx, id);
    const it = s?.items.find((x) => x.def === item);
    if (!s || !it) return -1;
    holdNow(s, it);
    return it.uid;
  },

  // ------------------------------------------------------------------ areas (`__scrim.ext.areas`)
  /** An area record put down by hand (sim/areas/area.ts `spawnArea`: no events but the world's, no cap). Its id. */
  "areas.add"(ctx: SimContext, o: AreaSpec): number {
    // A cloud unless it says: the first area that hides what is behind it.
    const def = o.def != null ? AREAS.get(o.def) : AREAS.all.find((d) => d.sight !== undefined)!;
    return spawnArea(ctx, def, { x: o.x, y: o.y, owner: o.owner ?? -1, team: o.team ?? -1, item: o.item ?? def.id, source: -1 }, o).id;
  },
  /** An area started as play starts one (`startArea`: announced, capped), soldier `owner`'s (-1: nobody's). Its id. */
  "areas.start"(ctx: SimContext, def: string, x: number, y: number, owner?: number | null): number {
    const by = owner ?? -1;
    return startArea(ctx, def, { x, y, owner: by, team: soldierOf(ctx, by)?.team ?? -1, item: def, source: -1 }).id;
  },
  /** Every area (of definition `def`, when given) ended. How many. */
  "areas.clear"(ctx: SimContext, def?: string | null): number {
    const ending = ctx.world.all(AREA).filter((a) => def == null || a.def === def);
    for (const a of ending) endArea(ctx, a, "removed");
    return ending.length;
  },
  /** A blast at (x, y, z): projectile `item`'s payload, else the first projectile's that is a blast. False: no such blast. */
  "areas.blast"(ctx: SimContext, x: number, y: number, item?: string | null, z?: number | null): boolean {
    const def = item != null ? PROJECTILES.find(item) : PROJECTILES.all.find((p) => p.payload.kind === "blast");
    if (def?.payload.kind !== "blast") return false;
    blast(ctx, { id: -1, owner: -1, team: -1, item: def.id, x, y, z: z ?? 0 }, def.payload);
    return true;
  },

  // ------------------------------------------------------------------ mines (`__scrim.ext.deployables`)
  /** A mine of `def` on the floor at (x, y) facing `angle`, soldier `owner`'s. Its id. */
  "mines.plant"(ctx: SimContext, def: string, owner: number, x: number, y: number, angle: number, o?: MineSpec | null): number {
    return plant(ctx, def, owner, { x, y, z: 0, angle }, o);
  },
  /** A mine of `def` on the first wall from (x, y) along `aim`, facing out of it. Its id. Throws where there is no wall. */
  "mines.wall"(ctx: SimContext, def: string, owner: number, x: number, y: number, aim: number, o?: MineSpec | null): number {
    const hit = traceLine(ctx.map, x, y, WALL_Z, smath.cos(aim), smath.sin(aim), 0, 30, TILES_ONLY);
    if (!hit) throw new Error(`No wall from (${x}, ${y}) along ${aim}`);
    return plant(ctx, def, owner, { x: hit.x + hit.nx * 0.02, y: hit.y + hit.ny * 0.02, z: WALL_Z, angle: smath.atan2(hit.ny, hit.nx) }, o);
  },
  /** Every mine out of the world. How many. */
  "mines.clear"(ctx: SimContext): number {
    const all = [...ctx.world.all(MINE)];
    for (const m of all) ctx.world.remove(m, "removed");
    return all.length;
  },

  // ------------------------------------------------------------------ projectiles, vehicles
  /** A projectile launched as a launcher launches one (`launchProjectile`: announced). Its id. */
  "projectiles.launch"(ctx: SimContext, l: Launch): number {
    return launchProjectile(ctx, l)?.id ?? -1;
  },
  /** Vehicle `id` takes `damage` (a crushing blow from nobody). What it took (0: no such vehicle). */
  "vehicles.hurt"(ctx: SimContext, id: number, damage: number): number {
    const e = ctx.world.get(id);
    if (e?.kind !== VEHICLE.id) return 0;
    return applyDamage(ctx, id, { attackerId: -1, source: "world", damage, angle: 0, x: e.x, y: e.y, z: 1, type: "crush", penetration: 1, byId: -1, fromAbove: false });
  },

  // ------------------------------------------------------------------ buildings (`__scrim.ext.build`; sim/build/debug.ts)
  ...BUILD_DEBUG_OPS,
  // ------------------------------------------------------------------ the heist (the shot harness's stills)
  /**
   * Another bag of what safe `id` holds laid in its open mouth, soldier `owner`'s side's to take (a still of the open
   * safe with its bag, beside a thief who already carries one). Its id (-1: no such safe, it is shut, or it holds nothing).
   */
  "heist.bag"(ctx: SimContext, id: number, owner: number): number {
    const e = ctx.world.get(id);
    const by = soldierOf(ctx, owner);
    if (e?.kind !== SAFE.id || !(e as SafeEntity).open || !by) return -1;
    return fillMouth(ctx, e as SafeEntity, by.id, by.team)?.id ?? -1;
  },
} satisfies Record<string, (ctx: SimContext, ...args: never[]) => JsonValue | undefined>;

export type DebugOp = keyof typeof DEBUG_OPS;

/** The arguments of operation `K`, after the sim's context. */
export type DebugArgs<K extends DebugOp> = (typeof DEBUG_OPS)[K] extends (ctx: SimContext, ...args: infer A) => unknown ? A : never;

/** What operation `K` answers. */
export type DebugResult<K extends DebugOp> = ReturnType<(typeof DEBUG_OPS)[K]>;

/** The `debug` action that runs operation `op` with `args` (dispatch it; cast its answer to `DebugResult<K>`). */
export const debugAction = <K extends DebugOp>(op: K, ...args: DebugArgs<K>): SimAction => ({ type: "debug", op, args: args as unknown as JsonValue[] });

/** Run operation `op` (an unknown one: undefined). The arguments are the action's: plain JSON, null where one was left out. */
export function runDebugOp(ctx: SimContext, op: string, args: readonly JsonValue[]): JsonValue | undefined {
  if (!Object.hasOwn(DEBUG_OPS, op)) return undefined;
  const fn = DEBUG_OPS[op as DebugOp] as (ctx: SimContext, ...args: readonly JsonValue[]) => JsonValue | undefined;
  return fn(ctx, ...args);
}
