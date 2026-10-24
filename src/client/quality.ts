/**
 * Graphics quality (M6 performance pass; the settings page's Video tab):
 * what costs GPU time, measured on the perf scenario (1080p, 16 shadowed
 * lights, ~3,000 particles) — the internal resolution first (every pass
 * scales with the pixel count), then the shadowed point lights (a quarter of
 * the scene pass with 16), the particle pools (the lit particles' pass), the
 * bloom chain and the precipitation.
 *
 * Each is a setting of its own (`QualityParts`: the settings' fields), and
 * the **presets** set them together: high is the game as designed, and each
 * step down costs less on every budget. A player who changes one part has a
 * custom quality (`presetOf`). The adaptive resolution still lowers the scale
 * below the ceiling when frames run long, unless it is switched off.
 */
import { PLAY_LIGHTS } from "../render/frame-uniforms";
import type { Detail, SandboxSettings } from "./settings";

/** A preset, or parts that match none. */
export type GraphicsQuality = Detail | "custom";

export interface QualityPreset {
  /** Highest render scale the adaptive resolution may use. */
  maxScale: number;
  /** Lights drawn at most (the most important first; ≤ PLAY_LIGHTS). */
  lights: number;
  /** Particles alive at most in the glow and lit pools. */
  glowParticles: number;
  litParticles: number;
  /** Bloom levels (of the renderer's six): fewer, a tighter glow. */
  bloomLevels: number;
}

export const QUALITY: Readonly<Record<Detail, QualityPreset>> = {
  low: { maxScale: 0.7, lights: 8, glowParticles: 2500, litParticles: 1200, bloomLevels: 4 },
  medium: { maxScale: 0.85, lights: 12, glowParticles: 4000, litParticles: 2000, bloomLevels: 5 },
  high: { maxScale: 1, lights: PLAY_LIGHTS, glowParticles: 6000, litParticles: 3000, bloomLevels: 6 },
};

/** The presets a player picks among. */
export const GRAPHICS_QUALITIES: readonly Detail[] = ["low", "medium", "high"];

/** The film grain's amount in the post chain (client/post.ts: the base look's). */
export const FILM_GRAIN = 0.012;

/** The settings a preset sets: each a field of the world's settings, each a setting of its own. */
export type QualityParts = Pick<SandboxSettings, "renderScale" | "adaptiveResolution" | "bloomQuality" | "filmGrain" | "lightQuality" | "particleQuality" | "weatherDetail">;

/** What each preset sets them to. */
export const QUALITY_PARTS: Readonly<Record<Detail, QualityParts>> = {
  low: { renderScale: QUALITY.low.maxScale, adaptiveResolution: true, bloomQuality: "low", filmGrain: true, lightQuality: "low", particleQuality: "low", weatherDetail: "low" },
  medium: { renderScale: QUALITY.medium.maxScale, adaptiveResolution: true, bloomQuality: "medium", filmGrain: true, lightQuality: "medium", particleQuality: "medium", weatherDetail: "medium" },
  high: { renderScale: QUALITY.high.maxScale, adaptiveResolution: true, bloomQuality: "high", filmGrain: true, lightQuality: "high", particleQuality: "high", weatherDetail: "high" },
};

const PART_KEYS = Object.keys(QUALITY_PARTS.high) as (keyof QualityParts)[];

/** The preset `parts` are, or `custom`. */
export function presetOf(parts: QualityParts): GraphicsQuality {
  return GRAPHICS_QUALITIES.find((q) => PART_KEYS.every((k) => QUALITY_PARTS[q][k] === parts[k])) ?? "custom";
}

/** What a preset sets (the Game's parts, as plain fields). */
export interface QualityTargets {
  resolution: { maxScale: number; adaptive?: boolean };
  frame: { lightBudget: number };
  glow: { budget: number };
  lit: { budget: number };
  renderer: { bloomLevels: number };
  /** The post chain's base look (its grain). */
  post?: { grain: number };
}

/** Apply the preset for `quality` (unknown values count as high). */
export function applyQuality(quality: GraphicsQuality, t: QualityTargets): QualityPreset {
  const p = (quality !== "custom" ? QUALITY[quality] : undefined) ?? QUALITY.high;
  t.resolution.maxScale = p.maxScale;
  t.frame.lightBudget = p.lights;
  t.glow.budget = p.glowParticles;
  t.lit.budget = p.litParticles;
  t.renderer.bloomLevels = p.bloomLevels;
  return p;
}

const level = (d: string): QualityPreset => QUALITY[d as Detail] ?? QUALITY.high;

/** Apply the quality's parts as the settings hold them, each from its own setting. */
export function applyQualityParts(s: QualityParts, t: QualityTargets): void {
  t.resolution.adaptive = s.adaptiveResolution;
  t.resolution.maxScale = s.renderScale;
  t.frame.lightBudget = level(s.lightQuality).lights;
  t.glow.budget = level(s.particleQuality).glowParticles;
  t.lit.budget = level(s.particleQuality).litParticles;
  // (No bloom: no level is drawn, and the composite adds nothing — render/bloom.ts.)
  t.renderer.bloomLevels = s.bloomQuality === "off" ? 0 : level(s.bloomQuality).bloomLevels;
  if (t.post) t.post.grain = s.filmGrain ? FILM_GRAIN : 0;
}

/** The preset the game is made as: its parts are the settings' defaults. */
const DESIGNED: Detail = "high";

/**
 * The settings' quality brought in line, before it is applied: a preset newly named (`was`: the one last applied;
 * null: none yet) sets its parts — so whoever writes `graphicsQuality` alone (a scenario, the console, an old saved
 * preference) gets the whole preset —, and parts that no longer match the preset named make it `custom`. At the
 * start, parts that were given (they are not the defaults') speak for themselves.
 */
export function settleQuality(s: Pick<SandboxSettings, "graphicsQuality"> & QualityParts, was: GraphicsQuality | null): void {
  const q = s.graphicsQuality;
  const named = q !== was && q !== "custom" && QUALITY_PARTS[q] !== undefined;
  if (named && (was !== null || presetOf(s) === DESIGNED)) Object.assign(s, QUALITY_PARTS[q]);
  else s.graphicsQuality = presetOf(s);
}
