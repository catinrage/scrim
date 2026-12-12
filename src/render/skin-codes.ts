/**
 * Render-owned character skin shader codes & palette provider (`render/shader-features.ts`,
 * `render/glsl/entity-soldier-skins.ts`).
 *
 * Client/game packages register their palette rows via `registerPaletteProvider`; the renderer
 * never imports team/actor look definitions directly from `src/client/`.
 */

/** A colour in linear light (the shader's albedo). */
export type Rgb = readonly [number, number, number];

/** Infected anatomy. Zero keeps the ordinary skin (including bare skeletons). */
export const INFECTION = { Wasted: 1, Spines: 2, Colony: 3, Plated: 4, Scarred: 5, Crest: 6, Crawling: 7 } as const;

/** Headgear, as the shader numbers it (`render/glsl/entity-soldier-heads.ts`). */
export const HEAD = { Shemagh: 0, Hood: 1, Headwrap: 2, Cap: 3, Helmet: 4, Visor: 5, FurHood: 6, Boonie: 7, Balaclava: 8, Peak: 9, Skull: 10 } as const;
/** What is worn over the torso (`render/glsl/entity-soldier-parts.ts`). */
export const TORSO = { Bandolier: 0, Hoodie: 1, ChestRig: 2, TanCarrier: 3, Carrier: 4, Heavy: 5, Parka: 6, LightRig: 7, Sneak: 8, Jacket: 9, Ribs: 10, Suit: 11 } as const;
/** On the back. */
export const PACK = { None: 0, Satchel: 1, Bedroll: 2, Assault: 3, Ruck: 4 } as const;
/** The cloth's pattern (tops, sleeves, trousers). */
export const CAMO = { None: 0, Tiger: 1, Woodland: 2, Snow: 3, Denim: 4, Hex: 5, Quilt: 6 } as const;

/** How thin a bare-bones body's limbs are drawn against a clothed one's (`BONE_THIN`). */
export const BONE_THIN = 0.46;

export interface SkinLook {
  /** Settings id (remembered in preferences): unique across every team. */
  readonly id: string;
  readonly name: string;
  /** A line for the settings menu. */
  readonly note: string;
  readonly head: number;
  readonly torso: number;
  readonly pack: number;
  /** Pattern on the top and sleeves, and on the trousers. */
  readonly camo: number;
  readonly legCamo: number;
  /** Sleeves rolled up (bare forearms). */
  readonly rolled: boolean;
  /** Knee pads. */
  readonly knees: boolean;
  /** The torso's half extents (m: chest out, across, up the spine); classic kits are `(0.17, 0.26, 0.28)`. */
  readonly torsoSize: Rgb;
  readonly cloth: Rgb;
  readonly pants: Rgb;
  readonly vest: Rgb;
  readonly strap: Rgb;
  readonly boot: Rgb;
  readonly glove: Rgb;
  readonly packColor: Rgb;
  readonly face: Rgb;
  readonly camoA: Rgb;
  readonly camoB: Rgb;
  readonly gear: Rgb;
  readonly neck: Rgb;
  /** Tailored fatigues, field equipment and team insignia on the animated joints. */
  readonly fieldKit?: boolean;
  /** Decay, shoulder growths and facial structure. Face and gear tint skin and growths. */
  readonly infection?: (typeof INFECTION)[keyof typeof INFECTION];
  readonly patch?: number;
  readonly soft?: boolean;
  readonly bones?: boolean;
  readonly bulk?: number;
}

/** One row of the character shader's skin palette. */
export interface PaletteRow {
  readonly look: { readonly id: string; readonly color: Rgb; readonly sleeve: number };
  readonly skin: SkinLook;
}

const FALLBACK_SKIN: SkinLook = {
  id: "default-neutral",
  name: "Default",
  note: "Engine fallback skin",
  head: HEAD.Cap,
  torso: TORSO.ChestRig,
  pack: PACK.None,
  camo: CAMO.None,
  legCamo: CAMO.None,
  rolled: false,
  knees: false,
  torsoSize: [0.17, 0.26, 0.28],
  cloth: [0.22, 0.24, 0.26],
  pants: [0.16, 0.17, 0.19],
  vest: [0.14, 0.15, 0.16],
  strap: [0.1, 0.1, 0.1],
  boot: [0.08, 0.08, 0.08],
  glove: [0.1, 0.1, 0.1],
  packColor: [0.14, 0.15, 0.16],
  face: [0.36, 0.21, 0.14],
  camoA: [0.18, 0.19, 0.2],
  camoB: [0.12, 0.13, 0.14],
  gear: [0.15, 0.16, 0.17],
  neck: [0.18, 0.19, 0.2],
};

const FALLBACK_ROWS: readonly PaletteRow[] = [{ look: { id: "default", color: [0.4, 0.4, 0.45], sleeve: 1 }, skin: FALLBACK_SKIN }];

let paletteProvider: (() => readonly PaletteRow[]) | null = null;

/** Register the active client/game palette row provider for character shaders. */
export function registerPaletteProvider(provider: () => readonly PaletteRow[]): void {
  paletteProvider = provider;
}

/** Return the currently registered skin palette rows (or a 1-row neutral fallback for headless/render-only tests). */
export function getPaletteRows(): readonly PaletteRow[] {
  const rows = paletteProvider?.();
  return rows && rows.length > 0 ? rows : FALLBACK_ROWS;
}
