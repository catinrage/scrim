/**
 * How each kind of ping (PINGS, sim/pings.ts) looks and sounds: its label, its colour — on the marker in the world,
 * the wheel and the radar —, the rings it sends across the floor (HDR glow), its icon (one SVG path in a 24 × 24 box,
 * filled even-odd, drawn by the marker, the wheel and the radar alike) and its chime (audio/synth-ping.ts). Data only;
 * a kind without a look shows the plain ping's.
 */
import type { RGB } from "../../core/math";

export interface PingSound {
  /** The notes (Hz), one after another `gap` s apart, on this wave. */
  readonly notes: readonly number[];
  readonly gap: number;
  readonly wave: OscillatorType;
}

export interface PingLook {
  readonly label: string;
  /** Said instead while what it rides is out of sight (an enemy last seen there). */
  readonly lost?: string;
  /** CSS colour. */
  readonly color: string;
  /** The rings on the floor (HDR linear RGB, additive). */
  readonly glow: RGB;
  readonly icon: string;
  readonly sound: PingSound;
}

/** Icons, 24 × 24, even-odd. */
const ICON = {
  /** A ring round a dot: a spot. */
  spot: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zm0 3a6 6 0 1 1 0 12a6 6 0 1 1 0-12zm0 3.6a2.4 2.4 0 1 0 0 4.8a2.4 2.4 0 1 0 0-4.8z",
  /** A sight's ring and ticks: an enemy. */
  enemy: "M11 1.5h2v4.2h-2zM11 18.3h2v4.2h-2zM1.5 11h4.2v2H1.5zM18.3 11h4.2v2h-4.2zM12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12zm0 2.3a3.7 3.7 0 1 1 0 7.4a3.7 3.7 0 1 1 0-7.4zm0 2.2a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z",
  /** Two chevrons down onto the spot: go here. */
  go: "M4.5 3.5l7.5 6 7.5-6v3.6l-7.5 6-7.5-6zM4.5 10.9l7.5 6 7.5-6v3.6l-7.5 6-7.5-6z",
  /** A warning triangle with its bang cut out: danger. */
  danger: "M12 2.2l10.6 19H1.4zM10.9 8.6h2.2v6.6h-2.2zM10.9 16.6h2.2v2.2h-2.2z",
  /** A shield, its right half hollow: defend. */
  defend: "M12 2l8.5 3.2v6.1c0 5.3-3.6 9.4-8.5 10.9-4.9-1.5-8.5-5.6-8.5-10.9V5.2zM12 5v14.6c3.3-1.3 5.6-4.4 5.6-8.3V7.1z",
  /** A bold cross: need help. */
  help: "M9.4 2.5h5.2v6.9h6.9v5.2h-6.9v6.9H9.4v-6.9H2.5V9.4h6.9z",
  /** A crate with its lid and a handle cut out: an item. */
  item: "M3 4h18v3.6H3zM4.2 8.8h15.6v11.2H4.2zM9.6 11.2h4.8v2H9.6z",
} as const;

/** The plain ping: warm white, a single soft chime. */
const SPOT: PingLook = { label: "Ping", color: "#fff1dc", glow: [0.85, 0.75, 0.6], icon: ICON.spot, sound: { notes: [1318], gap: 0, wave: "sine" } };
const ENEMY_SOUND: PingSound = { notes: [1568, 1175], gap: 0.085, wave: "triangle" };

export const PING_LOOKS: Readonly<Record<string, PingLook>> = {
  spot: SPOT,
  enemy: { label: "Enemy here", color: "#ff4655", glow: [1.5, 0.1, 0.12], icon: ICON.enemy, sound: ENEMY_SOUND },
  go: { label: "Go here", color: "#57a6ff", glow: [0.12, 0.45, 1.6], icon: ICON.go, sound: { notes: [988, 1318], gap: 0.1, wave: "sine" } },
  danger: { label: "Danger", color: "#ff9330", glow: [1.6, 0.5, 0.06], icon: ICON.danger, sound: { notes: [1047, 1047, 1047], gap: 0.075, wave: "triangle" } },
  defend: { label: "Defend here", color: "#58d68d", glow: [0.18, 1.1, 0.38], icon: ICON.defend, sound: { notes: [659, 880], gap: 0.12, wave: "sine" } },
  help: { label: "Need help", color: "#ffd23f", glow: [1.4, 0.95, 0.12], icon: ICON.help, sound: { notes: [784, 988, 1175], gap: 0.08, wave: "sine" } },
  spotted: { label: "Enemy spotted", lost: "Last seen", color: "#ff4655", glow: [1.5, 0.1, 0.12], icon: ICON.enemy, sound: ENEMY_SOUND },
  item: { label: "Item here", color: "#5fe3d3", glow: [0.15, 1.0, 0.85], icon: ICON.item, sound: { notes: [1760, 2637], gap: 0.05, wave: "sine" } },
};

/** The look of a kind (the plain ping's for one without). */
export const pingLookOf = (kind: string): PingLook => PING_LOOKS[kind] ?? SPOT;

/** "Too many pings": a soft, low double blip, in the head. */
export const REFUSED_SOUND: PingSound = { notes: [392, 330], gap: 0.07, wave: "sine" };

/** An icon as inline SVG, filled with the current colour. */
export const pingIconSvg = (icon: string, className = "ping-icon"): string =>
  `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" fill-rule="evenodd"><path d="${icon}"/></svg>`;
