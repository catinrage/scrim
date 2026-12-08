/**
 * A renderer made over a GL that does nothing (not a test file itself): for tests of the programs it registers — its
 * own and its hooks' — without a browser. The GL reports `rendererString` as its GPU (WEBGL_debug_renderer_info's
 * unmasked renderer), which picks the program set (render/backend.ts).
 */
import "../src/client/looks/models";
import "../src/client/looks/team-looks";
import { Renderer, type RendererOptions } from "../src/render/renderer";

/** A GL renderer string of ANGLE's Direct3D 11 backend: FXC builds the programs (Chrome and Firefox on Windows). */
export const D3D11_RENDERER = "ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Laptop GPU (0x000024DD) Direct3D11 vs_5_0 ps_5_0, D3D11)";

/** GL constants read as 1, a framebuffer is always complete, the renderer string as given, every other call a no-op. */
function nullGl(rendererString: string): object {
  const special: Record<string, () => unknown> = {
    checkFramebufferStatus: () => 1,
    // The renderer string (the extension's constant reads as undefined here) or a number for the other queries.
    getParameter: (...args: unknown[]) => (args[0] === undefined ? rendererString : 16),
  };
  return new Proxy({}, { get: (_t, k) => (typeof k === "string" && /^[A-Z_0-9]+$/.test(k) ? 1 : typeof k === "string" && k in special ? special[k] : () => ({})) });
}

/** Every program a renderer on that GPU registers: label, sources, and whether the game can draw without it. */
export function rendererPrograms(rendererString: string, options: RendererOptions = {}): { label: string; vs: string; fs: string; required: boolean; effect: string }[] {
  const g = globalThis as Record<string, unknown>;
  const stub = g.window === undefined;
  if (stub) g.window = { devicePixelRatio: 1, addEventListener() {} };
  try {
    const gl = nullGl(rendererString);
    const canvas = { getContext: () => gl, clientWidth: 1280, clientHeight: 720 } as unknown as HTMLCanvasElement;
    return new Renderer(canvas, options).programSpecs();
  } finally {
    if (stub) delete g.window;
  }
}
