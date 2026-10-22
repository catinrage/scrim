/** Existing, bundled recipes only. Cosmetic effects cause no damage, collision, smoke concealment or gameplay noise. */
import { N } from "./_natives";
export type SoundId = "pickup" | "dryfire" | "bounce" | "explode" | "scope" | "toggle";
export type EffectId = "sparks" | "smokePuff" | "ring";
export interface MediaOptions {
  readonly x: number; readonly y: number; readonly z?: number;
  /** Soldier id, or -1 for everyone. Mutually exclusive with team. */
  readonly to?: number; readonly team?: number;
  readonly volume?: number; readonly scale?: number;
}
export const audio = Object.freeze({
  play(id: SoundId, options: MediaOptions): boolean { return N.media("sound",id,JSON.stringify(options)); },
});
export const effects = Object.freeze({
  emit(id: EffectId, options: MediaOptions): boolean { return N.media("effect",id,JSON.stringify(options)); },
});
