/**
 * The commander's glyphs (base war), drawn on a 2D canvas about (0, 0) in a box `r` across its half: a unit's role,
 * a building's work, a lane's stance. Strokes and fills only, in whatever the caller set — one look for the map's
 * icons, the bars' buttons and the rally flags (the bars draw them into small canvases of their own).
 */
import type { Stance, UnitRole } from "../../client/commander/port";

type C = CanvasRenderingContext2D;

/** A role's mark inside its icon: a rifleman's sight, a wheel, a wing, a cross. */
export function roleGlyph(g: C, role: UnitRole, r: number): void {
  g.beginPath();
  switch (role) {
    case "infantry":
      // A chevron, point up: the soldiers' oldest mark.
      g.moveTo(-r * 0.55, r * 0.28);
      g.lineTo(0, -r * 0.3);
      g.lineTo(r * 0.55, r * 0.28);
      g.stroke();
      return;
    case "vehicle":
      // A wheel and its axle.
      g.arc(0, 0, r * 0.42, 0, Math.PI * 2);
      g.moveTo(-r * 0.62, 0);
      g.lineTo(r * 0.62, 0);
      g.stroke();
      return;
    case "air":
      // A wing.
      g.moveTo(-r * 0.6, r * 0.1);
      g.quadraticCurveTo(0, -r * 0.55, r * 0.6, r * 0.1);
      g.moveTo(0, -r * 0.15);
      g.lineTo(0, r * 0.45);
      g.stroke();
      return;
    case "support":
      g.moveTo(0, -r * 0.5);
      g.lineTo(0, r * 0.5);
      g.moveTo(-r * 0.5, 0);
      g.lineTo(r * 0.5, 0);
      g.stroke();
      return;
  }
}

/** The outline of a squad's icon by role (a path to fill and stroke): a disc, a rounded box, a dart, a disc. */
export function roleShape(g: C, role: UnitRole, r: number, heading: number): void {
  g.beginPath();
  if (role === "vehicle") {
    const k = r * 0.86;
    g.roundRect(-k * 1.12, -k, k * 2.24, k * 2, k * 0.42);
  } else if (role === "air") {
    // A dart pointing the way the squad heads.
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    const pt = (x: number, y: number): [number, number] => [x * c - y * s, x * s + y * c];
    const a = pt(r * 1.25, 0);
    const b = pt(-r * 0.85, r * 0.95);
    const m = pt(-r * 0.4, 0);
    const d = pt(-r * 0.85, -r * 0.95);
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.lineTo(m[0], m[1]);
    g.lineTo(d[0], d[1]);
    g.closePath();
  } else g.arc(0, 0, r, 0, Math.PI * 2);
}

/** A stance's mark: Attack two chevrons forward, Hold a shield, Fall back a turning arrow. */
export function stanceGlyph(g: C, stance: Stance, r: number): void {
  g.beginPath();
  switch (stance) {
    case "attack":
      for (const dx of [-0.32, 0.18]) {
        g.moveTo((dx - 0.22) * r, -0.45 * r);
        g.lineTo((dx + 0.22) * r, 0);
        g.lineTo((dx - 0.22) * r, 0.45 * r);
      }
      g.stroke();
      return;
    case "hold":
      g.moveTo(0, -0.55 * r);
      g.lineTo(0.48 * r, -0.36 * r);
      g.lineTo(0.42 * r, 0.12 * r);
      g.quadraticCurveTo(0.3 * r, 0.42 * r, 0, 0.58 * r);
      g.quadraticCurveTo(-0.3 * r, 0.42 * r, -0.42 * r, 0.12 * r);
      g.lineTo(-0.48 * r, -0.36 * r);
      g.closePath();
      g.stroke();
      return;
    case "fallback":
      g.moveTo(0.42 * r, 0.42 * r);
      g.lineTo(0.42 * r, -0.05 * r);
      g.arc(0.05 * r, -0.05 * r, 0.37 * r, 0, Math.PI, true);
      g.lineTo(-0.32 * r, 0.25 * r);
      g.moveTo(-0.55 * r, 0.02 * r);
      g.lineTo(-0.32 * r, 0.3 * r);
      g.lineTo(-0.08 * r, 0.02 * r);
      g.stroke();
      return;
  }
}

/** What a building does, as its icon's mark: the unit role it sends, a turret's sight, the HQ's star. */
export type BuildingMark = UnitRole | "turret" | "hq" | "other";

export function buildingGlyph(g: C, mark: BuildingMark, r: number): void {
  if (mark === "infantry" || mark === "vehicle" || mark === "air" || mark === "support") return roleGlyph(g, mark, r);
  g.beginPath();
  if (mark === "turret") {
    g.arc(0, 0, r * 0.36, 0, Math.PI * 2);
    for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      g.moveTo(x * r * 0.18, y * r * 0.18);
      g.lineTo(x * r * 0.62, y * r * 0.62);
    }
    g.stroke();
    return;
  }
  if (mark === "hq") {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const k = i % 2 === 0 ? 0.62 : 0.26;
      if (i === 0) g.moveTo(Math.cos(a) * r * k, Math.sin(a) * r * k);
      else g.lineTo(Math.cos(a) * r * k, Math.sin(a) * r * k);
    }
    g.closePath();
    g.fill();
    return;
  }
  g.rect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6);
  g.stroke();
}
