/**
 * The launchers' looks and kill-feed icons (Phase 5): the RPG-7 and the M32
 * MGL. The launchers themselves are sim/content/arsenal/launchers.ts; their
 * models, and the models of what they fire, are launchers-models.ts. APPEND
 * ONLY.
 *
 * A launcher's Fire is the `projectile` fire style: its look's `launcher` says
 * how the round leaves (client/systems/effects-launchers.ts on the sim's
 * `launch` and `backblast`; audio/synth-launchers.ts). The RPG throws a long
 * tongue of flame and a big warm light out of its mouth and a backblast of
 * dust, a jet of gas and flame out of its back (the cloud it leaves is smoke in
 * the sim: sim/projectiles/trail.ts); its warhead leaves the mouth
 * (`showsLoad`) until the reload fetches the next one from the back and pushes
 * it in (the `muzzle` reload style), the hammer cocked last. The M32 thumps:
 * a short orange flash, a puff of grey smoke; its cylinder is loaded a round at
 * a time (the shell style: SHELL_TILT and the off hand on its back face).
 *
 * What they fire (PROJECTILE_LOOKS: looks/index.ts): the PG-7V rocket — its
 * fins spring out a moment after it leaves, it spins slowly, its motor's flame,
 * light and a wisp of smoke at the nozzle (its trail is smoke in the sim, drawn
 * as a smoke grenade's cloud is), a blast a third bigger than an HE's —, and the 40 mm round — a faint warm trail and a
 * blast smaller than an HE's.
 */
import type { IconDef, ItemLook, ProjectileLook } from "../types";

/** Icon shapes (the kill feed's 64 × 20 frame, filled even-odd: a shape inside another is a hole in it). */
const n = (v: number): number => Math.round(v * 100) / 100;
const R = (x: number, y: number, w: number, h: number): string => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;

// -------------------------------------------------------------------- looks

export const RPG7_LOOK: ItemLook = {
  id: "rpg7",
  model: "rpg7",
  hold: "rifle",
  // On the shoulder: the tube sits higher than a rifle's bore, and a little further forward.
  holdOffset: { forward: 0.02, up: 0.1 },
  reload: "muzzle",
  fire: "projectile",
  launcher: { flash: 0.62, stretch: 1.3, light: 3.2, reach: 12, kick: 0.22, shake: 0.4, smoke: 9, backblast: { dust: 40, smoke: 44, flame: 12, light: 2.6 } },
  showsLoad: true,
  sound: { draw: "rifle", reload: { light: 0.85, bolt: "slide" }, clatter: 1.4, load: "rocket", launch: "rocket" },
  icon: "rpg7",
};

export const M32_LOOK: ItemLook = {
  id: "m32",
  model: "m32",
  hold: "rifle",
  holdOffset: { forward: 0.01, up: 0.015 },
  reload: "shell-tube",
  fire: "projectile",
  launcher: { flash: 0.3, stretch: 0.8, light: 1.3, reach: 6, kick: 0.16, shake: 0.13, smoke: 7 },
  sound: { draw: "rifle", reload: { light: 1, bolt: "cylinder" }, clatter: 1.25, load: "cylinder", launch: "thump" },
  icon: "m32",
};

export const LAUNCHERS_LOOKS: readonly ItemLook[] = [RPG7_LOOK, M32_LOOK];

// ---------------------------------------------------------- what they fire

export const RPG_ROCKET_LOOK: ProjectileLook = {
  id: "rpg-rocket",
  model: "rpg-rocket",
  // Its fins spring out once it is clear of the tube.
  folded: { model: "rpg-rocket-folded", until: 0.045 },
  scale: 1.25,
  spin: 16,
  motor: {
    flame: [7, 3.4, 1.1],
    flameLife: 0.07,
    light: [2.2, 1.2, 0.5],
    lightRadius: 7,
    // Its trail is smoke in the sim (its projectile's `trail`: the smoke grenade's puffs draw it, client/systems/
    // effects-clouds.ts); here only the first wisp at the nozzle, gone in half a second as the sim's puffs swell.
    smoke: { color: [0.64, 0.62, 0.59], every: 0.2, size: 0.16, sizeEnd: 0.55, life: 0.45, alpha: 0.42, rise: 0.1, drift: 1 },
    // Once the motor is spent its tracer's glow burns on (`trail`), and no smoke.
    coast: 0,
  },
  trail: { color: [3.4, 1.7, 0.55], size: 0.07, life: 0.1 },
  blast: { size: 1.3, light: 1.45, burning: 6 },
};

export const ROUND_40MM_LOOK: ProjectileLook = {
  id: "40mm-he",
  model: "40mm-round",
  scale: 4,
  spin: 55,
  trail: { color: [0.75, 0.62, 0.45], size: 0.04, life: 0.3 },
  // A faint grey wake behind it, so the arc reads by day.
  wake: { color: [0.72, 0.7, 0.66], every: 0.22, size: 0.07, sizeEnd: 0.42, life: 1.3, alpha: 0.42, rise: 0.05, drift: 1 },
  blast: { size: 0.72, light: 0.75, burning: 1 },
};

export const LAUNCHERS_PROJECTILE_LOOKS: readonly ProjectileLook[] = [RPG_ROCKET_LOOK, ROUND_40MM_LOOK];

// -------------------------------------------------------------------- icons

export const LAUNCHERS_ICONS: readonly IconDef[] = [
  {
    // The venturi's bell, the tube between its two heat shields, the grips, the optic on top, and the PG-7V's
    // arrowhead out of its mouth.
    id: "rpg7",
    path: [
      "M1 5L8 7.8V10.2L1 13Z",
      R(8, 7.8, 4, 2.4),
      R(12, 6.6, 12, 4.8),
      R(24, 7.8, 4, 2.4),
      R(28, 6.6, 11, 4.8),
      R(39, 7.8, 5, 2.4),
      "M44 7.8L47 5.2H50.4L62.6 8.4V9.6L50.4 12.8H47L44 10.2Z",
      "M24.4 10.2H27.6L26.2 17.2H22.8Z",
      "M33.2 11.4H36L35.2 16.6H32.4Z",
      R(16.5, 3.2, 3, 2.2),
      R(19.5, 2.8, 9.5, 3),
      R(22, 5.8, 2.4, 0.8),
      R(40.2, 5.6, 0.9, 2.2),
    ].join(""),
  },
  {
    // The telescoping stock, the frame and grip, the fat cylinder (its flutes cut through it), the sight on top,
    // the railed handguard, its foregrip, and the short fat barrel.
    id: "m32",
    path: [
      "M1 5.8H9.5L10.4 7.2V11.2L3 13.6H1Z",
      R(10.4, 7.4, 5.6, 2.2),
      R(16, 6.4, 4, 6.2),
      "M16.6 12.6H20L18.6 18.2H15.2Z",
      "M21.2 3.6H33.2Q34.2 3.6 34.2 4.6V14Q34.2 15 33.2 15H21.2Q20.2 15 20.2 14V4.6Q20.2 3.6 21.2 3.6Z",
      R(21.6, 6, 11.2, 0.9),
      R(21.6, 8.9, 11.2, 0.9),
      R(21.6, 11.8, 11.2, 0.9),
      R(22.5, 0.8, 8.5, 2.8),
      R(34.2, 4.8, 2.2, 8.6),
      R(36.4, 5.6, 17.6, 5.2),
      "M43.4 10.8H46.8L46.2 16.8H42.8Z",
      R(54, 6.1, 7.4, 4.2),
    ].join(""),
  },
];
