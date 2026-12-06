/**
 * Registries (docs/design/foundation.md §3.2): ordered, append-only sets of
 * definitions by id.
 *
 * Content registries — items, ammo, projectiles, areas, statuses, damage
 * types, vehicles, teams, actors … — are module singletons of `Registry`,
 * filled by src/sim/content/index.ts in one fixed order whatever imports it
 * first. A definition is plain JSON-shaped data (finite numbers, strings,
 * booleans, null, arrays and plain objects: no functions, classes, Maps or
 * undefined), so a content pack could be JSON: `add` checks that, deep-freezes
 * it and refuses a duplicate id. Content is never removed; a test takes its
 * own definitions (TEST_PREFIX) out again when it is done (`remove`, through
 * tests/test-defs.ts), so they never reach another test file. Behaviour lives
 * in code registries (behaviours, entity kinds, motions …), plain Records
 * keyed by the `kind` string a definition names — not these.
 *
 * `contentHash` hashes every definition of the registries it is given, in
 * their order: what a server and a client compare before they play (content
 * /index.ts passes its ordered list). Keys are hashed sorted, so the order a
 * definition's fields were written in does not matter; test-only definitions
 * (ids starting with TEST_PREFIX) are left out, so a test adding one never
 * changes it.
 */
import { Hasher } from "./hash";

/** Anything a registry holds: plain data with a stable id (in saves and on the wire). */
export interface Def {
  readonly id: string;
}

/** Ids of definitions only tests add (never in a content pack; outside the content hash). */
export const TEST_PREFIX = "test-";

/**
 * Where `v` is not plain JSON-shaped data — "fire.recoil[3] is NaN" — or null
 * when it is. Finite numbers, strings, booleans, null, arrays without holes
 * and objects whose prototype is Object's (or null); nothing undefined, no
 * cycles.
 */
export function notPlainData(v: unknown, path = "", parents: object[] = []): string | null {
  const at = path === "" ? "the value" : path;
  if (v === null || typeof v === "string" || typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) ? null : `${at} is ${v}`;
  if (typeof v !== "object") return `${at} is ${v === undefined ? "undefined" : `a ${typeof v}`}`;
  if (parents.includes(v)) return `${at} refers back to itself`;
  parents.push(v);
  try {
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        const bad = notPlainData(v[i], `${path}[${i}]`, parents);
        if (bad) return bad;
      }
      return null;
    }
    const proto: unknown = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return `${at} is a ${(v as { constructor?: { name?: string } }).constructor?.name ?? "class instance"}`;
    for (const [k, x] of Object.entries(v)) {
      const bad = notPlainData(x, path === "" ? k : `${path}.${k}`, parents);
      if (bad) return bad;
    }
    return null;
  } finally {
    parents.pop();
  }
}

/** Freeze an object and everything it holds, all the way down (shared parts once). Returns the same value. */
export function deepFreeze<T>(value: T, seen: Set<object> = new Set()): T {
  if (value === null || typeof value !== "object" || seen.has(value)) return value;
  seen.add(value);
  for (const v of Object.values(value)) deepFreeze(v, seen);
  return Object.freeze(value);
}

/** Maximum derived script definitions cached per registry before unpinned entries must be evicted. */
export const DERIVED_CAP = 4096;

/** An ordered, append-only set of definitions by id (a test's own aside: `remove`). Order = registration order (content/index.ts fixes it). */
export class Registry<T extends Def> {
  /** Content-addressed script variants. They never change base enumeration, indices, or the built-in content hash. */
  private readonly derived = new Map<string, T>();
  /** Match-scoped package definitions (`data/items.json`). Stacked per id so cleanup always restores prior state; never affects `all` or `contentHash`. */
  private readonly packageDefs = new Map<string, T[]>();
  private readonly byId = new Map<string, T>();
  private readonly order = new Map<string, number>();
  private readonly list: T[] = [];

  /** What it holds, singular ("item", "damage type"): its errors and the content hash name it. */
  constructor(readonly what: string) {}

  /**
   * Register definitions, in order. The whole batch is checked first — an id
   * (a non-empty string) not taken yet, plain data — and a batch with a bad
   * one adds nothing. Each is deep-frozen.
   */
  add(...defs: readonly T[]): this {
    const ids = new Set<string>();
    for (const d of defs) {
      if (typeof d?.id !== "string" || d.id === "") throw new Error(`A ${this.what} needs an id (a non-empty string)`);
      if (this.byId.has(d.id) || ids.has(d.id)) throw new Error(`Duplicate ${this.what} "${d.id}"`);
      const bad = notPlainData(d);
      if (bad) throw new Error(`${this.what} "${d.id}": ${bad} (definitions are plain data)`);
      ids.add(d.id);
    }
    for (const d of defs) {
      const frozen = deepFreeze(d);
      this.order.set(d.id, this.list.length);
      this.byId.set(d.id, frozen);
      this.list.push(frozen);
    }
    return this;
  }

  /**
   * Take a test's own definition out again (tests/test-defs.ts, when the test
   * file that added it is done): as if it was never added. For tests only —
   * an id that does not start with TEST_PREFIX throws, so content stays
   * append-only and its indices never move.
   */
  remove(id: string): void {
    if (!id.startsWith(TEST_PREFIX)) throw new Error(`Only test definitions (ids starting with "${TEST_PREFIX}") are removed, not ${this.what} "${id}"`);
    const at = this.index(id);
    this.byId.delete(id);
    this.order.delete(id);
    this.list.splice(at, 1);
    for (let i = at; i < this.list.length; i++) this.order.set(this.list[i]!.id, i);
  }

