/**
 * The entity store (foundation §3.3, F1): `state.entities` — every world
 * object but the soldiers, plain records in id order — and what the sim does
 * with it: `spawn` (an id from `state.nextId`; emits `entity`), `remove`
 * (marks it dead; emits `entityEnd`), `get`, `all(kind)`, and the phases of
 * the tick (`runPhase`: the kinds of a phase step their entities in id
 * order; the dead are compacted at its end).
 *
 * The same-tick rules keep today's order: an entity made during the tick
 * steps in its own phase if that phase has not started yet — a grenade thrown
 * by a soldier flies the same tick, a weapon a blast knocks loose tumbles
 * from the next — and one made during its own phase first steps next tick.
 *
 * The spatial hash (sim/world/spatial-hash.ts) indexes every soldier under
 * `LAYER.Body` and every entity whose kind has layers; `near` and `along`
 * answer from it — ids ascending, tested against live positions — exactly
 * what a scan of everything would. It is synced as the soldiers' stage and
 * each phase start (a soldier also as its turn ends: a respawn is a jump);
 * spawns and removals update it at once; a query outside `Sim.step` (a
 * sandbox action, a test moving things by hand) syncs first.
 *
 * Everything here but `state.entities` is derived (the id map, the per-kind
 * lists, the hash): rebuilt on construction, `reset()` and a snapshot load
 * (`rebuild`). The sim holds one World (`ctx.world`).
 *
 * An inert store (`new World(host, true)`: a prediction's, sim/predict.ts)
 * answers every query over its host's state and changes nothing in it: what
 * it is asked to spawn is made and handed back but never joins the world,
 * and what it is asked to remove stays.
 */
import type { AreaEntity } from "../areas/types";
import type { SimContext } from "../context";
import type { SimEventMap } from "../events";
import type { SimState, Soldier } from "../state";
import { LAYER, type Entity, type EntityFields, type EntityKindDef, type EntityKindId, type Phase } from "./entity";
import { entityKinds, kindOf } from "./kind-registry";
import { HASH_PAD, SpatialHash, type HashSlot } from "./spatial-hash";

/** What the store needs from the sim: the state it lives in, the map's size, and the event channel. */
export interface WorldHost {
  readonly state: SimState;
  readonly map: { readonly w: number; readonly h: number };
  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void;
  // appended (prediction's seam, sim/predict.ts)
  /** An inert store's host is told what was made and not kept: what a predicted step would have put into the world. */
  made?(e: Entity): void;
}

/** What the hash holds: soldiers and entities. */
type Thing = Soldier | Entity;

const NONE: readonly Entity[] = [];

/**
 * The queries' exact tests take a nanometre more than asked, so the callers'
 * own tests (a `Math.hypot` against the same bound) are never stricter than
 * they are: what a query leaves out, a scan of everything would have too.
 */
const SLACK = 1e-9;

const isEntity = (t: Thing): t is Entity => (t as Entity).kind !== undefined;
/** How far a thing reaches from its centre now. */
const extentOf = (t: Thing): number => (isEntity(t) ? kindOf(t).extent(t) : t.radius);

export class World {
  /** Live and just-removed entities by id (derived). */
  private readonly byId = new Map<number, Entity>();
  /** `all(kind)`'s lists, valid while `version` is `listed`. */
  private readonly lists = new Map<EntityKindId, Entity[]>();
  private version = 0;
  private listed = -1;
  /** `sightBlockers()`'s list, valid while `version` is `blocked`. */
  private blockers: readonly AreaEntity[] = [];
  private blocked = -1;
  /** `hasFootprints()`'s answer, valid while `version` is `footed`. */
  private footprints = false;
  private footed = -1;
  /** `hasBlockers()`'s answer, valid while `version` is `boxed`. */
  private boxes = false;
  private boxed = -1;
  /** Something was removed and waits for the compaction. */
  private pending = false;
  /** Inside `Sim.step` (a removal outside it compacts at once: `dead` is never true between ticks). */
  private stepping = false;
  /** The entities stepping in the current phase (reused). */
  private readonly due: Entity[] = [];
  /** Soldiers and indexed entities by cell (derived). */
  private readonly hash: SpatialHash<Thing>;
  /** The soldiers in the hash, by id. */
  private readonly soldiers = new Map<number, Soldier>();
  /** A query's candidates (reused). */
  private readonly found: HashSlot<Thing>[] = [];

