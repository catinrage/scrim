/**
 * The HUD's hint line for a building's fixtures (Heist's world pieces): by a door, what E does — open it, close it,
 * unlock it with keys, pick it with a lockpick (a held E), or that it is locked; by a switch or a fuse box, which way
 * E throws it, and whether it must be held. `near` is what E would act on (the sim's own rule: sim/world/interact.ts).
 */
import { SWITCHES } from "../sim/content";
import { carried, DOOR, DOOR_TAGS } from "../sim/doors/door";
import type { DoorEntity } from "../sim/doors/types";
import { SWITCH, switchOn } from "../sim/lamps/switch";
import type { SwitchEntity } from "../sim/lamps/types";
import type { SimView } from "../sim/view";
import type { Known, KnownEntity, OwnSoldier } from "../sim/known";

/** What a door in reach says. */
function doorHint(s: Readonly<OwnSoldier>, d: Readonly<Known<DoorEntity>>): string {
  if (d.locked) {
    if (carried(s, DOOR_TAGS.keys)) return "[E] Unlock the door";
    return carried(s, DOOR_TAGS.pick) ? "Hold [E] Pick the lock" : "Locked";
  }
  return d.open ? "[E] Close the door" : "[E] Open the door";
}

/** What a switch in reach says: lights off or on; a fuse box, the power cut or restored (held, when its definition asks). */
function switchHint(sim: SimView, e: Readonly<Known<SwitchEntity>>): string {
  const def = SWITCHES.get(e.def);
  const on = switchOn(sim, e);
  const held = (on ? def.offTime : def.onTime) > 0 ? "Hold " : "";
  const does = def.drives === "power" ? (on ? "Cut the power" : "Restore the power") : on ? "Lights off" : "Lights on";
  return `${held}[E] ${does}`;
}

/** The hint for `s` by what E would act on (`near`), or "" when that is no fixture — or its hands are busy (the dial says). */
export function fixtureHint(sim: SimView, s: Readonly<OwnSoldier>, near: KnownEntity | null): string {
  if (!near || s.busy) return "";
  if (near.kind === DOOR.id) return doorHint(s, near as Known<DoorEntity>);
  if (near.kind === SWITCH.id) return switchHint(sim, near as Known<SwitchEntity>);
  return "";
}
