/**
 * Battle Royale mode types & constants (M17, D29).
 * Plain JSON state (`BrState extends ModeState`) so snapshots, hashing, networking and replays work natively.
 */
import type { ModeState } from "../teams/mode-registry";
import type { SimState } from "../state";

export const BR_MODE = "battle-royale";
export const BR_BRAIN_ID = "br";

/** Lift threshold (m) distinguishing airborne plane/glide soldiers from ground/vehicle/deck heights (< 3 m). */
export const AIRBORNE_LIFT = 5;
export const PLANE_ALTITUDE = 42;
export const GLIDE_ALTITUDE = 28;
export const GLIDE_DESCENT = 5.6; // ~5 s descent from 28 m
export const GLIDE_SPEED = 18; // m/s steerable horizontal glide (~90 m horizontal reach)
export const PLANE_SPEED = 36; // m/s across 768 m (~21 s total flight)

export type BrPhase = "drop" | "play" | "over";

export interface BrPlaneState {
  [key: string]: number | boolean;
  active: boolean;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  x: number;
  y: number;
  angle: number;
  speed: number;
  progress: number;
  altitude: number;
}

export interface BrZoneState {
  [key: string]: number | string;
  phase: number;
  stage: "wait" | "shrink" | "closed";
  timer: number;
  duration: number;
  x: number;
  y: number;
  radius: number;
  startX: number;
  startY: number;
  startRadius: number;
  nextX: number;
  nextY: number;
  nextRadius: number;
  dps: number;
  /** Accumulator for 0.5 s zone damage pulses (seconds). */
  tickAccum: number;
}

export interface BrDropState {
  [key: string]: number | string;
  phase: "plane" | "glide" | "landed";
  altitude: number;
  targetX: number;
  targetY: number;
  /** Plane progress [0..1] at which a bot jumps (ignored for humans). */
  jumpAt: number;
}

export interface BrAirdropState {
  [key: string]: number | boolean;
  id: number;
  x: number;
  y: number;
  altitude: number;
  landed: boolean;
}

export interface BrState extends ModeState {
  phase: BrPhase;
  alive: number;
  total: number;
  winner: number;
  reason: string;
  overTimer: number;
  intermission: number;
  pace: number;
  match: number;
  lootSpawned: boolean;
  plane: BrPlaneState;
  zone: BrZoneState;
  /** Per soldier id (string key for JSON): plane/glide/landed drop state. */
  drops: Record<string, BrDropState>;
  /** Per soldier id (string key for JSON): final placement (#1 .. #N). */
  placements: Record<string, number>;
  airdrops: BrAirdropState[];
  nextAirdropAt: number;
  nextAirdropId: number;
}

/** Read `BrState` when Battle Royale is the mode in play, else null. */
export function brStateOf(state: Readonly<Pick<SimState, "mode">>): BrState | null {
  if (state.mode.id !== BR_MODE) return null;
  const st = state.mode.state as Partial<BrState>;
  return st && typeof st.phase === "string" && st.zone && st.plane ? (st as BrState) : null;
}

/** True when soldier `s` is currently airborne (aboard the plane or gliding under canopy). */
export const isAirborne = (s: { readonly lift?: number }): boolean => (s.lift ?? 0) >= AIRBORNE_LIFT;
