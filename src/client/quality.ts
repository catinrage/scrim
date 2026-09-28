/**
 * Graphics quality (M6 performance pass; the settings menu's "Quality"):
 * presets for what costs GPU time, measured on the perf scenario (1080p,
 * 16 shadowed lights, ~3,000 particles): the internal resolution first (every
 * pass scales with the pixel count), then the shadowed point lights (a quarter
 * of the scene pass with 16), the particle pools (the lit particles' pass) and
 * the bloom chain. High is the game as designed; the adaptive resolution
 * still lowers the scale below the preset's ceiling when frames run long.
 */
import { MAX_LIGHTS } from "../render/frame-uniforms";

export type GraphicsQuality = "low" | "medium" | "high";

export interface QualityPreset {
  /** Highest render scale the adaptive resolution may use. */
  maxScale: number;
  /** Lights drawn at most (the most important first; ≤ MAX_LIGHTS). */
  lights: number;
  /** Particles alive at most in the glow and lit pools. */
  glowParticles: number;
  litParticles: number;
  /** Bloom levels (of the renderer's six): fewer, a tighter glow. */
  bloomLevels: number;
}

export const QUALITY: Readonly<Record<GraphicsQuality, QualityPreset>> = {
  low: { maxScale: 0.7, lights: 8, glowParticles: 2500, litParticles: 1200, bloomLevels: 4 },
  medium: { maxScale: 0.85, lights: 12, glowParticles: 4000, litParticles: 2000, bloomLevels: 5 },
  high: { maxScale: 1, lights: MAX_LIGHTS, glowParticles: 6000, litParticles: 3000, bloomLevels: 6 },
};

export const GRAPHICS_QUALITIES: readonly GraphicsQuality[] = ["low", "medium", "high"];

/** What a preset sets (the Game's parts, as plain fields). */
export interface QualityTargets {
  resolution: { maxScale: number };
  frame: { lightBudget: number };
  glow: { budget: number };
  lit: { budget: number };
  renderer: { bloomLevels: number };
}

/** Apply the preset for `quality` (unknown values count as high). */
export function applyQuality(quality: GraphicsQuality, t: QualityTargets): QualityPreset {
  const p = QUALITY[quality] ?? QUALITY.high;
  t.resolution.maxScale = p.maxScale;
  t.frame.lightBudget = p.lights;
  t.glow.budget = p.glowParticles;
  t.lit.budget = p.litParticles;
  t.renderer.bloomLevels = p.bloomLevels;
  return p;
}
