/**
 * What the soldiers wear on their bodies, as drawn (Phase 6): a gas mask over
 * the face, night vision on the helmet's brow — flipped down over the eyes
 * while it is on, its lenses glowing green —, a bandage's wrap round the left
 * forearm. Read from the sim (what each soldier wears in its worn slots, a
 * channel under way) and from its events (a bandage used leaves its wrap
 * until the soldier respawns): `KitWorn.pack` gives
 *
 *   [0]  the face slot's mask: 0 none .. 1 on (pulled on or off over its toggle)
 *   [1]  the eyes slot's goggles: 0 none, else 1 + how far down (1 up on the brow .. 2 down over the eyes)
 *   [2]  their lenses' glow: 0 off .. 1 on
 *   [3]  the wrap round the left forearm: 0 none .. 1 wound (it winds on as the bandage's channel runs)
 *   [4]  the goggles see heat (thermal goggles, `Passive.thermal`: their dark lens, the thermal view): 1, else 0
 *
 * and `packKit` packs them into two floats, the soldier shader's uP[2].z and uP[3].w (render/glsl/entity-soldier-worn.ts
 * wornOf).
 *
 * Which part a piece of equipment is drawn as is its worn slot's (the face a mask, the eyes goggles); a channel's
 * hands (`ItemLook.channel.hands` "wrap") say which item leaves a wrap. No item is named here.
 */
import { clamp01, smoothstep } from "../core/math";
import { ITEMS } from "../sim/content";
import type { SimEventMap } from "../sim/events";
import { wornIn } from "../sim/items/toggle";
import { itemOf } from "../sim/items/inventory";
import { lookOf } from "./looks";
import type { KnownSoldier } from "../sim/known";

/** The worn slots whose equipment the shader draws (WORN_SLOTS' indices): the face (a mask), the eyes (goggles). */
const FACE = 0;
const EYES = 1;

/** Subscribe to one sim event type (the sim's `events.on`). */
type On = <K extends "use" | "spawn" | "reset">(type: K, fn: (e: SimEventMap[K]) => void) => () => void;

/** Does item `item` leave a wrap on the arm when used (its channel's hands wrap it)? */
const wraps = (item: string): boolean => lookOf(item)?.channel?.hands === "wrap";

/** How far a toggle under way on item `uid` has gone (0..1), or -1 when none is. */
function toggling(s: KnownSoldier, uid: number): number {
  const b = s.busy;
  if (!b || b.ref !== uid || b.what !== "toggle" || b.total <= 0) return -1;
  return clamp01(1 - b.left / b.total);
}

export class KitWorn {
  /** Soldiers wearing a wrap (by id), since a bandage of theirs was used; cleared when they spawn again. */
  private readonly wrapped = new Set<number>();

  /** Follow the sim's events: a bandage used wraps the arm; a spawn (or a reset) takes the wrap off. */
  follow(on: On): () => void {
    const offs = [
      on("use", (e) => {
        if (wraps(e.item)) this.wrapped.add(e.soldierId);
      }),
      on("spawn", (e) => {
        this.wrapped.delete(e.soldierId);
      }),
      on("reset", () => this.wrapped.clear()),
    ];
    return () => {
      for (const off of offs) off();
    };
  }

  /** How much of a mask, goggles and a wrap `s` shows now, into `out` (uP[3]). */
  pack(s: KnownSoldier, out: number[]): number[] {
    wornKit(s, out);
    out[3] = this.wrapped.has(s.id) ? 1 : 0;
    // A bandage being wound on: the wrap grows with its channel.
    const b = s.busy;
    if (b && b.what === "consume" && wraps(b.item) && itemOf(s, b.ref) && b.total > 0) out[3] = Math.max(out[3]!, clamp01(1 - b.left / b.total));
    return out;
  }

  /** Soldiers wearing a wrap (tests, debug). */
  get count(): number {
    return this.wrapped.size;
  }
}

/**
 * The worn kit (mask, goggles, glow, wrap, thermal: `KitWorn.pack`) as the soldier shader takes it, two floats in
 * `out`'s [2] and [3] (client/rig/draw.ts puts them in uP[2].z and uP[3].w): [2] = mask × 255 + 256 × goggles (0 none,
 * else 1 + down × 254), [3] = wrap × 255 + 256 × (glow × 255 + 256 × thermal) — whole numbers, exact in a float
 * (render/glsl/entity-soldier-worn.ts wornOf).
 */
export function packKit(kit: readonly number[], out: number[]): number[] {
  const q = (v: number, n: number): number => Math.round(clamp01(v) * n);
  const goggles = kit[1]! > 0.5 ? 1 + q(kit[1]! - 1, 254) : 0;
  out[0] = 0;
  out[1] = 0;
  out[2] = q(kit[0]!, 255) + 256 * goggles;
  out[3] = q(kit[3]!, 255) + 256 * (q(kit[2]!, 255) + 256 * ((kit[4] ?? 0) > 0.5 ? 1 : 0));
  return out;
}

/**
 * What `s` wears on its head now, into `out`'s first three (uP[3]'s x, y, z; w is left alone) and [4]: how far its
 * mask is on (0..1), its goggles (0 none, 1 + how far down), how brightly their lenses glow (0..1: off until the flip
 * is done, fading as they go up), and whether those goggles see heat (thermal: 1). The local player's view reads the
 * same (client/systems/kit-view.ts).
 */
export function wornKit(s: KnownSoldier, out: number[]): number[] {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  out[4] = 0;
  const mask = wornIn(s, FACE);
  if (mask) {
    const t = toggling(s, mask.uid);
    // Pulled on: it comes up over the face in the channel's middle; off, the other way.
    const k = t < 0 ? 1 : smoothstep(0.25, 0.8, t);
    out[0] = mask.on ? 1 - (t < 0 ? 0 : k) : t < 0 ? 0 : k;
  }
  const nv = wornIn(s, EYES);
  if (nv) {
    const t = toggling(s, nv.uid);
    const k = t < 0 ? 1 : smoothstep(0.15, 0.85, t);
    const down = nv.on ? 1 - (t < 0 ? 0 : k) : t < 0 ? 0 : k;
    out[1] = 1 + down;
    out[2] = nv.on ? (t < 0 ? 1 : 1 - k) : 0;
    out[4] = ITEMS.get(nv.def).worn?.passive.thermal ? 1 : 0;
  }
  return out;
}
