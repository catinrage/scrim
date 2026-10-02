/**
 * What light and shadow show for an item (a veil worn, a column of sunlight called down, a spirit's orb): an item
 * look's `light`, read by the systems that draw them (client/systems/arcana/, client/veil-body.ts). Its own file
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

/** What light and shadow show for an item. */
export interface LightLooks {
  /** The veil it is worn for (worn equipment whose passive has one). */
  readonly veil?: VeilLook;
}
