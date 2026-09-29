/**
 * The one CS2-to-game conversion every family of the Phase 3 arsenal uses
 * (docs/ROADMAP.md, the lead's decision): a gun's run speed from CS2's units
 * per second, and its falloff per 10 m from CS2's range modifier. The rifles'
 * scale: CS2's M4A4 is the Carbine (225 u/s → 4.7 m/s, 0.97 → 0.96).
 */

/** Run speed (m/s) from CS2's (units/s): the knife's 250 is 5.0, a pistol's 240 is 4.88, the Carbine's 225 is 4.7 — 0.012 m/s a unit. */
export const speed = (units: number): number => Math.round((5 - 0.012 * (250 - units)) * 100) / 100;

/** Falloff per 10 m from CS2's range modifier per 500 units, at this game's scale: r^1.34 (the Carbine: 0.97 → 0.96). */
export const falloff = (rangeModifier: number): number => Math.round(Math.pow(rangeModifier, 1.34) * 1000) / 1000;
