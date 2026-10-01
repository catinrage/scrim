/**
 * A builder's blows, heard (Buildings: sim/build/labour.ts): followed once a frame by the audio director, as the
 * hands at a lock are (audio/work-sounds.ts). While a soldier within earshot builds, mends or takes down a building,
 * its wrench comes down on the rig's own beat (client/rig/kit-hands.ts WORK_BLOW — the effects' sparks keep it too:
 * client/systems/build/fx.ts), each blow sounding of what the building is made of. Let go, the hands stop at once:
 * nothing is scheduled ahead of the frame.
 *
 * Its clocks are real seconds (the director's frame), each soldier's its own. Allocates nothing but the cues it plays.
 */
import { WORK_BLOW } from "../client/rig/kit-hands";
import { isLabour } from "../sim/build/labour";
import type { Soldier } from "../sim/state";
import { makeCue, type Cue } from "./cue-table";
import { buildingSurface } from "./cues-build";

/** Only hands this close to the listener are heard (m). */
const EARSHOT = 34;
/** The sound comes from the work: this far in front of the body (m), at this height. */
const WORK = { ahead: 0.5, z: 0.45 } as const;

interface Labour {
  /** The building it works on (a new one starts over), seconds at it, and the blows heard. */
  entity: number;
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
  follow(soldiers: readonly Readonly<Soldier>[], defOf: (id: number) => string | null, localId: number, lx: number, ly: number, dt: number, play: Play): void {
    for (const s of soldiers) {
      const b = s.alive ? s.busy : null;
      if (!b || !isLabour(b.what) || b.entity === undefined || Math.hypot(s.x - lx, s.y - ly) > EARSHOT) {
        if (this.labours.size > 0) this.labours.delete(s.id);
        continue;
      }
      let w = this.labours.get(s.id);
      if (!w || w.entity !== b.entity) {
        w = { entity: b.entity, time: 0, heard: 0 };
        this.labours.set(s.id, w);
      }
      w.time += dt;
      const landed = Math.floor((w.time - WORK_BLOW.settle) / WORK_BLOW.every - WORK_BLOW.lands) + 1;
      if (landed <= w.heard) continue;
      w.heard = landed;
      const def = defOf(b.entity);
      if (def === null) continue;
      const local = s.id === localId;
      play(makeCue("build", s.x + Math.cos(s.aim) * WORK.ahead, s.y + Math.sin(s.aim) * WORK.ahead, { z: WORK.z, variant: "blow", surface: buildingSurface(def), gain: local ? 0.85 : 1, local, source: s.id }));
    }
  }
}
