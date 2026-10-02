/**
 * Arcana, batch 4 — light and shadow: its client systems, in draw order. Each draws what the frameworks' events and
 * the looks say (client/looks/arcana/light.ts); none names an item.
 *
 * - `dark-fx`: what moves round a darkness — its breaking out, the motes of light dying at its rim, the sparks where a
 *   light sears it (dark-fx.ts; the dome of black itself is the renderer's: render/dark.ts).
 * - `column-fx`: a column of light from the sky — its light and the long shadows it throws, its dust, the sparks,
 *   smoke and scorch where it burns (column-fx.ts; the shaft and the footprint are the renderer's: render/column.ts).
 * - `veil-fx`: the shimmer over a veiled body for whoever can make it out (veil-fx.ts; the body's own fade and rim are
 *   the soldiers' system's: client/veil-body.ts).
 * - `wisp-fx`: a spirit's orb in flight and over a head — its heart and halo, its light and the shadows thrown from
 *   it, the motes it sheds (wisp-fx.ts).
 */
import type { SystemFactory } from "../../system";
import { columnFxSystem } from "./column-fx";
import { darkFxSystem } from "./dark-fx";
import { veilFxSystem } from "./veil-fx";
import { wispFxSystem } from "./wisp-fx";

export const LIGHT_SYSTEMS: readonly SystemFactory[] = [darkFxSystem, columnFxSystem, veilFxSystem, wispFxSystem];
