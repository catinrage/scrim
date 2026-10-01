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
    // Soaked (a status: the frame's middle square): a drop over a run of waves.
    id: "status-soaked",
    path: [drop(32, 6.6, 11), waveBand(23, 41, 14.6, 1.5, 1.4, 2), waveBand(23, 41, 17.8, 1.5, 1.4, 2)].join(""),
  },
];