  /** The definition of `id`; throws, listing what is known, when there is none. */
  get(id: string): T {
    const d = this.find(id);
    if (!d) throw new Error(`Unknown ${this.what} "${id}" (known: ${this.list.map((x) => x.id).join(", ") || "none"})`);
    return d;
  }

  find(id: string): T | undefined {
    const pkgStack = this.packageDefs.get(id);
    return this.byId.get(id) ?? this.derived.get(id) ?? (pkgStack && pkgStack.length > 0 ? pkgStack[pkgStack.length - 1] : undefined);
  }

  has(id: string): boolean {
    const pkgStack = this.packageDefs.get(id);
    return this.byId.has(id) || this.derived.has(id) || (pkgStack !== undefined && pkgStack.length > 0);
  }

  /**
   * Install a validated, match-scoped package definition (`data/items.json`).
   * Never replaces built-in definitions and never changes `all`, `size`, `index()`, or `contentHash()`.
   * Returns an idempotent cleanup function that removes this registration on match end.
   */
  installPackage(def: T): () => void {
    if (!/^[a-z][a-z0-9._-]{1,47}$/.test(def.id) || def.id.startsWith(TEST_PREFIX) || this.byId.has(def.id)) {
      throw new Error(`Invalid package ${this.what} id "${def.id}"`);
    }
    const bad = notPlainData(def);
    if (bad) throw new Error(`${this.what} "${def.id}": ${bad} (definitions are plain data)`);
    const frozen = deepFreeze(def);
    let stack = this.packageDefs.get(def.id);
    if (!stack) {
      stack = [];
      this.packageDefs.set(def.id, stack);
    }
    stack.push(frozen);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const cur = this.packageDefs.get(def.id);
      if (!cur) return;
      const idx = cur.lastIndexOf(frozen);
      if (idx >= 0) cur.splice(idx, 1);
      if (cur.length === 0) this.packageDefs.delete(def.id);
    };
  }

  /** Number of unique package-scoped definition ids currently active in this registry. */
  get packageCount(): number {
    return this.packageDefs.size;
  }

  /** Install immutable, validated script data under a content-derived id. Base definitions cannot be replaced. */
  installDerived(def: T): void {
    if (!/^mod-[a-z0-9._-]+-[0-9a-f]{8}$/.test(def.id) || this.byId.has(def.id)) throw new Error("Invalid derived definition id");
    const bad = notPlainData(def); if (bad) throw new Error(bad);
    const old = this.derived.get(def.id);
    if (old) {
      if (JSON.stringify(old) !== JSON.stringify(def)) throw new Error("Derived definition hash collision");
      // Refresh LRU order on reuse.
      this.derived.delete(def.id);
      this.derived.set(def.id, old);
      return;
    }
    if (this.derived.size >= DERIVED_CAP) throw new Error(`Script definition cache is full (${DERIVED_CAP} per registry)`);
    this.derived.set(def.id, deepFreeze(def));
  }

  /** Number of script-derived definitions currently cached in this registry. */
  get derivedCount(): number {
    return this.derived.size;
  }

  /** Remove one derived definition by id (base definitions are never touched). */
  removeDerived(id: string): boolean {
    return this.derived.delete(id);
  }

  /** Evict oldest derived definitions not in `keep` until `derived.size <= limit`. */
  evictDerived(keep: ReadonlySet<string>, limit = 0): number {
    let removed = 0;
    for (const id of [...this.derived.keys()]) {
      if (this.derived.size <= limit) break;
      if (keep.has(id)) continue;
      this.derived.delete(id);
      removed++;
    }
    return removed;
  }

  /** Every definition, in registration order. */
  get all(): readonly T[] {
    return this.list;
  }

  get size(): number {
    return this.list.length;
  }

  /** Index in registration order: what a shader or a network packet may carry instead of the string. */
  index(id: string): number {
    this.get(id);
    const index = this.order.get(id);
    if (index === undefined) throw new Error(`Script ${this.what} "${id}" has no built-in index`);
    return index;
  }
}

/** What the content hash reads of a registry. */
export interface RegistryView {
  readonly what: string;
  readonly all: readonly Def[];
}

/** Hash a plain value with its objects' keys sorted, so the order fields were written in does not matter. */
function hashCanonical(h: Hasher, v: unknown): void {
  if (Array.isArray(v)) {
    h.u32(7).u32(v.length);
    for (const x of v) hashCanonical(h, x);
    return;
  }
  if (v !== null && typeof v === "object") {
    const keys = Object.keys(v).sort();
    h.u32(8).u32(keys.length);
    for (const k of keys) {
      h.str(k);
      hashCanonical(h, (v as Record<string, unknown>)[k]);
    }
    return;
  }
  h.value(v);
}

/**
 * Every definition of `registries`, in their order, hashed (FNV-1a over exact
 * float bits; keys sorted; ids starting with TEST_PREFIX left out): equal on a
 * server and a client, or they refuse to play.
 */
export function contentHash(registries: readonly RegistryView[]): number {
  const h = new Hasher();
  h.u32(registries.length);
  for (const r of registries) {
    const defs = r.all.filter((d) => !d.id.startsWith(TEST_PREFIX));
    h.str(r.what).u32(defs.length);
    for (const d of defs) hashCanonical(h, d);
  }
  return h.digest();
}
