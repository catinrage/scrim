/**
 * The team's pings on the radar (ui/ping-model.ts marks, the world markers' list): the ping's icon in its colour on a
 * dark disc ringed in it, a ring pulsing out of it as the marker's does on the ground (not one that does not pulse:
 * `PingMark.pulse` false); a ping past the rim is held on
 * it, toward the spot. Drawn in the canvas's pixels over the map and the blips, inside the disc's clip.
 */
import type { PingMark } from "./ping-model";
import type { RadarView } from "./radar";

/** Seconds of one pulse (the world marker's ring pulses as often: ui/css/pings.css). */
const PULSE = 1.1;
/** Sizes at a 168 px radar (scaled with it): the disc's radius, the pulse's reach beyond it, the icon's box. */
const DISC = 5.6;
const REACH = 9;
const ICON = 8.4;

const paths = new Map<string, Path2D>();

function pathOf(d: string): Path2D {
  let p = paths.get(d);
  if (!p) {
    p = new Path2D(d);
    paths.set(d, p);
  }
  return p;
}

/** Draw `marks` on a radar of `half` px radius showing `view` at `scale` px per metre; `k` is its size over 168 px. */
export function drawRadarPings(g: CanvasRenderingContext2D, marks: readonly PingMark[], view: RadarView, half: number, scale: number, k: number): void {
  if (marks.length === 0) return;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  const rim = half - (DISC + 2.5) * k;
  for (const m of marks) {
    let dx = (m.x - view.x) * scale;
    let dy = (m.y - view.y) * scale;
    const d = Math.hypot(dx, dy);
    const held = d > rim;
    if (held) {
      dx *= rim / d;
      dy *= rim / d;
    }
    const x = half + dx;
    const y = half + dy;
    const a = m.fade * (held ? 0.7 : 1);
    g.strokeStyle = m.color;
    if (m.pulse !== false) {
      const t = (m.age % PULSE) / PULSE;
      g.globalAlpha = a * (1 - t) * 0.85;
      g.lineWidth = 1.5 * k;
      g.beginPath();
      g.arc(x, y, (DISC + REACH * t) * k, 0, Math.PI * 2);
      g.stroke();
    }
    g.globalAlpha = a;
    g.fillStyle = "rgba(14, 9, 4, 0.85)";
    g.beginPath();
    g.arc(x, y, DISC * k, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 1.2 * k;
    g.stroke();
    const s = (ICON * k) / 24;
    g.save();
    g.translate(x - (ICON * k) / 2, y - (ICON * k) / 2);
    g.scale(s, s);
    g.fillStyle = m.color;
    g.fill(pathOf(m.icon), "evenodd");
    g.restore();
  }
  g.restore();
}
