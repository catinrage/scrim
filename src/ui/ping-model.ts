/**
 * What the pings show the local player (pure, tested): the pings up that its side sees (sim/pings.ts `pingSeenBy`),
 * each with its look (client/looks/ping-looks.ts) — label, colour, icon, an item's own icon —, how far it is and how
 * old; the markers in the world (ui/ping-marks.ts) and on the radar (ui/radar-pings.ts) read the same list. And where a
 * marker stands on the screen: at its spot, or held at the screen's edge toward it, an arrow pointing the way.
 */
import { pingLookOf } from "../client/looks/ping-looks";
import type { IconId } from "../client/looks";
import { pingSeenBy } from "../sim/pings";
import type { Side } from "../sim/teams/teams";
import type { KnownState } from "../sim/known";

/** Seconds a marker takes to fade out at the end of its ping. */
export const PING_FADE = 0.5;

export interface PingMark {
  readonly id: number;
  readonly kind: string;
  /** Its spot (m). */
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly color: string;
  readonly icon: string;
  /** It rides something (an enemy, a thing): its tag stands higher, clear of what it rides and its name tag. */
  readonly rides: boolean;
  /** The look's icon of the thing it rides ("Item here": the gun pinged), or null. */
  readonly item: IconId | null;
  /** Metres from the local eye. */
  readonly dist: number;
  /** Seconds since it was placed, and how much of it shows (1 → 0 over its last PING_FADE s). */
  readonly age: number;
  readonly fade: number;
  /** The local player's own. */
  readonly mine: boolean;
  /** False: nothing on the ground round it or over it, and no ring pulsing on the radar — its tag alone (the bomb's: it is drawn itself, its beeps heard). */
  readonly pulse?: false;
}

/**
 * The marks of the pings `viewer` sees (none: nobody to see them), measured from `from` (the local eye), at sim time
 * `now`; `itemIcon` names the look's icon of a thing a ping rides (null: none).
 */
export function pingMarks(st: Readonly<KnownState>, viewer: Readonly<Side> | null, from: { x: number; y: number }, now: number, itemIcon: (target: number) => IconId | null): PingMark[] {
  const out: PingMark[] = [];
  if (!viewer) return out;
  for (const p of st.pings) {
    if (!pingSeenBy(st, viewer, p)) continue;
    const look = pingLookOf(p.kind);
    const lost = p.target >= 0 && !p.seen && look.lost !== undefined;
    out.push({
      id: p.id,
      kind: p.kind,
      x: p.x,
      y: p.y,
      label: lost ? look.lost! : look.label,
      color: look.color,
      icon: look.icon,
      rides: p.target >= 0,
      item: p.target >= 0 && look.lost === undefined ? itemIcon(p.target) : null,
      dist: Math.hypot(p.x - from.x, p.y - from.y),
      age: Math.max(0, now - p.at),
      fade: Math.max(0, Math.min(1, (p.until - now) / PING_FADE)),
      mine: p.by === viewer.id,
    });
  }
  return out;
}

/** Where a marker stands on the screen (CSS px): `off` — its spot is off the screen — it is held at the edge, its arrow along `angle`. */
export interface MarkPlace {
  readonly x: number;
  readonly y: number;
  readonly off: boolean;
  /** The way to the spot from the screen's middle (rad, screen axes). */
  readonly angle: number;
}

/** The place of a marker whose spot falls at (px, py) on a w × h view: there, or `inset` px in from the edge toward it. */
export function markPlace(px: number, py: number, w: number, h: number, inset: number, keepOut?: KeepOut): MarkPlace {
  const at = edgePlace(px, py, w, h, inset);
  return keepOut ? keptOut(at, px, py, w, inset, keepOut) : at;
}

function edgePlace(px: number, py: number, w: number, h: number, inset: number): MarkPlace {
  if (px >= inset && px <= w - inset && py >= inset && py <= h - inset) return { x: px, y: py, off: false, angle: 0 };
  const cx = w / 2;
  const cy = h / 2;
  const dx = px - cx;
  const dy = py - cy;
  const k = Math.min(dx !== 0 ? Math.max(0, cx - inset) / Math.abs(dx) : Infinity, dy !== 0 ? Math.max(0, cy - inset) / Math.abs(dy) : Infinity);
  return { x: cx + dx * k, y: cy + dy * k, off: true, angle: Math.atan2(dy, dx) };
}

/** A box on the screen (CSS px). */
export interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * What a marker's tag keeps out of (CSS px): the HUD's boxes along the top — the mode's bar, its chips, its cards and
 * its news (ui/ping-marks.ts measures them) —, and the tag's reach round its place: left and right of it, above it
 * at its spot (it stands over the spot), and half its height either side held at an edge.
 */
export interface KeepOut {
  readonly boxes: readonly ScreenBox[];
  readonly tag: { readonly left: number; readonly right: number; readonly above: number; readonly half: number };
}

/**
 * A marker whose tag would lie over one of the HUD's boxes is held just under it instead, as at the screen's edge: its
 * arrow pointing the way to its spot. (The boxes hang from the top of the screen: under is always clear of them.)
 */
function keptOut(at: MarkPlace, px: number, py: number, w: number, inset: number, k: KeepOut): MarkPlace {
  let place = at;
  for (const b of k.boxes) {
    const top = place.off ? place.y - k.tag.half : place.y - k.tag.above;
    const bottom = place.off ? place.y + k.tag.half : place.y;
    if (place.x + k.tag.right < b.left || place.x - k.tag.left > b.right || bottom < b.top || top > b.bottom) continue;
    const x = Math.min(Math.max(place.x, inset), w - inset);
    const y = b.bottom + k.tag.half + 4;
    place = { x, y, off: true, angle: Math.atan2(py - y, px - x) };
  }
  return place;
}

/** "23 m" (under a metre: "here"). */
export const distanceText = (m: number): string => (m < 1 ? "here" : `${Math.round(m)} m`);
