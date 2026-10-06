/**
 * Beacon's markers (the pings' own marks: ui/ping-model.ts `PingMark`, in the list the pings system hands both the
 * world's markers and the radar — client/systems/pings.ts): the light that burns, and the spot announced next — where
 * the light rises — for everyone (where the light is, and where it goes, are everyone's). The same tag over each, held
 * at the screen's edge toward it with its arrow when it is off the screen, the same dot on the radar; and still
 * (`pulse` false): nothing on the floor round it, no ring pulsing on the radar — the light's own pool is the ring.
 * The light's own mark stands back while the eye is near it (NEAR m): the lantern is in plain view, and the fight
 * round it wants the screen.
 */
import { spotName } from "../looks/mode-hud-beacon";
import { spotOf } from "../../sim/beacon/map";
import { beaconOf, moveIn, nextIn } from "../../sim/beacon/state";
import { MATCH } from "../../sim/teams/match";
import type { SimView } from "../../sim/view";
import type { PingMark } from "../../ui/ping-model";
import { clockText } from "../../ui/mode-hud";

/** Marks of the light take ids no ping has (and none the bomb's take). */
const MARK_ID = -2_000_000;

/** Within this (m) of the light, its mark stands back. */
const NEAR = 12;

/** Colours (CSS): the light's warm gold, the next spot's dimmer amber. */
const COLOR = { lit: "#ffc95c", next: "#c9925a" } as const;

/** A lantern, in 24 × 24 (even-odd): its ring, cap, globe (the window cut out of it) and base. */
const ICON = "M10.2 1.8h3.6v1.6h-3.6zM8.2 4.4h7.6v1.8H8.2zM8.6 7.2h6.8v9.6H8.6zM10.6 9.2h2.8v5.6h-2.8zM7 17.8h10v2H7zM11.2 20.4h1.6v2h-1.6z";

function mark(id: number, kind: string, x: number, y: number, label: string, color: string, from: { readonly x: number; readonly y: number }): PingMark {
  return { id, kind, x, y, label, color, icon: ICON, rides: false, item: null, dist: Math.hypot(x - from.x, y - from.y), age: 0, fade: 1, mine: false, pulse: false };
}

/** The marks of the light as the local eye at `from` knows it, at sim time `now`: none outside a match of Beacon. */
export function beaconMarks(sim: SimView, from: { readonly x: number; readonly y: number }, now: number): PingMark[] {
  const st = beaconOf(sim.state);
  if (!st || st.phase !== MATCH.Play) return [];
  const out: PingMark[] = [];
  const map = sim.map.data;
  const lit = spotOf(map, st.spot);
  if (lit && Math.hypot(lit.x - from.x, lit.y - from.y) > NEAR) out.push(mark(MARK_ID - lit.index, "beacon", lit.x, lit.y, `${spotName(map, lit.index)} · ${clockText(moveIn(now, st))}`, COLOR.lit, from));
  const next = spotOf(map, st.next);
  if (next) out.push(mark(MARK_ID - 100 - next.index, "beacon-next", next.x, next.y, lit ? `Next · ${spotName(map, next.index)}` : `Rises · ${clockText(nextIn(now, st))}`, COLOR.next, from));
  return out;
}
