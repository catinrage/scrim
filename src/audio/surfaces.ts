/**
 * What a surface sounds like. The sim reports a `Surface` for every step,
 * impact and bounce; these map it to the few acoustic families the recipes
 * synthesize. Pure, tested in tests/audio-surfaces.test.ts.
 */
import type { Surface } from "../sim/map-types";

/** Footsteps: soft grit, firm earth, hard stone, hollow boards, ringing metal, wading splash. */
export type StepSound = "sand" | "earth" | "stone" | "wood" | "metal" | "water";

export function stepSound(surface: Surface): StepSound {
  switch (surface) {
    case "sand":
    case "cloth":
    case "flesh":
      return "sand";
    case "earth":
      return "earth";
    case "wood":
      return "wood";
    case "metal":
      return "metal";
    case "stone":
      return "stone";
    case "water":
      return "water";
  }
}

/** Soft ground swallows a falling casing (a thud); hard ground makes it tinkle. */
export const isHard = (surface: Surface): boolean => surface === "stone" || surface === "metal" || surface === "wood";

/** A brass casing landing: a bright tinkle, a woody tick, or a dull thud in sand. */
export type CasingSound = "tinkle" | "tick" | "thud";

export function casingSound(surface: Surface): CasingSound {
  if (surface === "wood") return "tick";
  return isHard(surface) ? "tinkle" : "thud";
}

/** A grenade striking something: a clack on stone, a knock on wood, a clang on metal, a thud on soft ground. */
export type BounceSound = "clack" | "knock" | "clang" | "thud";

export function bounceSound(surface: Surface): BounceSound {
  switch (surface) {
    case "stone":
      return "clack";
    case "wood":
      return "knock";
    case "metal":
      return "clang";
    default:
      return "thud";
  }
}

/** A bullet striking: a stone crack, a wood thock, a metal ping, a soft puff (sand, earth, sandbags). */
export type ImpactSound = "crack" | "thock" | "ping" | "puff";

export function impactSound(surface: Surface): ImpactSound {
  switch (surface) {
    case "stone":
      return "crack";
    case "wood":
      return "thock";
    case "metal":
      return "ping";
    default:
      return "puff";
  }
}

/** Loudness of a grenade bounce from the impact speed (m/s): the sim reports contacts from 0.4 m/s. */
export const bounceGain = (speed: number): number => Math.min(1, Math.max(0.08, speed / 9));
