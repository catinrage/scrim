/**
 * A builder's blows, heard (Buildings: sim/build/labour.ts): followed once a frame by the audio director, as the
 * hands at a lock are (audio/work-sounds.ts). While a soldier within earshot builds, mends or takes down a building,
 * its wrench comes down on the rig's own beat (client/rig/kit-hands.ts WORK_BLOW — the effects' sparks keep it too:
 * client/systems/build/fx.ts), each blow sounding of what the building is made of — or, taking down what anyone may
 * cut (wire: `BuildingDef.cut`), a snip of its strands. Let go, the hands stop at once: nothing is scheduled ahead of
 * the frame.
 *
 * A ladder's rungs the same way (appended, batch 3: sim/build/work-platform.ts CLIMB): while a soldier within
 * earshot climbs a building's ladder or comes down it, a rung sounds under hand and boot every RUNG.every s, each a
 * little higher up it or lower down — and none after it lets go. Its arrival is the building's own to say
 * (`building` "climbed", "climbed-down": audio/cues-build.ts).
 *
 * Its clocks are real seconds (the director's frame), each soldier's its own. Allocates nothing but the cues it plays.
 */
import { WORK_BLOW } from "../client/rig/kit-hands";
import { isLabour } from "../sim/build/labour";
import { WORK } from "../sim/build/types";
import { CLIMB } from "../sim/build/work-platform";
import { BUILDINGS } from "../sim/content";
import { makeCue, type Cue } from "./cue-table";
import { buildingSurface, soundHeight } from "./cues-build";
import type { KnownSoldier } from "../sim/known";

/** Only hands this close to the listener are heard (m). */
const EARSHOT = 34;
/** The sound comes from the work: this far in front of the body (m), at this height. */
const AT = { ahead: 0.5, z: 0.45 } as const;
/** A ladder's rungs: the first this soon after the climb starts (s), then one every so often; heard at this height (m). */
export const RUNG = { first: 0.07, every: 0.2, z: 0.8 } as const;

/** Is `what` (a `Busy.what`) a ladder climbed, up or down? */
const isClimb = (what: string): boolean => what === CLIMB.up || what === CLIMB.down;

interface Labour {
  /** The building it works on and what it does there (another of either starts over), seconds at it, and the blows — or rungs — heard. */
  entity: number;
  what: string;
  time: number;
  heard: number;
}

type Play = (cue: Cue) => void;

export class BuildSounds {
  private readonly labours = new Map<number, Labour>();

  /** Forget everything (a reset). */
  clear(): void {
    this.labours.clear();
  }

  /**
   * One frame of `dt` real s: the listener at (lx, ly), `localId` the local soldier's id; `defOf`: the definition of
   * the building entity `id` (null: gone).
   */
  follow(soldiers: readonly Readonly<KnownSoldier>[], defOf: (id: number) => string | null, localId: number, lx: number, ly: number, dt: number, play: Play): void {
    for (const s of soldiers) {
      const b = s.alive ? s.busy : null;
      const climbing = b !== null && isClimb(b.what);
      if (!b || !(climbing || isLabour(b.what)) || b.entity === undefined || Math.hypot(s.x - lx, s.y - ly) > EARSHOT) {
        if (this.labours.size > 0) this.labours.delete(s.id);
        continue;
      }
      let w = this.labours.get(s.id);
      if (!w || w.entity !== b.entity || w.what !== b.what) {
        w = { entity: b.entity, what: b.what, time: 0, heard: 0 };
        this.labours.set(s.id, w);
      }
      w.time += dt;
      const landed = climbing ? Math.floor((w.time - RUNG.first) / RUNG.every) + 1 : Math.floor((w.time - WORK_BLOW.settle) / WORK_BLOW.every - WORK_BLOW.lands) + 1;
      if (landed <= w.heard) continue;
      w.heard = landed;
      const def = defOf(b.entity);
      if (def === null) continue;
      const local = s.id === localId;
      const surface = buildingSurface(def);
      if (climbing) {
        // How far up the ladder its hands are: the climb's own progress, the other way coming down.
        const done = b.total > 0 ? Math.min(1, Math.max(0, 1 - b.left / b.total)) : 1;
        play(makeCue("build", s.x, s.y, { z: soundHeight(def, RUNG.z), variant: "rung", surface, amount: b.what === CLIMB.up ? done : 1 - done, gain: local ? 0.85 : 1, local, source: s.id }));
        continue;
      }
      // What anyone may cut (wire) is taken down strand by strand: a snip where a blow would land.
      const variant = b.what === WORK.dismantle && BUILDINGS.find(def)?.cut ? "snip" : "blow";
      play(makeCue("build", s.x + Math.cos(s.aim) * AT.ahead, s.y + Math.sin(s.aim) * AT.ahead, { z: soundHeight(def, AT.z), variant, surface, gain: local ? 0.85 : 1, local, source: s.id }));
    }
  }
}
