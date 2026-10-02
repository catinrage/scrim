/**
 * Arcana, batch 2 — elements: the icons (the kill feed's 64 × 20 frame, side on, the business end to the right; the
 * glyphs fill even-odd, so a shape drawn inside another is cut out of it and pieces side by side never overlap).
 */
import { snowflake } from "../cryo/looks";
import type { IconDef } from "../types";

const circle = (cx: number, cy: number, r: number): string => `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`;
const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;
const n2 = (v: number): string => String(Math.round(v * 100) / 100);

/** A drop of water `h` tall centred at (cx, cy), its point up. */
function drop(cx: number, cy: number, h: number): string {
  const w = h * 0.36;
  const top = cy - h / 2;
  const bot = cy + h / 2;
  const mid = top + h * 0.68;
  return [
    `M${n2(cx)} ${n2(top)}`,
    `C${n2(cx + w * 0.35)} ${n2(top + h * 0.3)} ${n2(cx + w)} ${n2(top + h * 0.46)} ${n2(cx + w)} ${n2(mid)}`,
    `C${n2(cx + w)} ${n2(bot - h * 0.08)} ${n2(cx + w * 0.55)} ${n2(bot)} ${n2(cx)} ${n2(bot)}`,
    `C${n2(cx - w * 0.55)} ${n2(bot)} ${n2(cx - w)} ${n2(bot - h * 0.08)} ${n2(cx - w)} ${n2(mid)}`,
    `C${n2(cx - w)} ${n2(top + h * 0.46)} ${n2(cx - w * 0.35)} ${n2(top + h * 0.3)} ${n2(cx)} ${n2(top)}Z`,
  ].join("");
}

/** A band of waves `t` thick from x0 to x1, its crests `amp` over its middle line at y, in `waves` waves. */
function waveBand(x0: number, x1: number, y: number, t: number, amp: number, waves: number): string {
  const step = (x1 - x0) / (waves * 2);
  let d = `M${n2(x0)} ${n2(y - t / 2)}`;
  for (let i = 0; i < waves * 2; i++) d += `Q${n2(x0 + step * (i + 0.5))} ${n2(y - t / 2 + (i % 2 === 0 ? -amp : amp))} ${n2(x0 + step * (i + 1))} ${n2(y - t / 2)}`;
  d += `V${n2(y + t / 2)}`;
  for (let i = waves * 2 - 1; i >= 0; i--) d += `Q${n2(x0 + step * (i + 0.5))} ${n2(y + t / 2 + (i % 2 === 0 ? -amp : amp))} ${n2(x0 + step * i)} ${n2(y + t / 2)}`;
  return `${d}Z`;
}

/** A fan opened upward from its pivot at (cx, cy): `pleats` wedges of leaf from `r0` to `r1`, `open` rad either side of straight up, a gap between two. */
function fanLeaf(cx: number, cy: number, r0: number, r1: number, open: number, pleats: number): string {
  const at = (a: number, r: number): string => `${n2(cx + Math.sin(a) * r)} ${n2(cy - Math.cos(a) * r)}`;
  const step = (2 * open) / pleats;
  const gap = 0.035;
  let d = "";
  for (let i = 0; i < pleats; i++) {
    const a0 = -open + i * step + gap;
    const a1 = -open + (i + 1) * step - gap;
    d += `M${at(a0, r0)}L${at(a0, r1)}L${at(a1, r1)}L${at(a1, r0)}Z`;
  }
  return d;
}

export const ELEMENTS_ICONS: readonly IconDef[] = [
  {
    // The flask on its side, neck right: its bulb with a flake of rime cut out of it, the neck in two lengths either
    // side of its collar, the lip, the cork — and shards of ice springing from where it breaks.
    id: "rime-flask",
    path: [
      circle(20, 10, 7.6),
      snowflake(20, 10, 5),
      R(27.9, 7.9, 2.3, 4.2),
      R(30.6, 6.9, 2.4, 6.2),
      R(33.4, 7.9, 6.2, 4.2),
      R(40, 6.7, 2, 6.6),
      "M42.4 8.3L46.6 7.7V12.3L42.4 11.7Z",
      "M49 10L53.2 8.5L61.6 10L53.2 11.5Z",
      "M49.6 7.2L51.4 4.4L57.2 2.2L53.4 6.4Z",
      "M49.6 12.8L53.4 13.6L57.2 17.8L51.4 15.6Z",
    ].join(""),
  },
  {
    // The orb, its neck right: the float with the sea's waves cut out of it, the neck and its carrying loop — and the
    // drops it bursts into.
    id: "tide-orb",
    path: [
      circle(20.5, 10, 8.4),
      waveBand(14.4, 26.6, 8.2, 1.5, 1.5, 2),
      waveBand(14.9, 26.1, 12.2, 1.5, 1.5, 2),
      R(29.4, 8.2, 2.4, 3.6),
      circle(34.4, 10, 2.5),
      circle(34.4, 10, 1.2),
      drop(42.2, 6, 6.4),
      drop(48.6, 12.2, 8.2),
      drop(55.4, 6.4, 5.4),
      drop(58.8, 14, 4),
    ].join(""),
  },
  {
    // The staff, its head right: the shoe on its foot, the shaft in two lengths either side of the grip, the coil's
    // three turns, the claw's two prongs round the storm — and a bolt leaving it.
    id: "stormcaller-staff",
    path: [
      R(2.4, 8.7, 2.2, 2.6),
      R(5, 9.2, 13.6, 1.6),
      R(19, 8.5, 9, 3),
      R(28.4, 9.2, 10.6, 1.6),
      [39.6, 41.8, 44].map((x) => R(x, 8.3, 1.4, 3.4)).join(""),
      "M46 8.4L49 2.8L54.6 2L55.2 3.6L50.2 4.4L48 9Z",
      "M46 11.6L48 11L50.2 15.6L55.2 16.4L54.6 18L49 17.2Z",
      circle(52.6, 10, 3.5),
      "M58 5.4L62 5.4L60 9.2L62.6 9.2L57.4 15.4L58.8 11L56.8 11Z",
    ].join(""),
  },
  {
    // The fan open, its pivot down: seven pleats of its leaf, the rivet — and the wind it drives off, three streams.
    id: "gale-fan",
    path: [fanLeaf(17, 18, 4.6, 16, 1.15, 7), circle(17, 18, 1.7), waveBand(35, 61, 5.4, 1.4, 1.3, 2), waveBand(32, 54, 10, 1.4, 1.3, 2), waveBand(36, 60, 14.6, 1.4, 1.3, 2)].join(""),
  },
  {
    // Soaked (a status: the frame's middle square): a drop over a run of waves.
    id: "status-soaked",
    path: [drop(32, 6.6, 11), waveBand(23, 41, 14.6, 1.5, 1.4, 2), waveBand(23, 41, 17.8, 1.5, 1.4, 2)].join(""),
  },
];
