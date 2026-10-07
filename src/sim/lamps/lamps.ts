/**
 * Lamps as sim state (docs/plan M14: "lamps become sim state, read by the dark rule and by the renderer").
 *
 * A lamp is a map prop that carries a light (PROP_INFO.light: a lantern, a floodlight, a street lamp, a bulkhead). The map says
 * where each hangs and which circuit it is on (`PropPlacement.circuit`); the state says whether it burns:
 * `state.lamps`, one number per lamp in the map's order (`mapLamps`), 0 lit, else LAMP bits — `Off`, its switch is
 * off; `Cut`, its power is cut at a fuse box. A lamp burns only with neither. Plain numbers: hashed, snapshotted,
 * the same on every machine.
 *
 * Who reads it: the dark rule (sim/dark-sight.ts: a lamp that is off lights nobody, so bots and the fog of war lose
 * what stood in its pool) and the client's map lights and props (the pool goes, the bulb goes dark). Who writes it:
 * the switches (sim/lamps/switch.ts), through `setLamps`, which says so with a `lamp` event.
 */
import * as smath from "../../core/smath";
import type { SimContext, SimRead } from "../context";
import type { GameMap } from "../game-map";
import { BULKHEAD_OUT, PROP_INFO, STREET_ARM } from "../map-types";
import type { SimState } from "../state";
import { lampCone, type LampCone } from "./cone";

/** Why a lamp is dark (bits of its number in `state.lamps`; 0: it burns). */
export const LAMP = {
  /** Its switch is off. */
  Off: 1,
  /** Its power is cut (a fuse box): dark whatever its switch says, until the power is back. */
  Cut: 2,
} as const;
export type LampBit = (typeof LAMP)[keyof typeof LAMP];

/** A floodlight's head: this far (m) out from its pole along its aim (client/systems/map-lights.ts places its light there). */
export const FLOOD_HEAD = 0.35;
/**
 * A floodlight's cone (sim/lamps/cone.ts; client/systems/map-lights.ts draws the same): pitched down from its pole's
 * top toward the ground it covers, its core 40° either side of its aim and its soft edge 75° — a body is lit in it
 * out to about 60° (DARK_SIGHT.coneLit), where the old hard cone ended (62.5°).
 */
export const FLOOD_CONE = { inner: (40 * Math.PI) / 180, outer: (75 * Math.PI) / 180, pitch: 0.35 } as const;
/** A circuit name that means every lamp of the map (also: no name at all). */
export const EVERY_LAMP = "*";

/** A lamp on the map: which prop it is, where its light hangs, how far it shines, a floodlight's aim, its circuit. */
export interface MapLamp {
  /** Its prop's id (`PropPlacement.id`: its index in the map's props). */
  readonly prop: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Its light's radius (m), as the client draws it. */
  readonly radius: number;
  /** A floodlight's cone (its aim, pitch and angles: FLOOD_CONE), or null: it shines all round. */
  readonly cone: LampCone | null;
  /** The circuit it is on ("": none). */
  readonly circuit: string;
}

interface LampIndex {
  readonly lamps: readonly MapLamp[];
  /** Prop id → lamp index (-1: that prop is no lamp). */
  readonly ofProp: Int32Array;
  /** Circuit list → the lamps on it (kept as asked: "yard,office"). */
  readonly byCircuit: Map<string, readonly number[]>;
}

/** Each map's lamps, found once (the props never move). */
const INDEX = new WeakMap<GameMap, LampIndex>();

