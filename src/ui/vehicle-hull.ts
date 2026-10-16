/**
 * The hull's health for whoever rides in a vehicle (the owner's ask: "cars should have health like the drone has —
 * where people inside the vehicle can see it"): over the health, the vehicle's glyph, its name and the seat taken,
 * and its hull as the drone's feed shows its airframe — "Hull", a bar that empties as it is hurt, the share left —
 * flashing red as a blow lands, amber while it smokes, red and pulsing once it burns, with the word to get out. The
 * driver, the passengers and the gunner alike: a hull's hit points are its crew's to know (sim/field-groups.ts `hp`:
 * owner; the interest filter tells whoever sits in it), and nobody else is shown them. At the wheel, under the bar,
 * its switches (sim/vehicles/switches.ts): the lights and the engine, on or off, with their keys.
 *
 * `vehicleHullModel` is the pure half (tests), `HullView` its DOM; it writes only what moved.
 */
import { iconOf } from "../client/looks";
import { VEHICLES } from "../sim/content";
import type { Known, OwnSoldier } from "../sim/known";
import { ownThing, type SimView } from "../sim/view";
import { VEHICLE_STATE, type VehicleEntity } from "../sim/vehicles/types";
import { VEHICLE } from "../sim/vehicles/vehicle";
import { lightsLit } from "../sim/vehicles/switches";
import { fromHtml, part, replay, show, Writer } from "./dom";
import { glyphSvg } from "./glyphs";

/** How hurt the hull is: as the sim's VEHICLE_STATE says, in words (the block's look). */
export type HullState = "fine" | "smoking" | "burning";

export interface VehicleHullModel {
  /** The vehicle's glyph (its icon id), its name ("Pickup"), and the seat taken ("driver", "gunner", "rear left"). */
  readonly icon: string;
  readonly name: string;
  readonly seat: string;
  /** Its hit points left (0..1). */
  readonly hull: number;
  readonly state: HullState;
  /** At the wheel, its switches (null: not at the wheel). */
  readonly switches: VehicleSwitches | null;
}

/** A vehicle's switches as the driver's block shows them: its lights lit or not (null: it has none), its engine. */
export interface VehicleSwitches {
  readonly lights: boolean | null;
  readonly engine: boolean;
}

const STATES: Readonly<Record<number, HullState>> = { [VEHICLE_STATE.Fine]: "fine", [VEHICLE_STATE.Smoking]: "smoking", [VEHICLE_STATE.Burning]: "burning" };

/** What the block warns of, by how hurt the hull is. */
const WARNINGS: Readonly<Record<HullState, string>> = { fine: "", smoking: "Engine smoking", burning: "On fire — get out" };

/** The hull of the vehicle `s` rides in, as its block shows it; null when it rides none (or is not told its hit points). */
export function vehicleHullModel(sim: SimView, s: Readonly<OwnSoldier>): VehicleHullModel | null {
  if (!s.alive || s.seat < 0) return null;
  const e = sim.world.get(s.seat);
  const v = e?.kind === VEHICLE.id ? ownThing<VehicleEntity>(e as Known<VehicleEntity>, s) : undefined;
  if (!v || typeof v.hp !== "number") return null;
  const def = VEHICLES.get(v.def);
  return {
    icon: iconOf(def.id),
    name: def.name,
    seat: def.seats[s.seatIndex]?.name ?? "",
    hull: Math.max(0, Math.min(1, v.hp / Math.max(1, def.hp))),
    state: STATES[v.state] ?? "fine",
    switches: def.seats[s.seatIndex]?.control === "drive" ? { lights: def.headlight ? lightsLit(sim.rules, v) : null, engine: v.engine } : null,
  };
}

/** A drop of the hull's share at least this big from one frame to the next is a blow (a fire takes ~0.0004 a tick). */
const STRUCK = 0.003;

const MARKUP = /* html */ `
<section class="hud-hull" data-ui="hull" aria-label="Vehicle" hidden>
  <div class="hull-head"><span class="hull-glyph" data-ui="glyph"></span><span class="hull-name" data-ui="name"></span><span class="hull-seat" data-ui="seat"></span></div>
  <div class="hull-row">
    <span class="hull-label">Hull</span>
    <span class="hull-bar"><i></i></span>
    <span class="hull-value"><span data-ui="value">100</span><span class="hull-unit">%</span></span>
  </div>
  <p class="hull-warn" data-ui="warn"></p>
  <div class="hull-switches" data-ui="switches" hidden>
    <span class="hull-switch" data-ui="lights"><kbd>F</kbd>Lights <b data-ui="lightsOn">off</b></span>
    <span class="hull-switch" data-ui="engine"><kbd>O</kbd>Engine <b data-ui="engineOn">off</b></span>
  </div>
</section>`;

export class HullView {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};
  private readonly bar: HTMLElement;
  private iconFor = "";
  /** The share last shown (-1: none): a lower one is a blow, and the block flashes. */
  private last = -1;

  /** Over the health and armour of `vitals` (the HUD's health block), under its status row. */
  constructor(vitals: HTMLElement) {
    this.root = fromHtml(MARKUP);
    vitals.insertBefore(this.root, vitals.querySelector(".vitals-row"));
    for (const name of ["glyph", "name", "seat", "value", "warn", "switches", "lights", "lightsOn", "engine", "engineOn"]) this.p[name] = part(this.root, name);
    this.bar = this.root.querySelector<HTMLElement>(".hull-bar")!;
  }

  render(m: VehicleHullModel | null): void {
    show(this.root, m !== null);
    if (!m) {
      this.last = -1;
      return;
    }
    const p = this.p;
    if (m.icon !== this.iconFor) {
      this.iconFor = m.icon;
      p.glyph!.innerHTML = glyphSvg(m.icon);
    }
    this.w.text(p.name!, m.name);
    this.w.text(p.seat!, m.seat);
    this.w.text(p.value!, String(Math.ceil(m.hull * 100)));
    this.w.prop(this.bar, "--fill", m.hull.toFixed(3));
    this.w.data(this.root, "state", m.state);
    this.w.text(p.warn!, WARNINGS[m.state]);
    this.switches(m.switches);
    // Struck: the block flashes (not as a fire eats it, a little every tick).
    if (this.last >= 0 && m.hull < this.last - STRUCK) replay(this.root, "is-struck");
    this.last = m.hull;
  }

  /** The driver's switches: each its word and its state (on, off) for the look. */
  private switches(sw: VehicleSwitches | null): void {
    const p = this.p;
    show(p.switches!, sw !== null);
    if (!sw) return;
    show(p.lights!, sw.lights !== null);
    this.w.data(p.lights!, "on", sw.lights ? "on" : "off");
    this.w.text(p.lightsOn!, sw.lights ? "on" : "off");
    this.w.data(p.engine!, "on", sw.engine ? "on" : "off");
    this.w.text(p.engineOn!, sw.engine ? "on" : "off");
  }
}
