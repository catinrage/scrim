/**
 * WORKS (sim/build/types.ts `WorkDef`): the code registry of what a building does once it stands, by the `kind` each
 * of its definition's works names — as an item's actions have their behaviours (sim/items/behaviours.ts). Content
 * says what a building is; this says how each mechanic runs, for any building that names it. A new mechanic is a
 * `WorkDef` member, a module beside this one and one line in WORKS; a new building that uses an old one is data.
 *
 * A work keeps its own state in the building's record (`BuildingEntity.work[i]`, plain numbers and switches), made
 * as the site is laid (`init`). The building's kind (sim/build/building.ts) calls the rest:
 *
 * - `step` every tick once it stands whole (not while it is a site), told whether it has the power it needs;
 * - `use` when a friend presses E at it, and `usable` for what E would do (the HUD's hint);
 * - `struck` for a blow that landed on it (after its armour): a work with a weak spot of its own takes it there
 *   (a lamp's glass) and the structure is spared; `worn` and `mend` let a wrench put that right;
 * - `built` and `ended` as it comes to stand whole and as it goes (wrecked or taken down).
 *
 * appended (batch 2: guns that think for themselves) — what a work may bring besides:
 *
 * - `mount`: its gun on a pivot. The building's record carries a mount for each (`BuildingEntity.mounts`, in the
 *   works' order: `mountsOf`, `mountIndexOf`), made as the site is laid;
 * - `lamp`: a lamp of its own for the dark rule (sim/dark-sight.ts reads `builtLamps`, sim/build/work-light.ts);
 * - `fits` and `fit`: what a wrench's Fire would fit to it next, and fitting it (sim/build/labour.ts "fit").
 */
import type { SimContext, SimRead } from "../context";
import type { DamageInfo } from "../damage/types";
import type { MountDef } from "../seats/types";
import type { Soldier } from "../state";
import type { BuildingDef, BuildingEntity, WorkDef, WorkKind, WorkState } from "./types";
import { GATE } from "./work-gate";
import { LIGHT, type BuiltLamp } from "./work-light";
import { PAD } from "./work-pad";
import { PLATFORM } from "./work-platform";
import { SENTRY_WORK } from "./work-sentry";
import { SHELTER } from "./work-shelter";
import { SNARE } from "./work-snare";
import { STORE } from "./work-supply";
import { SPAWNER } from "./work-spawner";
import { SHIELD } from "./work-shield";
import { POWER } from "./work-power";
import { CAMERA } from "./work-camera";
import { LISTENER } from "./work-listener";
import { DECOY_WORK } from "./work-decoy";
import { SMOKESTACK } from "./work-smokestack";
import { RESPAWN_WORK } from "./work-respawn";
import { WARD } from "./work-ward";
import { MIRROR } from "./work-mirror";
import { OBELISK } from "./work-obelisk";
import type { Known, KnownSoldier } from "../known";

/** What a wrench would fit to a work next: what the HUD calls it, and how long the work takes (s). */
export interface Fitting {
  readonly name: string;
  readonly time: number;
}

