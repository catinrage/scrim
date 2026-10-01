/**
 * The freeze grenade's look (P7a's recipe: a definition, a look, a model; Phase 5) and its kill-feed icon, and the
 * icons of the statuses it doses (client/looks/status-looks.ts lists them).
 *
 * - **Freeze grenade**: a cryo canister in the right hand (`grenade` hold), thrown as the grenades are, a solid knock
 *   when it bounces; an icy blue arc. Where it goes off it bursts with cold (`burst`, client/systems/cryo-fx.ts): a
 *   sharp white-blue flash, ice shards flung out glinting, crystals twinkling in the air and a ring of cold vapour
 *   rolling out low — and the frost area's look takes over (client/looks/area-looks.ts `frost`).
 *
 * APPEND ONLY.
 */
import type { BurstLook, GrenadeLook, IconDef, ItemLook } from "../types";

/** Thrown ones are drawn this much larger than life (the grenades' 1.62: they read from the camera's height). */
const THROWN_SCALE = 1.62;

/** The burst: a hard white-blue flash; ice flung out to a few metres; crystals hanging in the air; the vapour's ring. */
const BURST: BurstLook = {
  light: [3.2, 4.6, 7.5],
  reach: 9,
  time: 0.3,
  glow: [1.3, 1.9, 2.8],
  size: 1.6,
  shards: 34,
  ice: [0.62, 0.78, 0.92],
  speed: 6.5,
  crystals: 46,
  glint: [2.2, 2.9, 3.6],
  puffs: 30,
  vapour: [0.8, 0.9, 1.0],
  roll: 3.6,
  life: 2.6,
};

const FREEZE_GRENADE_LOOK: GrenadeLook = {
  scale: THROWN_SCALE,
  half: 0.11,
  radius: 0.05,
  shader: 2,
  arc: [0.6, 1.5, 2.8],
  trail: [0.21, 0.52, 0.98],
  ring: 0.45,
  burst: BURST,
};

export const CRYO_LOOKS: readonly ItemLook[] = [
  {
    id: "freeze-grenade",
    model: "freeze-grenade",
    hold: "grenade",
    reload: "none",
    fire: "throw",
    grenade: FREEZE_GRENADE_LOOK,
    sound: { draw: "grenade", bounce: "solid", burst: "frost" },
    icon: "freeze-grenade",
    short: "Freeze",
  },
];

/** Two decimals (the icons' paths). */
const n2 = (v: number): string => String(Math.round(v * 100) / 100);

/**
 * A six-armed snowflake at (cx, cy), `R` to its tips: a hexagon at its heart and six arms that only touch it, each
 * with a pair of branches leaning out — pieces that never overlap, as the icons' even-odd fill needs.
 */
export function snowflake(cx: number, cy: number, R: number): string {
  const h = R * 0.085;
  const r0 = R * 0.17;
  const b = R * 0.5;
  const bw = R * 0.14;
  const L = R * 0.3;
  const c = Math.cos(0.87);
  const s = Math.sin(0.87);
  const arm: readonly (readonly [number, number])[] = [
    [r0, -h],
    [b, -h],
    [b + L * c, -h - L * s],
    [b + bw + L * c, -h - L * s],
    [b + bw, -h],
    [R - 2 * h, -h],
    [R, 0],
    [R - 2 * h, h],
    [b + bw, h],
    [b + bw + L * c, h + L * s],
    [b + L * c, h + L * s],
    [b, h],
    [r0, h],
  ];
  const poly = (pts: readonly (readonly [number, number])[], turn: number): string => {
    const ct = Math.cos(turn);
    const st = Math.sin(turn);
    return `${pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${n2(cx + x * ct - y * st)} ${n2(cy + x * st + y * ct)}`).join("")}Z`;
  };
  const hex: [number, number][] = [];
  const corner = r0 / Math.cos(Math.PI / 6);
  for (let k = 0; k < 6; k++) hex.push([corner * Math.cos(Math.PI / 6 + (k * Math.PI) / 3), corner * Math.sin(Math.PI / 6 + (k * Math.PI) / 3)]);
  const parts = [poly(hex, 0)];
  for (let k = 0; k < 6; k++) parts.push(poly(arm, (k * Math.PI) / 3 + Math.PI / 2));
  return parts.join("");
}

/** Side-view silhouette in the kill feed's 64 × 20 frame, the business end to the right. */
export const CRYO_ICONS: readonly IconDef[] = [
  {
    // The canister on its side, fuze right: its body in three pieces (the gaps its bands), the shoulder, the vent ring,
    // the fuze, the spoon along its top and the ring; a snowflake bursting off its end.
    id: "freeze-grenade",
    path: [
      "M18.4 5.4H23.6V15.6H18.4Q17 15.6 17 14.2V6.8Q17 5.4 18.4 5.4Z",
      "M24.8 5.4H29.6V15.6H24.8Z",
      "M30.8 5.4H36.2V15.6H30.8Z",
      "M36.2 5.4L38.8 6.6V14.4L36.2 15.6Z",
      "M38.8 7H41.4V14H38.8Z",
      "M41.4 8.6H44.8V12.4H41.4Z",
      "M44.8 9.2L29.6 4.2L30 3.2L45.6 8.4Z",
      "M46.6 11.6A1.8 1.8 0 1 1 46.6 11.5Z",
      snowflake(56.6, 10, 5.3),
    ].join(""),
  },
];
