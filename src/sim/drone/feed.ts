/**
 * A drone's camera modes (a look only: the pilot's feed, client/systems/drone-view.ts): off, night vision (`nv`) or
 * thermal (`thermal`). The eyes' key (N) cycles them while it is flown (sim/drone/fly.ts); they go off when nobody
 * flies it (sim/drone/flight.ts).
 */
import type { DroneEntity } from "./types";

/** The feed's camera modes, in the order N cycles them. */
export const FEED_MODES = ["off", "nv", "thermal"] as const;
export type FeedMode = (typeof FEED_MODES)[number];

/** The mode `e`'s feed is in now. */
export const feedMode = (e: Readonly<Pick<DroneEntity, "nv" | "thermal">>): FeedMode => (e.thermal ? "thermal" : e.nv ? "nv" : "off");

/** Put `e`'s feed in `mode`. */
export function setFeedMode(e: Pick<DroneEntity, "nv" | "thermal">, mode: FeedMode): void {
  e.nv = mode === "nv";
  e.thermal = mode === "thermal";
}

/** The mode after `e`'s in the cycle (thermal wraps round to off). */
export const nextFeedMode = (e: Readonly<Pick<DroneEntity, "nv" | "thermal">>): FeedMode => FEED_MODES[(FEED_MODES.indexOf(feedMode(e)) + 1) % FEED_MODES.length]!;
