/**
 * What light and shadow show for an item (a veil worn, a spirit's orb): an item look's `light`, read by the systems
 * that draw them (client/systems/arcana/, client/veil-body.ts). Its own file
 * beside looks/types.ts, as the elements' looks are (element-looks.ts).
 *
 * APPEND ONLY.
 */
import type { RGB } from "../../core/math";

/**
 * A veil over its wearer (sim/veil.ts: `Soldier.veil`, 0..1 as it gathers), for whoever can still make the body out —
 * its wearer, its friends, an eye close enough: the body thins until only part of it is left to see, its edge
 * catches what light there is, the air over it shimmers and glints run over it (client/veil-body.ts,
 * client/systems/arcana/veil-fx.ts). Nothing of it is the soldier's shader: the body's own fade and rim, the heat
 * haze of the shock pass, particles.
 */
export interface VeilLook {
  /** The share of its body left to see once its veil is whole (0..1), and its rim light then (× the body's own). */
  readonly alpha: number;
  readonly rim: number;
  /** The air over it shimmers: heat haze this strong at a whole veil, over a blob this wide (m). */
  readonly haze: number;
  readonly hazeRadius: number;
  /** Glints running over it, a second at a whole veil, and their colour (HDR). */
  readonly glints: number;
  readonly glint: RGB;
  /** Glints drawn in over it as it settles whole, and thrown off it as it breaks. */
  readonly settle: number;
  readonly scatter: number;
}

/**
 * A spirit's orb (client/systems/arcana/wisp-fx.ts): what the item threw while it flies, and the same orb hanging
 * over the head of whoever it settled on (the status it dosed, which carries a light: sim/carried-lights.ts). A heart
 * of light in a soft halo, flickering a little, shedding motes; a real light — the walls and the props throw their
 * shadows from it through its row, the bodies through shadows of their own (client/light-shadows.ts) — that moves
 * as it drifts.
 */
export interface OrbLook {
  /** Its heart and its halo (HDR), its heart's radius (m), and its halo's (× that). */
  readonly core: RGB;
  readonly halo: RGB;
  readonly size: number;
  readonly haloSize: number;
  /** Its light (HDR): how far it reaches (m), its fall-off with distance², and how far its flicker dims it (0..1). */
  readonly light: RGB;
  readonly reach: number;
  readonly falloff: number;
  readonly flicker: number;
  /** How dark the shadows the bodies throw from it are, at most (0..1), and their penumbra a metre of throw (m). */
  readonly shadow: number;
  readonly penumbra: number;
  /** Motes it sheds a second, and their colour (HDR). */
  readonly motes: number;
  readonly mote: RGB;
  /** Over a head: how far above it hangs (m), how far it bobs (m) and how often (Hz). */
  readonly over: number;
  readonly bob: number;
  readonly bobRate: number;
  /** As it settles on someone and as it goes out: a ring of its light this wide (m), and this many motes scattered. */
  readonly ring: number;
  readonly burst: number;
}

/** What light and shadow show for an item. */
export interface LightLooks {
  /** The veil it is worn for (worn equipment whose passive has one). */
  readonly veil?: VeilLook;
  /** The orb it lets go (a throw whose projectile homes), in flight and over a head. */
  readonly orb?: OrbLook;
}
