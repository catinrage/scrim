/**
 * The HUD's hint line for the builder's kit and for buildings (Buildings: sim/build/):
 *
 *  - `planHint`: with a plan held up — exactly why it cannot stand where it is held (the sim's own rule, read live:
 *    `planRefusal` — no room, too close to another, the cap reached, not on this ground, building off in this mode),
 *    or how to put it down and turn it (what is laid in lines: how to stake a line out, and how many pieces letting
 *    go lays); with the wrench on a site, a hurt building of its side or one that takes a module, what Fire does.
 *  - `buildingHint`: by a building E would act on (`near`: the sim's own rule, sim/world/interact.ts) — help build a
 *    friend's site, take one down or cancel it with the kit in hand, throw its switch.
 *  - `kitHint`: the kit up with nothing held up: how to open the menu.
 */
import { BUILDING, eWould, ofSide } from "../sim/build/building";
import { draggedLine, workUnderAim } from "../sim/build/kit";
import { fitting } from "../sim/build/labour";
import { ownedOf, planRefusal, planSpot } from "../sim/build/place";
import { WORK, type BuildRefusal, type BuildingEntity } from "../sim/build/types";
import { BUILDINGS } from "../sim/content";
import { heldDef } from "../sim/items/inventory";
import type { Soldier } from "../sim/state";
import type { SimView } from "../sim/view";
import type { Entity } from "../sim/world/entity";

/** What each refusal says. */
const REFUSED: Readonly<Record<BuildRefusal, string>> = {
  off: "No building in this mode",
  cap: "Cap reached",
  ground: "Can't build on this ground",
  "no-room": "No room here",
  "too-close": "Too close to another building",
};

/** What E does to a building, by what the sim says it would (`eWould`). */
const E_DOES: Readonly<Record<string, string>> = {
  build: "Hold [E] Help build",
  dismantle: "Hold [E] Dismantle",
  "switch-on": "[E] Switch on",
  "switch-off": "[E] Switch off",
  // (batch 3: a platform's ladder)
  climb: "Hold [E] Climb",
  "climb-down": "Hold [E] Climb down",
};

/** The refusal of `why` for a plan of the building at BUILDINGS index `def`, in words (the cap with its numbers). */
export function refusalText(sim: Pick<SimView, "world">, s: Readonly<Pick<Soldier, "id">>, def: number, why: BuildRefusal): string {
  const d = BUILDINGS.all[def];
  if (why !== "cap" || !d) return REFUSED[why];
  return `${REFUSED.cap}: ${ownedOf(sim, s.id, d.id)} of ${d.cap} standing`;
}

/** The hint for `s`'s kit while it has something to say of a plan or of work under its aim ("": nothing). */
export function planHint(sim: SimView, s: Readonly<Soldier>): string {
  if (!s.alive || s.busy) return "";
  const action = heldDef(s).fire;
  if (action?.kind !== "build") return "";
  if (!sim.rules.building) return REFUSED.off;
  const work = workUnderAim(sim, s, s.plan === null);
  if (work?.what === WORK.fit) return `Hold [LMB] Fit ${fitting(work.e, BUILDINGS.get(work.e.def))?.name ?? "module"}`;
  if (work) return work.what === WORK.repair ? "Hold [LMB] Repair" : "Hold [LMB] Build";
  const def = s.plan ? BUILDINGS.all[s.plan.def] : undefined;
  if (!def || !s.plan) return "";
  // A line being staked out: how many pieces letting go lays (why not, when none may stand).
  if (def.line && s.planFrom) {
    const line = draggedLine(sim, s);
    const may = line.filter((p) => p.why === null).length;
    const first = line[0]?.why;
    return may === 0 && first ? refusalText(sim, s, s.plan.def, first) : `Release to stake out ${may} · then hold [LMB] on it to build`;
  }
  const why = planRefusal(sim, s, def, planSpot(s, def, s.plan.turn, action.hold));
  if (why) return refusalText(sim, s, s.plan.def, why);
  return def.line ? `Drag [LMB] Stake out a line · [RMB] Menu` : `Hold [LMB] Build · [Wheel] Turn · [RMB] Menu`;
}

/** The hint for `s` by the building E would act on (`near`), or "": no building, an enemy's, its hands busy. */
export function buildingHint(sim: SimView, s: Readonly<Soldier>, near: Entity | null): string {
  if (!near || near.kind !== BUILDING.id || s.busy) return "";
  const e = near as BuildingEntity;
  const would = eWould(sim, s, e);
  if (would === null) return "";
  if (would === "dismantle" && e.progress < 1) return "Hold [E] Cancel the site";
  // (What anyone may cut — wire — is cut, not taken down, by one who is not of its side.)
  if (would === "dismantle" && BUILDINGS.get(e.def).cut && !ofSide(sim, e, s)) return "Hold [E] Cut the wire";
  return E_DOES[would] ?? "";
}

/** The kit up, nothing held up: how to open the menu ("": not a kit, or building is off). */
export function kitHint(sim: SimView, s: Readonly<Soldier>): string {
  if (!s.alive || s.busy || heldDef(s).fire?.kind !== "build" || !sim.rules.building || s.plan) return "";
  return "[RMB] Build menu";
}
