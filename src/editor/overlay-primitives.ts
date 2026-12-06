/** Shared 2.5D wireframe box and pill label drawing primitives for `EditorOverlay`. */

export type ProjectFn = (wx: number, wy: number, z?: number) => { x: number; y: number };

/** Draw a 2.5D perspective-projected wireframe block aligned to Scrim's raycast wall height `z`. */
export function drawBox3D(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
  color: string,
  proj: ProjectFn,
): void {
  const b0 = proj(x0, y0, 0);
  const b1 = proj(x1, y0, 0);
  const b2 = proj(x1, y1, 0);
  const b3 = proj(x0, y1, 0);
  ctx.save();
  ctx.fillStyle = color === "#ff5b47" ? "rgba(255, 91, 71, 0.16)" : "rgba(252, 193, 55, 0.14)";
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(b0.x, b0.y);
  ctx.lineTo(b1.x, b1.y);
  ctx.lineTo(b2.x, b2.y);
  ctx.lineTo(b3.x, b3.y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (z > 0.05) {
    const t0 = proj(x0, y0, z);
    const t1 = proj(x1, y0, z);
    const t2 = proj(x1, y1, z);
    const t3 = proj(x0, y1, z);
    ctx.strokeStyle = "rgba(252, 193, 55, 0.72)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(b0.x, b0.y);
    ctx.lineTo(t0.x, t0.y);
    ctx.moveTo(b1.x, b1.y);
    ctx.lineTo(t1.x, t1.y);
    ctx.moveTo(b2.x, b2.y);
    ctx.lineTo(t2.x, t2.y);
    ctx.moveTo(b3.x, b3.y);
    ctx.lineTo(t3.x, t3.y);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(t0.x, t0.y);
    ctx.lineTo(t1.x, t1.y);
    ctx.lineTo(t2.x, t2.y);
    ctx.lineTo(t3.x, t3.y);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

export function drawPillLabel(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string): void {
  ctx.font = "600 10px Martian Mono, monospace";
  const tw = ctx.measureText(text).width;
  const pw = tw + 10;
  const ph = 16;
  ctx.fillStyle = "rgba(8, 9, 11, 0.86)";
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.fillRect(x - pw / 2, y - ph / 2, pw, ph);
  ctx.strokeRect(x - pw / 2, y - ph / 2, pw, ph);
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
}
