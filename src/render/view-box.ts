/**
 * Pure 16:9 play-box scissor math shared between the WebGL2 renderer (`render/renderer.ts`) and
 * the client viewport framing helper (`client/view-box.ts`).
 */

/** The view box's shape (width / height): the match's screen's (`DEFAULT_RULES` botViewHalfWidth / botViewHalfHeight). */
export const BOX_ASPECT = 16 / 9;

/** Pixel scissor rectangle `[x, y, w, h]` for the centered 16:9 playable box inside a `width × height` target, or null when full-frame. */
export function playBoxScissor(width: number, height: number, halfU: number, halfV: number): readonly [number, number, number, number] | null {
  if (halfU >= 0.4999 && halfV >= 0.4999) return null;
  const w = Math.max(1, Math.min(width, Math.round(width * halfU * 2)));
  const h = Math.max(1, Math.min(height, Math.round(height * halfV * 2)));
  if (w >= width && h >= height) return null;
  const x = Math.max(0, Math.floor((width - w) / 2));
  const y = Math.max(0, Math.floor((height - h) / 2));
  return [x, y, w, h];
}