  /** `inert`: a store that changes nothing in its host's state (see the header). */
  constructor(
    private readonly host: WorldHost,
    private readonly inert = false,
  ) {
    this.hash = new SpatialHash(host.map.w, host.map.h);
    this.rebuild();
  }

  /**
   * Put a new entity of `kind` into the world: the next id, the header's
   * fields and the kind's own, in the order the caller wrote them (one
   * factory per kind keeps the record's shape fixed). Emits `entity`.
   */
  spawn<E extends Entity, V>(kind: EntityKindDef<E, V>, fields: EntityFields<E>): E {
    return this.add(kind, fields, this.host.state.nextId++);
  }

  /**
   * Put what the map places into the world at populate (racks, item spawns;
   * later vehicles, emplacements): as `spawn`, with an id from the map's own
   * range (`state.nextMapId`, MAP_IDS). The dummies keep theirs from
   * `nextId`, as they had them before the store.
   */
  place<E extends Entity, V>(kind: EntityKindDef<E, V>, fields: EntityFields<E>): E {
    return this.add(kind, fields, this.host.state.nextMapId++);
  }

  private add<E extends Entity, V>(kind: EntityKindDef<E, V>, fields: EntityFields<E>, id: number): E {
    const { x, y, z, vx, vy, vz, angle, owner, team, ...own } = fields as EntityFields<Entity> & Record<string, unknown>;
    const e = { id, kind: kind.id, x, y, z, vx, vy, vz, angle, owner, team, dead: false, ...own } as unknown as E;
    // An inert store's spawn is made, and no more: it joins nothing and nobody hears of it (but its host, if it asks).
    if (this.inert) {
      this.host.made?.(e);
      return e;
    }
    // In id order: after everything with a lower id (a spawn goes before the map's range at the end).
    const list = this.host.state.entities;
    let at = list.length;
    while (at > 0 && list[at - 1]!.id > id) at--;
    if (at === list.length) list.push(e);
    else list.splice(at, 0, e);
    this.byId.set(e.id, e);
    this.version++;
    this.index(e);
    this.host.emit("entity", { entityId: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, owner: e.owner });
    return e;
  }

  /**
   * Put `record` — one the world held once, gone from it now — back as it was, under its own id (sim/round-restore.ts:
   * a map's piece a round took out, the truck that blew up). Emits `entity`.
   */
  putBack<E extends Entity>(record: E): E {
    // (One taken out this very phase still waits for the compaction under that id: it goes first.)
    if (this.byId.has(record.id)) this.compact();
    const { id, kind: _kind, dead: _dead, ...fields } = record;
    return this.add(kindOf(record), fields as unknown as EntityFields<E>, id);
  }

  /** Entity `e` was set somewhere, or set back, by fiat (sim/round-restore.ts): re-bucketed, and the store's lists asked anew. */
  moved(e: Entity): void {
    if (e.dead || this.inert) return;
    this.version++;
    this.index(e);
  }

  /** Take an entity out of the world (`reason`: "went-off", "picked-up", "expired" …). Emits `entityEnd`. */
  remove(e: Entity, reason: string): void {
    if (e.dead || this.inert) return;
    e.dead = true;
    this.pending = true;
    this.version++;
    this.hash.remove(e.id);
    this.host.emit("entityEnd", { entityId: e.id, kind: e.kind, reason });
    if (!this.stepping) this.compact();
  }

  /** A live entity by id. */
  get(id: number): Entity | undefined {
    const e = this.byId.get(id);
    return e && !e.dead ? e : undefined;
  }

  /** Every live entity of a kind, in id order. Do not keep it: a spawn or a removal makes a new list. */
  all<E extends Entity, V>(kind: EntityKindDef<E, V>): readonly E[] {
    if (this.listed !== this.version) {
      this.lists.clear();
      this.listed = this.version;
    }
    let list = this.lists.get(kind.id);
    if (!list) {
      list = [];
      for (const e of this.host.state.entities) if (e.kind === kind.id && !e.dead) list.push(e);
      this.lists.set(kind.id, list);
    }
    return (list.length > 0 ? list : NONE) as readonly E[];
  }

