/**
 * Who pours a stream, and from where (client/systems/stream-fx.ts): a soldier's hands — the rig's muzzle anchor, the
 * drawn wand's tip — or a mount's nozzle (its pulses name it: `mountId` — a sentry's nozzle on its building,
 * sim/build/): the drawn gun's muzzle along where the mount points (client/mounts.ts). Read-only on the sim.
 */
import { held } from "../../sim/items/inventory";
import type { Poured } from "../../sim/items/stream-arc";
import { itemAnchors } from "../looks";
import { eventMount, mountFrame, mountNow, onGun } from "../mounts";
import { muzzleAnchor, type Anchor } from "../rig/anchors";
import type { ClientContext } from "../system";
import type { KnownSoldier } from "../../sim/known";

/** The source of the stream at hand (`find` fills it: read it at once). */
export interface StreamSource {
  /** The soldier whose hands pour it, or null: a mount. */
  soldier: KnownSoldier | null;
  /** Whose stream it is (a mount's: its owner), and their team: whose eye sees it, whom it spares. */
  owner: number;
  team: number;
  /** It can pour now: its soldier alive with the item in hand; a mount always. */
  ready: boolean;
  x: number;
  y: number;
  /** The side the sim casts it for (a mount's skips its own box). */
  side: Readonly<Poured>;
}

export interface StreamSources {
  readonly src: Readonly<StreamSource>;
  /** Who pours the stream of `item` kept under `key` (from mount `mount`, or -1: hands) now, into `src`. False: gone. */
  find(ctx: ClientContext, key: number, mount: number, item: string): boolean;
  /** The nozzle of the source `find` found, into `out`. */
  nozzle(item: string, out: Anchor): void;
}

/** The key a stream is kept under: its soldier's id — or, poured from a mount, one of the mount's own (never a soldier's). */
export const streamKey = (soldierId: number, mountId: number | undefined): number => (mountId === undefined || mountId < 0 ? soldierId : -(mountId + 1));

export function streamSources(): StreamSources {
  const src: StreamSource = { soldier: null, owner: -1, team: -1, ready: false, x: 0, y: 0, side: { id: -1, team: -1 } };
  const mounted = { id: -1, team: -1, mountId: -1 };
  const gunAt = mountFrame();
  const nozzleAt = { x: 0, y: 0, z: 0 };
  let yaw = 0;
  return {
    src,
    find(ctx, key, mount, item) {
      if (mount < 0) {
        const s = ctx.sim.soldier(key);
        if (!s) return false;
        src.soldier = s;
        src.owner = s.id;
        src.team = s.team;
        src.ready = s.alive && held(s)?.def === item;
        src.x = s.x;
        src.y = s.y;
        src.side = s;
        return true;
      }
      const at = eventMount(ctx.sim, mount, item);
      if (!at) return false;
      src.soldier = null;
      src.owner = at.e.owner;
      src.team = at.e.team;
      src.ready = true;
      src.x = at.e.x;
      src.y = at.e.y;
      mounted.id = at.e.owner;
      mounted.team = at.e.team;
      mounted.mountId = at.e.id;
      src.side = mounted;
      // Its nozzle: the drawn gun's muzzle, along where the mount points.
      mountNow(at.e, at.index, gunAt);
      const anchors = itemAnchors(item);
      onGun(gunAt, { x: anchors?.muzzle ?? 0, y: 0, z: anchors?.bore ?? 0 }, 0, nozzleAt);
      yaw = gunAt.yaw;
      return true;
    },
    nozzle(item, out) {
      if (src.soldier) {
        muzzleAnchor(src.soldier, item, src.soldier.aim, undefined, out);
        return;
      }
      out.x = nozzleAt.x;
      out.y = nozzleAt.y;
      out.z = nozzleAt.z;
      out.dirX = Math.cos(yaw);
      out.dirY = Math.sin(yaw);
      out.dirZ = 0;
    },
  };
}
