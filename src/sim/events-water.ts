/**
 * The river's events (sim/water.ts), part of the sim's event map (sim/events.ts).
 * APPEND-ONLY: add new event types or new optional fields, never rename or remove.
 */
export interface WaterEvents {
  /** A loose item (`item`, its definition) came down on deep water at (x, y) and sank: it is gone (sim/drops.ts). */
  sink: { x: number; y: number; item: string };
  /**
   * Vehicle `entityId` (of definition `def`: its look) ran into deep water at (x, y), turned `angle`, and stalled: it
   * is lost, nothing left of it — its crew bail out into the water (sim/vehicles/sink.ts).
   */
  vehicleSunk: { entityId: number; def: string; x: number; y: number; angle: number };
}
