/**
 * Beacon on the client (sim/beacon/): the light's own instruments under the mode bar — the two bars toward the limit,
 * the ring's chip, the move line, "In the light" while the player stands in it (ui/beacon-hud.ts over
 * ui/beacon-model.ts) — and the light's news in the middle of the screen for a moment: the next spot told, the ring
 * taken or lost, contested, sudden death (from the `beacon` event, as the local player's side reads it).
 *
 * A callout is not said twice within CALM s, and a ring that changes hands back and forth at its edge (a body stepping
 * in and out) is taken once: the same side's "taken" again within FLAP s says nothing. The light itself, its markers
 * and its sound are the renderer's (client/renderers/beacon.ts), the pings' (client/beacon/marks.ts) and the audio's
 * (audio/cues-beacon.ts, audio/beacon-loops.ts).
 *
 * Nothing in another mode: no match of Beacon, no instruments.
 *
 * Registers `__scrim.ext.beacon` (the shot harness): `state()` — what the panel shows and the last callout.
 */
import { beaconOf } from "../../../sim/beacon/state";
import { matchOver } from "../../../sim/teams/match";
import { ownSoldier } from "../../../sim/view";
import { BeaconHud } from "../../../ui/beacon-hud";
import { beaconCallout, beaconPanel, type BeaconCallout, type BeaconPanel } from "../../../ui/beacon-model";
import { registerDebug } from "../../debug-ext";
import { matchLayer } from "../../match-layer";
import type { ClientSystem } from "../../system";

/** A callout is not said again within this (real s); a side's "taken" again within FLAP s is the ring flickering at its edge. */
const CALM = 2;
const FLAP = 3;

export function beaconSystem(): ClientSystem {
  let hud: BeaconHud | null = null;
  let panel: BeaconPanel | null = null;
  let dt = 0;
  /** Real seconds since the system began (the callouts' clock). */
  let clock = 0;
  const said = new Map<string, number>();
  const taken = new Map<number, number>();
  /** The team that held the ring before the latest change of hands (−1: none). */
  let holder = -1;

  const forget = (): void => {
    said.clear();
    taken.clear();
    holder = -1;
  };

  return {
    name: "beacon",
    attach(ctx) {
      const root = matchLayer();
      if (root) hud = new BeaconHud(root);
      const offs = [
        ctx.sim.events.on("beacon", (e) => {
          const st = beaconOf(ctx.sim.state);
          if (!st) return;
          const was = holder;
          if (e.what === "taken") holder = e.team;
          else if (e.what === "out") holder = -1;
          if (e.what === "taken") {
            const last = taken.get(e.team) ?? Number.NEGATIVE_INFINITY;
            taken.set(e.team, clock);
            if (clock - last < FLAP) return;
          }
          const me = ownSoldier(ctx.sim, ctx.localId);
          const c: BeaconCallout | null = beaconCallout(e, me?.team ?? -1, was, ctx.sim.map.data);
          if (!c || clock - (said.get(c.title) ?? Number.NEGATIVE_INFINITY) < CALM) return;
          said.set(c.title, clock);
          hud?.say(c);
        }),
        ctx.sim.events.on("reset", forget),
        ctx.sim.events.on("roundReset", forget),
      ];
      registerDebug("beacon", {
        /** What the panel shows now, and the last callout said. */
        state: () => ({ panel, callout: hud?.last ?? null }),
      });
      return () => offs.forEach((off) => off());
    },
    update(ctx, frame) {
      dt = frame.realDt;
      clock += frame.realDt;
      const st = beaconOf(ctx.sim.state);
      // (At the match's end its banner says it all: the instruments step aside.)
      panel = st && !matchOver(st) ? beaconPanel(ctx.sim.state, ctx.localId, ctx.sim.map.data) : null;
    },
    draw() {
      hud?.render(panel, dt);
    },
    dispose() {
      hud?.dispose();
      hud = null;
      panel = null;
    },
  };
}
