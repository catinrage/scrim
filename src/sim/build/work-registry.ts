/**
 * Pure leaf registry for building work behaviours (`sim/build/works.ts` registers all built-in works here).
 * Kept dependency-free of any concrete `work-*.ts` module to prevent runtime import cycles (M4.1/M4.5).
 */
import type { SimContext, SimRead } from "../context";
import type { DamageInfo } from "../damage/types";
import type { Known, KnownSoldier } from "../known";
import type { MountDef } from "../seats/types";
import type { Soldier } from "../state";
import type { BuildingDef, BuildingEntity, WorkDef, WorkKind, WorkState } from "./types";
import type { BuiltLamp } from "./work-light";

/** What a wrench would fit to a work next: what the HUD calls it, and how long the work takes (s). */
export interface Fitting {
  readonly name: string;
  readonly time: number;
}

export interface WorkBehaviour<W extends WorkDef = WorkDef, S extends WorkState = WorkState> {
  readonly kind: W["kind"];
  init?(work: W, def: BuildingDef): S;
  step?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S, powered: boolean): void;
  usable?(ctx: SimRead, s: Readonly<KnownSoldier>, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: W, state: Readonly<S>): string | null;
  use?(ctx: SimContext, s: Soldier, e: BuildingEntity, def: BuildingDef, work: W, state: S): void;
  struck?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S, info: DamageInfo): boolean;
  worn?(work: W, state: Readonly<S>): number;
  mend?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S, points: number): number;
  built?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S): void;
  ended?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S): void;
  mount?(work: W): MountDef | null;
  lamp?(e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: W, state: Readonly<S>): BuiltLamp | null;
  fits?(work: W, state: Readonly<S>): Fitting | null;
  fit?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S, by: number): void;
  lowered?(work: W, state: Readonly<S>): boolean;
  bars?(ctx: SimRead, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: W, state: Readonly<S>, s: Readonly<KnownSoldier>): boolean;
  passes?(ctx: SimRead, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: W, state: Readonly<S>, s: Readonly<KnownSoldier>): boolean;
  hazard?(work: W): number;
  readonly anyone?: boolean;
  readonly first?: boolean;
  hold?(ctx: SimRead, s: Readonly<KnownSoldier>, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: W, state: Readonly<S>): { readonly what: string; readonly time: number } | null;
  held?(ctx: SimContext, s: Soldier, e: BuildingEntity, def: BuildingDef, work: W, state: S, what: string): void;
}

const REGISTRY: Record<string, WorkBehaviour> = Object.create(null) as Record<string, WorkBehaviour>;
let loader: (() => void) | null = null;
let loaded = false;

/** Register a building work behaviour by kind. */
export function registerWork<W extends WorkDef, S extends WorkState>(kind: W["kind"], behaviour: WorkBehaviour<W, S>): void {
  REGISTRY[kind] = behaviour as unknown as WorkBehaviour;
}

/** Register the lazy built-in building works loader (called by `sim/build/works.ts`). */
export function setWorksLoader(fn: () => void): void {
  loader = fn;
  loaded = false;
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  loader?.();
}

/** The mechanic that runs `work`. */
export function workOf(work: WorkDef): WorkBehaviour {
  ensureLoaded();
  const b = REGISTRY[work.kind];
  if (!b) throw new Error(`No mechanic runs a "${work.kind}" work (known: ${Object.keys(REGISTRY).join(", ")})`);
  return b;
}

/** Whether a kind of work has its mechanic (the content tests check every building's). */
export function hasWork(kind: string): boolean {
  ensureLoaded();
  return Object.hasOwn(REGISTRY, kind);
}

/** The works' states of a fresh site of `def`, in their order. */
export function initWorks(def: BuildingDef): WorkState[] {
  return def.works.map((w) => workOf(w).init?.(w, def) ?? {});
}

/** Call `fn` for each work of building `e` with its mechanic and its state, in order. */
export function eachWork(e: BuildingEntity, def: BuildingDef, fn: (b: WorkBehaviour, work: WorkDef, state: WorkState) => void): void {
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    fn(workOf(work), work, e.work[i] ?? (e.work[i] = {}));
  }
}

/** The state of the first work of `kind` building `e` has, or null: it has none. */
export function stateOf<S extends WorkState>(e: Readonly<Known<BuildingEntity>>, def: BuildingDef, kind: WorkKind): S | null {
  const i = def.works.findIndex((w) => w.kind === kind);
  return i < 0 ? null : ((e.work[i] as S | undefined) ?? null);
}

const mounts = new WeakMap<BuildingDef, { readonly defs: readonly MountDef[]; readonly index: readonly number[] }>();

function mountsFor(def: BuildingDef): { readonly defs: readonly MountDef[]; readonly index: readonly number[] } {
  let made = mounts.get(def);
  if (!made) {
    const defs: MountDef[] = [];
    const index = def.works.map((w) => {
      const m = workOf(w).mount?.(w) ?? null;
      return m ? defs.push(m) - 1 : -1;
    });
    mounts.set(def, (made = { defs, index }));
  }
  return made;
}

/** The mounts a building of `def` carries: the guns of its works that have one, in the works' order. */
export const mountsOf = (def: BuildingDef): readonly MountDef[] => mountsFor(def).defs;

/** Which of a building's mounts work `i` of `def` fires (-1: that work has no gun). */
export const mountIndexOf = (def: BuildingDef, i: number): number => mountsFor(def).index[i] ?? -1;
