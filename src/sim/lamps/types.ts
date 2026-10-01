/**
 * Switches as data (sim/lamps/switch.ts): what turns the map's lamps off and on. A definition says which of its
 * lamps' bits it drives — the lamps' own switch, or their power (a fuse box: dark whatever the switches say) —,
 * how long E must be held for it either way, and the sound of it. Content fills these (content/switches.ts); code
 * never names a switch.
 */
import type { Entity } from "../world/entity";

export interface SwitchDef {
  /** "light-switch", "fuse-box". */
  readonly id: string;
  readonly name: string;
  /**
   * What it does to the lamps on its circuits: "switch" — they are switched off, or back on (LAMP.Off) —, or "power"
   * — their power is cut, or restored (LAMP.Cut): dark whatever their switches say, until it is reset at the box.
   */
  readonly drives: "switch" | "power";
  /** s E must be held to turn its lamps off, and to turn them back on (0: a press). */
  readonly offTime: number;
  readonly onTime: number;
  /** How far the sound of it being thrown carries (m; 0: silent): bots that near go and look (sim/noise.ts). */
  readonly noise: number;
  /** How high on its wall it sits (m): where it is drawn, and judged by the eye. */
  readonly height: number;
}

/** A switch in the world: its definition and the circuits it works ("yard", "yard,office"; "": every lamp of the map). */
export interface SwitchEntity extends Entity {
  def: string;
  circuit: string;
}