export interface WorkBehaviour<W extends WorkDef = WorkDef, S extends WorkState = WorkState> {
  readonly kind: W["kind"];
  /** Its state as the first plank goes down (absent: none). */
  init?(work: W, def: BuildingDef): S;
  /** One tick of a building that stands whole; `powered`: it has the power it needs (sim/build/power.ts). */
  step?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S, powered: boolean): void;
  /** What E would do to it for `s`, a friend, now ("switch-off": the hint's word), or null: nothing. */
  usable?(ctx: SimRead, s: Readonly<KnownSoldier>, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: W, state: Readonly<S>): string | null;
  /** E pressed on it by `s`, a friend. */
  use?(ctx: SimContext, s: Soldier, e: BuildingEntity, def: BuildingDef, work: W, state: S): void;
  /** A blow landed on it (after its armour, a foe's): true when this work took it itself (its head) and the structure is spared. */
  struck?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S, info: DamageInfo): boolean;
  /** Hit points its own part is short of whole (a lamp's head): what a wrench mends first. */
  worn?(work: W, state: Readonly<S>): number;
  /** A wrench gives it `points`: what it took of them. */
  mend?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S, points: number): number;
  /** It stands whole from now on. */
  built?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S): void;
  /** It is going: wrecked, or taken down. */
  ended?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S): void;
  // appended (batch 2: guns that think for themselves)
  /** Its gun on a pivot (the building's frame), if it has one: the building's record carries a mount for it. */
  mount?(work: W): MountDef | null;
  /** The lamp it burns now for the dark rule (a spotlight along its gun), or null: none, or dark. */
  lamp?(e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: W, state: Readonly<S>): BuiltLamp | null;
  /** What a wrench's Fire would fit to it next, or null: nothing more. */
  fits?(work: W, state: Readonly<S>): Fitting | null;
  /** A wrench has fitted it (`by`: whose). */
  fit?(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: W, state: S, by: number): void;
  // appended (batch 3: walls and ground)
  /** It holds a tile building's tiles down now (a gate open: sim/build/tiles.ts): they stay its own, as the floor they were. */
  lowered?(work: W, state: Readonly<S>): boolean;
  /** Its box stops soldier `s` now though it stops no one else (an open gate's doorway, to those not of its side). */
  bars?(ctx: SimRead, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: W, state: Readonly<S>, s: Readonly<KnownSoldier>): boolean;
  /** Soldier `s` may count on walking through it though its tiles stand (a shut gate of its side: it opens for it) — a bot's path. */
  passes?(ctx: SimRead, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: W, state: Readonly<S>, s: Readonly<KnownSoldier>): boolean;
  /** What walking through it costs a bot's path, in tiles a tile of it (wire: it goes round where that is about as short). Absent: nothing. */
  hazard?(work: W): number;
  /** Anyone may work it with E, not its side alone (a ladder is a ladder). Absent: its side only. */
  readonly anyone?: boolean;
  /** What E does to it comes before what a wrench in hand would (a ladder: E at it climbs, kit in hand or not). */
  readonly first?: boolean;
  /** What `usable` names is a held E: for how long (s). Null, or absent: a press (`use`). */
  hold?(ctx: SimRead, s: Readonly<KnownSoldier>, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, work: W, state: Readonly<S>): { readonly what: string; readonly time: number } | null;
  /** A held E of its own (`what`: what its `hold` named) ran its time. */
  held?(ctx: SimContext, s: Soldier, e: BuildingEntity, def: BuildingDef, work: W, state: S, what: string): void;
}

type BehaviourFor<K extends WorkKind> = WorkBehaviour<Extract<WorkDef, { kind: K }>, never>;

/** Every mechanic, by the work kind it runs (filled on first use: the mechanics' modules lead back to the kind). */
let registry: { readonly [K in WorkKind]: BehaviourFor<K> } | null = null;

function works(): { readonly [K in WorkKind]: BehaviourFor<K> } {
  registry ??= {
    light: LIGHT as unknown as BehaviourFor<"light">,
    supply: STORE as unknown as BehaviourFor<"supply">,
    shelter: SHELTER as unknown as BehaviourFor<"shelter">,
    sentry: SENTRY_WORK as unknown as BehaviourFor<"sentry">,
    gate: GATE as unknown as BehaviourFor<"gate">,
    snare: SNARE as unknown as BehaviourFor<"snare">,
    platform: PLATFORM as unknown as BehaviourFor<"platform">,
    pad: PAD as unknown as BehaviourFor<"pad">,
    spawner: SPAWNER as unknown as BehaviourFor<"spawner">,
    shield: SHIELD as unknown as BehaviourFor<"shield">,
    power: POWER as unknown as BehaviourFor<"power">,
    camera: CAMERA as unknown as BehaviourFor<"camera">,
    listener: LISTENER as unknown as BehaviourFor<"listener">,
    decoy: DECOY_WORK as unknown as BehaviourFor<"decoy">,
    smokestack: SMOKESTACK as unknown as BehaviourFor<"smokestack">,
    respawn: RESPAWN_WORK as unknown as BehaviourFor<"respawn">,
    ward: WARD as unknown as BehaviourFor<"ward">,
    mirror: MIRROR as unknown as BehaviourFor<"mirror">,
    obelisk: OBELISK as unknown as BehaviourFor<"obelisk">,
  };
  return registry;
}

/** The mechanic that runs `work`. */
export function workOf(work: WorkDef): WorkBehaviour {
  const b = works()[work.kind];
  if (!b) throw new Error(`No mechanic runs a "${work.kind}" work (known: ${Object.keys(works()).join(", ")})`);
  return b as unknown as WorkBehaviour;
}

/** Whether a kind of work has its mechanic (the content tests check every building's). */
export const hasWork = (kind: string): boolean => Object.hasOwn(works(), kind);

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

// ------------------------------------------------------------------ mounts (appended, batch 2)

/** Each definition's mounts (its works' guns, in the works' order) and, per work, its mount's index (-1: it has none): made once. */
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

/** The mounts a building of `def` carries: the guns of its works that have one, in the works' order (none: an empty list). */
export const mountsOf = (def: BuildingDef): readonly MountDef[] => mountsFor(def).defs;

/** Which of a building's mounts work `i` of `def` fires (-1: that work has no gun). */
export const mountIndexOf = (def: BuildingDef, i: number): number => mountsFor(def).index[i] ?? -1;
