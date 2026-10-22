/** Existing, bundled recipes only. Cosmetic effects cause no damage, collision, smoke concealment or gameplay noise. */
import { N } from "./_natives";
export type SoundId = "pickup" | "dryfire" | "bounce" | "explode" | "scope" | "toggle"
  | "warp" | "charge" | "gust" | "thunder" | "frost" | "ignite" | "flare" | "bell" | "scream" | "hedge" | "sun" | "dark"
  | "veil" | "leech" | "armour" | "raise" | "meteor" | "call" | "field" | "taser" | "water" | "shatter" | "sting" | "boom";
/**
 * The bundled effect recipes. Ability recipes (a hero's): "burst" (a flash and sparks), "blink" (a rift opening),
 * "shockwave" (a ring along the ground), "motes" (rising light: healing), "aura" (a ring that swells: a buff), "shield"
 * (a ward's shimmer), "embers" (sparks of fire), "trail" and "beam" (along a line to `tx`, `ty`), "telegraph" (a
 * warning ring on the ground, of radius `scale` m: emit it again to keep it), "sigil" (a mark on the ground).
 */
export type EffectId = "sparks" | "smokePuff" | "ring"
  | "burst" | "blink" | "shockwave" | "motes" | "aura" | "shield" | "embers" | "trail" | "beam" | "telegraph" | "sigil";
export interface MediaOptions {
  readonly x: number; readonly y: number; readonly z?: number;
  /** Soldier id, or -1 for everyone. Mutually exclusive with team. */
  readonly to?: number; readonly team?: number;
  readonly volume?: number;
  /** Its size, × (0.1 .. 12; an effect's every size, reach and speed). */
  readonly scale?: number;
  /** An effect's colour, "#rrggbb" (absent: its recipe's own). */
  readonly color?: string;
  /** The far end of a line effect ("trail", "beam"), in metres; both or neither. */
  readonly tx?: number; readonly ty?: number;
}
export const audio = Object.freeze({
  play(id: SoundId, options: MediaOptions): boolean { return N.media("sound",id,JSON.stringify(options)); },
});
export const effects = Object.freeze({
  emit(id: EffectId, options: MediaOptions): boolean { return N.media("effect",id,JSON.stringify(options)); },
});
