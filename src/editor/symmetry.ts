/**
 * Pure symmetry / mirror coordinate transforms for Scrim Hammer:
 * - `off`: disabled
 * - `x`: left-right reflection across the map's vertical centerline (`x = w / 2`)
 * - `y`: top-bottom reflection across the map's horizontal centerline (`y = h / 2`)
 * - `point180`: 180-degree rotational symmetry around the map center (`w / 2, h / 2`)
 *   — ideal for competitive Strike & CTF maps.
 */
import type { Team } from "../sim/types";
import { normalizeAngle } from "./selection";

export type SymmetryMode = "off" | "x" | "y" | "point180";

export const SYMMETRY_MODES: readonly SymmetryMode[] = ["off", "x", "y", "point180"];

/** Short toolbar label for the active symmetry mode. */
export function symmetryLabel(mode: SymmetryMode): string {
  switch (mode) {
    case "off":
      return "SYM: Off";
    case "x":
      return "SYM: X";
    case "y":
      return "SYM: Y";
    case "point180":
      return "SYM: 180°";
  }
}

/** Human-readable name for status toasts and tooltips. */
export function symmetryTitle(mode: SymmetryMode): string {
  switch (mode) {
    case "off":
      return "Symmetry Off";
    case "x":
      return "Mirror X (Left ↔ Right)";
    case "y":
      return "Mirror Y (Top ↔ Bottom)";
    case "point180":
      return "Point 180° (Rotational)";
  }
}

/** Cycle to the next symmetry mode: off → x → y → point180 → off. */
export function nextSymmetryMode(mode: SymmetryMode): SymmetryMode {
  const idx = SYMMETRY_MODES.indexOf(mode);
  return SYMMETRY_MODES[(idx + 1) % SYMMETRY_MODES.length]!;
}

/**
 * Mirror integer tile coordinates `(tx, ty)` inside a `w × h` map.
 * Returns `null` when symmetry is `"off"` or when the mirrored tile is identical to `(tx, ty)`.
 */
export function mirrorTile(
  tx: number,
  ty: number,
  w: number,
  h: number,
  mode: SymmetryMode,
): { readonly tx: number; readonly ty: number } | null {
  if (mode === "off") return null;
  const mx = mode === "x" || mode === "point180" ? w - 1 - tx : tx;
  const my = mode === "y" || mode === "point180" ? h - 1 - ty : ty;
  if (mx === tx && my === ty) return null;
  if (mx < 0 || my < 0 || mx >= w || my >= h) return null;
  return { tx: mx, ty: my };
}

/**
 * Mirror continuous world coordinates `(x, y)` inside a `w × h` map.
 * Returns `null` when symmetry is `"off"` or when the mirrored point is within `1e-4` m of `(x, y)`.
 */
export function mirrorPoint(
  x: number,
  y: number,
  w: number,
  h: number,
  mode: SymmetryMode,
): { readonly x: number; readonly y: number } | null {
  if (mode === "off") return null;
  const mx = mode === "x" || mode === "point180" ? w - x : x;
  const my = mode === "y" || mode === "point180" ? h - y : y;
  if (Math.abs(mx - x) < 1e-4 && Math.abs(my - y) < 1e-4) return null;
  return { x: Math.round(mx * 100) / 100, y: Math.round(my * 100) / 100 };
}

/** Mirror a facing/rotation angle (radians, atan2 y-down convention) across the active symmetry axis. */
export function mirrorAngle(angle: number, mode: SymmetryMode): number {
  switch (mode) {
    case "off":
      return normalizeAngle(angle);
    case "x":
      return normalizeAngle(Math.PI - angle);
    case "y":
      return normalizeAngle(-angle);
    case "point180":
      return normalizeAngle(angle + Math.PI);
  }
}

/** Flip Team A (0) ↔ Team B (1) when mirroring across a symmetry axis. Other teams stay unchanged. */
export function mirrorTeam(team: Team, mode: SymmetryMode): Team {
  if (mode === "off") return team;
  if (team === 0) return 1 as Team;
  if (team === 1) return 0 as Team;
  return team;
}

/** Flip standard Strike site labels `"A"` ↔ `"B"` when mirrored across symmetry. */
export function mirrorSiteLabel(label: string, mode: SymmetryMode): string {
  if (mode === "off") return label;
  const upper = label.trim().toUpperCase();
  if (upper === "A") return "B";
  if (upper === "B") return "A";
  return label;
}

/** Return the 1 or 2 unique tiles affected by editing `(tx, ty)` under `mode`. */
export function symmetryTiles(
  tx: number,
  ty: number,
  w: number,
  h: number,
  mode: SymmetryMode,
): readonly { readonly tx: number; readonly ty: number }[] {
  const m = mirrorTile(tx, ty, w, h, mode);
  return m ? [{ tx, ty }, m] : [{ tx, ty }];
}