function indexOf(map: GameMap): LampIndex {
  let index = INDEX.get(map);
  if (index) return index;
  const lamps: MapLamp[] = [];
  const ofProp = new Int32Array(map.data.props.length).fill(-1);
  for (const p of map.data.props) {
    const light = PROP_INFO[p.kind].light;
    if (!light) continue;
    const street = p.kind === "streetlight";
    const flood = p.kind === "floodlight";
    // Where the light hangs: a street lamp at its arm's end, a floodlight's head out from its pole (whose stem would
    // stop every line from the pole's centre), a bulkhead's out from its wall — as client/systems/map-lights.ts
    // places them.
    const arm = street ? STREET_ARM * p.scale : flood ? FLOOD_HEAD : p.kind === "bulkhead" ? BULKHEAD_OUT : 0;
    ofProp[p.id] = lamps.length;
    lamps.push({
      prop: p.id,
      x: p.x + smath.cos(p.rot) * arm,
      y: p.y + smath.sin(p.rot) * arm,
      z: light.height * (street ? p.scale : 1),
      radius: light.radius * Math.max(p.scale, 0.8),
      cone: flood ? lampCone(p.rot, FLOOD_CONE.pitch, FLOOD_CONE.inner, FLOOD_CONE.outer) : null,
      circuit: p.circuit ?? "",
    });
  }
  index = { lamps, ofProp, byCircuit: new Map() };
  INDEX.set(map, index);
  return index;
}

/** The map's lamps, in the order `state.lamps` holds them (the props' order). */
export const mapLamps = (map: GameMap): readonly MapLamp[] => indexOf(map).lamps;

/** Which lamp prop `id` is (its index in `mapLamps` and `state.lamps`), or -1: no lamp. */
export const lampOfProp = (map: GameMap, id: number): number => indexOf(map).ofProp[id] ?? -1;

/**
 * The lamps on `circuits` — a circuit's name, or several with commas between ("yard,office") —, by index, ascending;
 * every lamp of the map for none or EVERY_LAMP.
 */
export function lampsOn(map: GameMap, circuits: string): readonly number[] {
  const index = indexOf(map);
  let found = index.byCircuit.get(circuits);
  if (found) return found;
  const names = circuits
    .split(",")
    .map((n) => n.trim())
    .filter((n) => n !== "");
  const every = names.length === 0 || names.includes(EVERY_LAMP);
  const out: number[] = [];
  index.lamps.forEach((l, i) => {
    if (every || (l.circuit !== "" && names.includes(l.circuit))) out.push(i);
  });
  found = out;
  index.byCircuit.set(circuits, found);
  return found;
}

/** Every lamp of the map lit: the state's lamps as a fresh sim, or a reset, starts with them. */
export function resetLamps(ctx: Pick<SimContext, "state" | "map">): void {
  ctx.state.lamps = mapLamps(ctx.map).map(() => 0);
}

/** Does lamp `i` burn (neither switched off nor cut)? A state from before lamps were state has them all burning. */
export const lampLit = (state: Readonly<Pick<SimState, "lamps">>, i: number): boolean => (state.lamps?.[i] ?? 0) === 0;

/** Does the lamp that is prop `id` burn? (A prop that is no lamp: false.) */
export function propLit(ctx: Pick<SimRead, "state" | "map">, id: number): boolean {
  const i = lampOfProp(ctx.map, id);
  return i >= 0 && lampLit(ctx.state, i);
}

/** Is `bit` set on every one of `lamps` (they are all off by it)? None at all: false. */
export function allDark(state: Readonly<Pick<SimState, "lamps">>, lamps: readonly number[], bit: LampBit): boolean {
  if (lamps.length === 0) return false;
  for (const i of lamps) if (((state.lamps[i] ?? 0) & bit) === 0) return false;
  return true;
}

/** Set (`dark`) or clear `bit` on each of `lamps`; how many changed whether they burn. */
export function setLamps(ctx: Pick<SimContext, "state">, lamps: readonly number[], bit: LampBit, dark: boolean): number {
  const state = ctx.state.lamps;
  let changed = 0;
  for (const i of lamps) {
    const was = state[i] ?? 0;
    const now = dark ? was | bit : was & ~bit;
    if ((was === 0) !== (now === 0)) changed++;
    state[i] = now;
  }
  return changed;
}
