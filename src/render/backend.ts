/**
 * Which compiler builds the programs (load performance). On Windows, ANGLE's Direct3D 11 (or 9) backend translates
 * each GLSL program to HLSL and compiles it with FXC on the CPU, in a time that grows nearly with the square of the
 * program's size: there the renderer draws with programs split small (the scene in parts, the soldier and a model in
 * passes). Every other backend — ANGLE on Vulkan (the desktop app), OpenGL or Metal, Firefox's, Safari's, Mesa's —
 * hands a program to the GPU driver's own compiler, which takes a fraction of a second whatever its size: there the
 * renderer draws each with one program, at full GPU speed (render/renderer-programs.ts).
 */

/**
 * Does the renderer string (WEBGL_debug_renderer_info's unmasked one, or the context's RENDERER) name ANGLE's
 * Direct3D 11 or 9 backend — "... Direct3D11 vs_5_0 ps_5_0, D3D11)", "... Direct3D9Ex vs_3_0 ps_3_0 ..."? (Not
 * Mesa's D3D12 driver under OpenGL, "D3D12 (…), OpenGL 4.6": that one compiles with the GPU driver.)
 */
export function compilesWithFxc(renderer: string): boolean {
  return /Direct3D ?(9|11)|\bD3D ?(9|11)\b/i.test(renderer);
}
