/** Per-body presentation state. A fallen body keeps its own rig, material, equipment and cosmetic motion. */
import type { ItemId } from "../../sim/items/types";
import type { ArmourWear } from "../armour-wear";
import type { LivePose, RigPose } from "../rig/body";
import type { CorpseMotion } from "../rig/corpse-push";
import type { BodyBuffers } from "../rig/draw";
import type { SoldierRig } from "../rig/rig";
import type { BodyState } from "./body-state";
import type { MeleeRig } from "./melee-rig";

export interface Body {
  rig: SoldierRig;
  buf: BodyBuffers;
  /** How much of it shows through the fog of war (0 hidden .. 1 seen), eased. */
  seen: number;
  /** Judged for the fog of war since it was made or last respawned: until then `seen` is taken at once, with no fade. */
  judged: boolean;
  /** A fallen body's shove by blasts, and the pose drawn (the rig's, moved by it). */
  motion: CorpseMotion;
  shown: RigPose;
  /** What it held last while alive, and in which mode: still in hand until its fall shows. */
  hand: ItemId | null;
  mode: number;
  /** Fallen: where it lies as the fog of war judges it (world, rig/fallen.ts lyingPoint). */
  lie: { x: number; y: number };
  /** Its riot shield, its chainsaw's shake and chain. */
  melee: MeleeRig;
  /** Standing up in a hull's ring (a gunner's `lift`): its pose raised, kept. */
  lifted: LivePose | null;
  /** Killed by a blast this frame: where it stood and the way the blow went, flung after that frame's blasts. */
  blown: { x: number; y: number; angle: number } | null;
  /** Frozen solid: the frame time its rig's clock stopped at (null: running). */
  stillAt: number | null;
  /** The armour it wears, as shown: a fallen body keeps what it wore. */
  armour: ArmourWear;
  /** Its bearing, the work its hands are at, its load and its bonds. */
  state: BodyState;
}