  /**
   * The areas that hide what lies behind them (smoke: every entity whose kind's `blocksSight` says so), in id order —
   * what `lineOfSight`, the bots, team sight, the flashbang, the carves and the client's eye row, veil and sight read
   * (they were `state.smokes` before foundation P5). Do not keep it: a spawn or a removal makes a new list.
   */
  sightBlockers(): readonly AreaEntity[] {
    if (this.blocked !== this.version) {
      this.blocked = this.version;
      let out: AreaEntity[] | null = null;
      for (const e of this.host.state.entities) {
        if (e.dead || !kindOf(e).blocksSight?.(e)) continue;
        (out ??= []).push(e as AreaEntity);
      }
      this.blockers = out ?? (NONE as readonly AreaEntity[]);
    }
    return this.blockers;
  }

  /**
   * Does anything stand on the floor for soldiers to walk round — an entity whose kind has a `footprint` (an
   * emplacement's gun, a drone station's table, a safe)? A world without one skips that query as they move.
   */
  hasFootprints(): boolean {
    if (this.footed !== this.version) {
      this.footed = this.version;
      this.footprints = this.host.state.entities.some((e) => !e.dead && kindOf(e).footprint !== undefined);
    }
    return this.footprints;
  }

  /**
   * Is there anything under `LAYER.Blocker` — a hull, a wreck, a building: what may be a solid box soldiers walk
   * round (sim/world/blockers.ts)? A world without one skips that query as they move.
   */
  hasBlockers(): boolean {
    if (this.boxed !== this.version) {
      this.boxed = this.version;
      this.boxes = this.host.state.entities.some((e) => !e.dead && (kindOf(e).layers & LAYER.Blocker) !== 0);
    }
    return this.boxes;
  }

  /** Forget everything derived and index `state.entities` and the soldiers afresh (construction, reset, a snapshot load). */
  rebuild(): void {
    this.byId.clear();
    this.hash.clear();
    this.soldiers.clear();
    for (const e of this.host.state.entities) this.byId.set(e.id, e);
    this.pending = this.host.state.entities.some((e) => e.dead);
    this.version++;
    if (!this.stepping) this.compact();
    this.sync();
  }

  /** `Sim.step` begins (removals wait for the phase's end; the hash is synced for the soldiers' stage) or ends. */
  beginStep(): void {
    this.stepping = true;
    this.sync();
  }

  endStep(): void {
    this.compact();
    this.stepping = false;
  }

  /**
   * One phase of the tick: `before` (what else runs in it: statuses, lists not
   * yet on the store), then each kind of the phase `begin`s, then its
   * entities step in id order — those alive as the phase started — and the
   * removed ones are compacted.
   */
  runPhase(ctx: SimContext, phase: Phase, before?: (ctx: SimContext) => void): void {
    this.sync();
    before?.(ctx);
    const due = this.due;
    due.length = 0;
    for (const e of this.host.state.entities) if (!e.dead && kindOf(e).phase === phase) due.push(e);
    const kinds = entityKinds();
    for (const id in kinds) {
      const kind = kinds[id]!;
      if (kind.phase === phase) kind.begin?.(ctx);
    }
    for (const e of due) if (!e.dead) kindOf(e).step?.(ctx, e);
    due.length = 0;
    this.compact();
  }

  // ------------------------------------------------------------ the spatial hash

  /**
   * Re-bucket everything that moved to other cells since the last sync: every
   * soldier (the living and the fallen: callers ask `alive`) and every
   * indexed entity. Soldiers gone from the roster leave the hash.
   */
  sync(): void {
    const roster = this.host.state.soldiers;
    for (const s of roster) this.touch(s);
    if (this.soldiers.size !== roster.length) this.sweepSoldiers();
    for (const e of this.host.state.entities) if (!e.dead) this.index(e);
  }

  /**
   * A soldier moved by fiat (its turn in the tick: a respawn is a jump): re-bucket it now. One riding inside a hull
   * (`hidden`: a vehicle's driver or passenger) is under no layer: no body query finds it.
   */
  touch(s: Soldier): void {
    this.soldiers.set(s.id, s);
    this.hash.put(s.id, s, s.x, s.y, s.radius, s.hidden ? 0 : LAYER.Body);
  }

  /** A soldier left the roster. */
  forgetSoldier(id: number): void {
    this.soldiers.delete(id);
    this.hash.remove(id);
  }

  /** A soldier in the hash by id. */
  soldier(id: number): Soldier | undefined {
    return this.soldiers.get(id);
  }

