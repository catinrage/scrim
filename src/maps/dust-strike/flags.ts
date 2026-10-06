/**
 * What Dust Strike marks out for Capture the Flag (sim/ctf/map.ts): a base in each side's yard, by the yard's way out
 * and a few metres off its spawns (one who takes the flag runs out without passing those who come back) — the
 * defenders' (group 1) in the south-east corner of the northern yard, by the passage south; the attackers' (group 0)
 * in the north-west corner of the southern yard, by the streets north —, 45 m apart as the crow flies, longer by the
 * lanes, the middle and the tunnels. Nothing is spawned for a base: the mode puts each flag on its stand.
 */
import type { MapBuilder } from "../builder";

/** The two flags' stands (tile centres on open floor). */
export const FLAG_STANDS = { north: { x: 48.5, y: 12.5 }, south: { x: 26.5, y: 57.5 } } as const;

export function flags(b: MapBuilder): void {
  b.entity("flag", FLAG_STANDS.north.x, FLAG_STANDS.north.y, Math.PI / 2, { team: 1 });
  b.entity("flag", FLAG_STANDS.south.x, FLAG_STANDS.south.y, -Math.PI / 2, { team: 0 });
}
