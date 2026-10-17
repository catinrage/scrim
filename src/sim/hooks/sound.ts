/**
 * What is heard (M10 SC2).
 *
 * - **footstep** — a soldier's foot coming down (sim/soldier-step.ts): change whether it is `loud` (heard by bots
 *   and players as a running step) and how far it carries (`far`, × its usual reach); cancel and it is silent — no
 *   step at all (no event, no bot hears it).
 * - **noise** — a noise about to be made (sim/noise.ts `makeNoise`: a door, a switch, a thrown decoy's rattle, a
 *   bomb's beep …): change its `reach` (m: how far bots hear it; 0 silences it) and how much of the walls it defies
 *   (`loud`, 0..1); cancel and it is not made.
 */
import type { SimContext } from "../context";
import { propose, type Changes, type HookList, type Intervene } from "./list";

/** A foot coming down. */
export interface FootstepProposal {
  readonly soldierId: number;
  readonly x: number;
  readonly y: number;
  readonly loud: boolean;
  /** × the step's usual reach (1: as it is). */
  readonly far: number;
}
export type FootstepHook = Intervene<FootstepProposal>;
const FOOTSTEP_CHANGES: Changes<FootstepProposal> = { loud: "boolean", far: "scale" };

/** A noise about to be made. */
export interface NoiseProposal {
  readonly x: number;
  readonly y: number;
  /** m bots hear it at. */
  readonly reach: number;
  /** The soldier it is put down to (-1: nobody). */
  readonly by: number;
  readonly source: string;
  /** 0..1 of the walls between it defies. */
  readonly loud: number;
}
export type NoiseHook = Intervene<NoiseProposal>;
const NOISE_CHANGES: Changes<NoiseProposal> = { reach: "scale", loud: "scale" };

/** A foot coming down, as the hooks leave it, or null: silent. */
export function askFootstep(ctx: SimContext, list: HookList<FootstepHook>, soldierId: number, x: number, y: number, loud: boolean, far: number): Readonly<FootstepProposal> | null {
  const p: FootstepProposal = { soldierId, x, y, loud, far };
  return list.size === 0 ? p : propose(ctx, list, p, FOOTSTEP_CHANGES);
}

/** A noise about to be made, as the hooks leave it (its `loud` held to 0..1), or null: not made. */
export function askNoise(ctx: SimContext, list: HookList<NoiseHook>, p: NoiseProposal): Readonly<NoiseProposal> | null {
  const out = propose(ctx, list, p, NOISE_CHANGES);
  return out && out.loud > 1 ? { ...out, loud: 1 } : out;
}
