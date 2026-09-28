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
 * Everything here but `state.entities` is derived (the id map, the per-kind
 * lists): rebuilt on construction, `reset()` and a snapshot load
 * (`rebuild`). The sim holds one World (`ctx.world`).
 */
import type { SimContext } from "../context";
import type { SimEventMap } from "../events";
import type { SimState } from "../state";
import type { Entity, EntityFields, EntityKindDef, EntityKindId, Phase } from "./entity";
import { ENTITY_KINDS, kindOf } from "./kinds";

/** What the store needs from the sim: the state it lives in, and the event channel. */
export interface WorldHost {
  readonly state: SimState;
  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void;
}

const NONE: readonly Entity[] = [];

export class World {
  /** Live and just-removed entities by id (derived). */
  private readonly byId = new Map<number, Entity>();
  /** `all(kind)`'s lists, valid while `version` is `listed`. */
  private readonly lists = new Map<EntityKindId, Entity[]>();
  private version = 0;
  private listed = -1;
  /** Something was removed and waits for the compaction. */
  private pending = false;
  /** Inside `Sim.step` (a removal outside it compacts at once: `dead` is never true between ticks). */
  private stepping = false;
  /** The entities stepping in the current phase (reused). */
  private readonly due: Entity[] = [];

  constructor(private readonly host: WorldHost) {
    this.rebuild();
  }

  /** Every entity, in id order (the removed ones of this phase included: check `dead`). */
  get entities(): readonly Entity[] {
    return this.host.state.entities;
  }

  /**
   * Put a new entity of `kind` into the world: the next id, the header's
   * fields and the kind's own, in the order the caller wrote them (one
   * factory per kind keeps the record's shape fixed). Emits `entity`.
   */
  spawn<E extends Entity>(kind: EntityKindDef<E>, fields: EntityFields<E>): E {
    const st = this.host.state;
    const { x, y, z, vx, vy, vz, angle, owner, team, ...own } = fields as EntityFields<Entity> & Record<string, unknown>;
    const e = { id: st.nextId++, kind: kind.id, x, y, z, vx, vy, vz, angle, owner, team, dead: false, ...own } as unknown as E;
    st.entities.push(e);
    this.byId.set(e.id, e);
    this.version++;
    this.host.emit("entity", { entityId: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, owner: e.owner });
    return e;
  }

  /** Take an entity out of the world (`reason`: "went-off", "picked-up", "expired" …). Emits `entityEnd`. */
  remove(e: Entity, reason: string): void {
    if (e.dead) return;
    e.dead = true;
    this.pending = true;
    this.version++;
    this.host.emit("entityEnd", { entityId: e.id, kind: e.kind, reason });
    if (!this.stepping) this.compact();
  }

  /** A live entity by id. */
  get(id: number): Entity | undefined {
    const e = this.byId.get(id);
    return e && !e.dead ? e : undefined;
  }

  /** Every live entity of a kind, in id order. Do not keep it: a spawn or a removal makes a new list. */
  all<E extends Entity>(kind: EntityKindDef<E>): readonly E[] {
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

  /** Forget everything derived and index `state.entities` afresh (construction, reset, a snapshot load). */
  rebuild(): void {
    this.byId.clear();
    for (const e of this.host.state.entities) this.byId.set(e.id, e);
    this.pending = this.host.state.entities.some((e) => e.dead);
    this.version++;
    if (!this.stepping) this.compact();
  }

  /** `Sim.step` begins (removals wait for the phase's end) or ends. */
  beginStep(): void {
    this.stepping = true;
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
    before?.(ctx);
    const due = this.due;
    due.length = 0;
    for (const e of this.host.state.entities) if (!e.dead && kindOf(e).phase === phase) due.push(e);
    for (const id in ENTITY_KINDS) {
      const kind = ENTITY_KINDS[id]!;
      if (kind.phase === phase) kind.begin?.(ctx);
    }
    for (const e of due) if (!e.dead) kindOf(e).step?.(ctx, e);
    due.length = 0;
    this.compact();
  }

  /** Drop the removed entities from `state.entities` (stable: the rest keep their order). */
  compact(): void {
    if (!this.pending) return;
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
