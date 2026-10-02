/**
 * Every shader the renderer hands a GPU on either kind of backend (not a test file itself): FXC's program set — the
 * scene in parts, the bodies in passes — and every other backend's, whole programs (render/backend.ts). A test of what
 * a build does to the shaders (tests/glsl-strip.test.ts) bundles this file as the production build would and compares
 * what it answers there with what it answers here.
 */
import { D3D11_RENDERER, rendererPrograms } from "./null-renderer";

/** ANGLE on Vulkan, the desktop app's backend: the GPU driver compiles, so each program is built whole. */
export const VULKAN_RENDERER = "ANGLE (NVIDIA, Vulkan 1.4.325 (NVIDIA NVIDIA GeForce RTX 3070 Laptop GPU (0x000024DD)), NVIDIA)";

export interface ShaderSource {
  /** The program's label on its backend ("fxc" or "whole") and the stage: `fxc scene-works fs`. */
  readonly name: string;
  readonly source: string;
}

/** Both stages of every program of both backends' sets, in a fixed order. */
export function shaderSources(): ShaderSource[] {
  const out: ShaderSource[] = [];
  for (const [backend, renderer] of [["fxc", D3D11_RENDERER], ["whole", VULKAN_RENDERER]] as const) {
    for (const { label, vs, fs } of rendererPrograms(renderer)) out.push({ name: `${backend} ${label} vs`, source: vs }, { name: `${backend} ${label} fs`, source: fs });
  }
  return out;
}
