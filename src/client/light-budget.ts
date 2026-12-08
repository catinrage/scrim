/**
 * The frame's light budget: of the lights asked for, the ones that reach the view, at most `budget` (≤ MAX_LIGHTS) of
 * them, as the renderer's LightViews. Lights with a priority (flashes, blasts, flares, carried lamps) come first, the
 * most important and the nearest the camera; the steady lights (the map's lamps) share what room is left.
 *
 * A wide view (a spectator zoomed out) holds more lamps than there is room for, and the cut between the lamps drawn
 * and the ones left out used to be hard: a lamp at the edge of the kept ones blinked off and on as the camera moved
 * or as a muzzle flash took its slot for a frame. So the cut is soft and steady:
 *  - The lamps rank by how near the view's centre they are, a lamp outside the view further back the less of its reach
 *    gets into it (one whose reach just touches the view's edge is last), so a lamp entering or leaving the cull comes
 *    in at the back.
 *  - The last FADE lamps kept fade toward the cut, the last one darkest: it is dark by the time the next one takes
 *    its place, so nothing pops when two swap. The others are whole.
 *  - The room the priority lights take is held: it rises at once, stays HOLD s after they are gone and gives back
 *    RELEASE lights a second (the lamps fade back in), so the shots of a firefight do not knock a lamp out with every
 *    muzzle flash — only a flash beyond as many as the last seconds held takes a lamp's slot at once.
 * A view whose lights all fit draws them all, whole.
 */
import { smoothstep } from "../core/math";
import type { LightView } from "../render/frame";
import { MAX_LIGHTS } from "../render/frame-uniforms";
import type { LightInput } from "./frame-builder";

/** The fade by the cut: over the last this many lamps kept, and never narrower than MIN_FADE (m). */
export const FADE = 3;
const MIN_FADE = 1;
/** How long the priority lights' room is held after they are gone (s), and how fast it is given back (lights a second). */
export const HOLD = 2.5;
export const RELEASE = 1;
/** A lamp faded below this share of its light is left out. */
const DARK = 1e-3;

/** How far a light reaches from its position (a line light: its radius round the line, plus its half length). */
export const reachOf = (l: LightInput): number => (l.line ? l.radius + Math.hypot(l.line.x, l.line.y, l.line.z) : l.radius);

interface Ranked {
  light: LightInput;
  key: number;
}

export class LightBudget {
  /** The priority lights' room held (lights, real: given back gradually). */
  private held = 0;
  /** Seconds since the priority lights last needed all of it. */
  private since = 0;
  private readonly first: Ranked[] = [];
  private readonly lamps: Ranked[] = [];

  /**
   * The lights of `requests` that reach the view `viewW` × `viewH` round (cx, cy), budgeted (into `out`); `dt`: the
   * real seconds since the last pick (0: none passed, the held room kept as it is).
   */
  pick(requests: readonly LightInput[], cx: number, cy: number, viewW: number, viewH: number, budget: number, dt: number, out: LightView[]): LightView[] {
    const hw = viewW / 2 + 1;
    const hh = viewH / 2 + 1;
    const first = this.first;
    const lamps = this.lamps;
    first.length = 0;
    lamps.length = 0;
    for (const l of requests) {
      const r = reachOf(l);
      const dx = Math.abs(l.x - cx);
      const dy = Math.abs(l.y - cy);
      if (dx >= hw + r || dy >= hh + r) continue;
      const d = Math.hypot(l.x - cx, l.y - cy);
      if ((l.priority ?? 0) > 0) {
        first.push({ light: l, key: (l.priority ?? 0) * 1000 - d });
        continue;
      }
      // Its reach's share inside the view: 1 for a lamp in it, down to 0 as its reach leaves the view's edge.
      const outside = Math.hypot(Math.max(dx - hw, 0), Math.max(dy - hh, 0));
      const share = r > 0 ? Math.max(0, 1 - outside / r) : 1;
      lamps.push({ light: l, key: d / Math.max(share, 1e-3) });
    }
    const slots = Math.max(0, Math.min(MAX_LIGHTS, Math.floor(budget)));
    first.sort((a, b) => b.key - a.key);
    if (first.length > slots) first.length = slots;
    this.hold(first.length, dt);
    out.length = 0;
    for (const f of first) out.push(viewOf(f.light, 1, out.length));
    // The lamps' room: what the priority lights leave, less what they hold for a while after (real: given back gradually).
    const q = Math.max(0, slots - this.held);
    if (lamps.length <= q) {
      for (const l of lamps) out.push(viewOf(l.light, 1, out.length));
      return out;
    }
    lamps.sort((a, b) => a.key - b.key);
    const n = Math.floor(q);
    const f = q - n;
    // The cut: at the first lamp left out, eased toward the next one as room is given back; the fade: over the last
    // FADE lamps before it (by their keys, so it moves with the camera as smoothly as the cut does).
    const keyAt = (i: number): number => (i < 0 ? 0 : i < lamps.length ? lamps[i]!.key : lamps[lamps.length - 1]!.key + MIN_FADE);
    const cut = keyAt(n) + f * (keyAt(n + 1) - keyAt(n));
    const from = keyAt(n - FADE) + f * (keyAt(n + 1 - FADE) - keyAt(n - FADE));
    const width = Math.max(cut - from, MIN_FADE);
    const kept = Math.min(lamps.length, Math.ceil(q));
    for (let i = 0; i < kept; i++) {
      const w = smoothstep(0, width, cut - lamps[i]!.key);
      if (w > DARK) out.push(viewOf(lamps[i]!.light, w, out.length));
    }
    return out;
  }

  /** The room the priority lights hold: `now` of them this frame, `dt` s on. */
  private hold(now: number, dt: number): void {
    if (now >= this.held) {
      this.held = now;
      this.since = 0;
      return;
    }
    this.since += dt;
    if (this.since > HOLD) this.held = Math.max(now, this.held - RELEASE * dt);
  }
}

function viewOf(l: LightInput, weight: number, i: number): LightView {
  return {
    x: l.x,
    y: l.y,
    z: l.z,
    color: weight >= 1 ? l.color : [l.color[0] * weight, l.color[1] * weight, l.color[2] * weight],
    radius: reachOf(l),
    coneX: l.cone?.x ?? 1,
    coneY: l.cone?.y ?? 0,
    coneInner: l.cone?.inner ?? -2,
    coneOuter: l.cone?.outer ?? -2,
    shadowRow: l.shadows ? 1 + i : -1,
    falloff: l.falloff,
    ...(l.line ? { line: [l.line.x, l.line.y, l.line.z] as const } : {}),
    ...(l.scenery ? { scenery: true } : {}),
  };
}