  /**
   * Ids (soldiers and entities) under `layers` whose reach — a soldier's
   * radius, an entity kind's `extent` — comes within `r` of (x, y), where they
   * are now; ascending. `out` is cleared and returned.
   */
  near(x: number, y: number, r: number, layers: number, out: number[]): number[] {
    if (!this.stepping) this.sync();
    out.length = 0;
    const found = this.found;
    found.length = 0;
    this.hash.gatherNear(x, y, r + HASH_PAD, layers, found);
    for (const slot of found) {
      const t = slot.thing;
      if (isEntity(t) && t.dead) continue;
      const reach = r + extentOf(t) + SLACK;
      const dx = t.x - x;
      const dy = t.y - y;
      if (dx * dx + dy * dy <= reach * reach) out.push(slot.id);
    }
    found.length = 0;
    return out.sort(ascending);
  }

  /** Ids under `layers` whose reach comes within `pad` of the segment (x0, y0)–(x1, y1), where they are now; ascending. */
  along(x0: number, y0: number, x1: number, y1: number, pad: number, layers: number, out: number[]): number[] {
    if (!this.stepping) this.sync();
    out.length = 0;
    const found = this.found;
    found.length = 0;
    this.hash.gatherAlong(x0, y0, x1, y1, pad + HASH_PAD, layers, found);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy;
    for (const slot of found) {
      const t = slot.thing;
      if (isEntity(t) && t.dead) continue;
      const k = len2 > 0 ? Math.min(1, Math.max(0, ((t.x - x0) * dx + (t.y - y0) * dy) / len2)) : 0;
      const ex = t.x - (x0 + dx * k);
      const ey = t.y - (y0 + dy * k);
      const reach = pad + extentOf(t) + SLACK;
      if (ex * ex + ey * ey <= reach * reach) out.push(slot.id);
    }
    found.length = 0;
    return out.sort(ascending);
  }

  /**
   * Sync, then compare the hash with a fresh build: every soldier and indexed
   * entity bucketed exactly over the cells its reach covers, under its layers,
   * nothing else in it; and what the queries' callers rely on — the store and
   * the roster in id order (soldiers first "in roster order" is ids
   * ascending). [] when sound. Tests (the soaks run it every tick).
   */
  verify(): string[] {
    this.sync();
    const out = this.hash.problems();
    const { soldiers, entities } = this.host.state;
    for (let i = 1; i < soldiers.length; i++) if (soldiers[i]!.id <= soldiers[i - 1]!.id) out.push(`the roster is not in id order at ${i}`);
    for (let i = 1; i < entities.length; i++) if (entities[i]!.id <= entities[i - 1]!.id) out.push(`the store is not in id order at ${i}`);
    const want = new Map<number, [Thing, number]>();
    for (const s of this.host.state.soldiers) want.set(s.id, [s, LAYER.Body]);
    for (const e of this.host.state.entities) {
      const layers = kindOf(e).layers;
      if (!e.dead && layers !== 0) want.set(e.id, [e, layers]);
    }
    for (const id of this.hash.ids()) if (!want.has(id)) out.push(`the hash holds ${id}, which is not in the world`);
    for (const [id, [t]] of want) {
      const range = this.hash.slotRange(id);
      const should = this.hash.rangeOf(t.x, t.y, extentOf(t));
      if (!range) out.push(`${id} is not in the hash`);
      else if (range.join() !== should.join()) out.push(`${id} is bucketed over ${range.join()}, not ${should.join()}`);
      else if (this.hash.thing(id) !== t) out.push(`${id} is bucketed as another object`);
    }
    return out;
  }

  private index(e: Entity): void {
    const kind = kindOf(e);
    if (kind.layers !== 0) this.hash.put(e.id, e, e.x, e.y, kind.extent(e), kind.layers);
  }

  private sweepSoldiers(): void {
    const present = new Set<number>();
    for (const s of this.host.state.soldiers) present.add(s.id);
    for (const id of [...this.soldiers.keys()]) if (!present.has(id)) this.forgetSoldier(id);
  }

  // ------------------------------------------------------------------ compaction

  /** Drop the removed entities from `state.entities` (stable: the rest keep their order). */
  compact(): void {
    if (!this.pending || this.inert) return;
    this.pending = false;
    const list = this.host.state.entities;
    let n = 0;
    for (const e of list) {
      if (e.dead) this.byId.delete(e.id);
      else list[n++] = e;
    }
    list.length = n;
    this.version++;
  }
}

const ascending = (a: number, b: number): number => a - b;
