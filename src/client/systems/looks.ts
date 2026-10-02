/**
 * The looks system (foundation F7; the model atlas, P7b): models on display —
 * what a scenario lays out to look at (every primitive and material; the
 * arsenal's originals beside their ports) — drawn with the `model` entity
 * shader like weapons on the floor, and the debug helpers `__scrim.ext.looks`:
 *
 *   show(list | null)   draw these every frame (null: none): { model, x, y, z?, yaw?, pitch?, roll?, scale?,
 *                       lying?, anim?, shadow? } — or { grenade: "he" | "flash" | "smoke", x, y, z?, yaw?, roll? }
 *                       for the effects track's grenade as it rests (today's look on the floor)
 *   models()            every model: id, row, parts
 *   add(models, mats?)  a scenario's own models (and materials) join the registries, after the game's: the renderer
 *                       packs its atlas again before the next frame (render/model-atlas.ts ModelAtlas.sync). Ones
 *                       already there are left as they are; a list the atlas cannot pack throws and adds nothing
 *   limits()            how much of each of the atlas's limits is taken (render/model-atlas.ts atlasUse)
 *   use(item, model)    draw item `item` with model `model` from now on (null: as shipped)
 *   wield(id, model)    draw soldier `id`'s hands with model `model` (null: its item's own)
 *   reset()             everything as shipped
 *   stats()             what it drew last frame
 */
import { Registry } from "../../sim/registry";
import type { GrenadeKind } from "../../sim/types";
import { registerDebug } from "../debug-ext";
import { drawLying, drawModel, NO_ANIM2, placeOf } from "../looks/model-draw";
import { resetModels, useModel, wield } from "../looks/model-items";
import { MATERIALS, MODELS, modelRow } from "../looks/models";
import type { MaterialDef, ModelDef } from "../looks/model-types";
import { atlasUse, packAtlas } from "../../render/model-atlas";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { drawGrenade } from "./effects-grenades";

/** A model on display (world metres; scale < 0 or absent: the soldiers' draw scale, as items are drawn). */
export interface Display {
  model?: string;
  grenade?: GrenadeKind;
  x: number;
  y: number;
  z?: number;
  yaw?: number;
  pitch?: number;
  roll?: number;
  scale?: number;
  /** Lying on the floor as a dropped weapon lies (its rest pose), its lowest point at z. */
  lying?: boolean;
  anim?: [number, number, number, number];
  /** The magazine's MAG_STATE, turret yaw, barrel pitch, wheel turn. */
  anim2?: [number, number, number, number];
  shadow?: number;
}

/** Draw order: with weapons on the floor (rig/draw.ts ORDER.drop), under shadows and bodies. */
const ORDER_DISPLAY = 3;

/**
 * A scenario's own models and materials into the registries, after the game's (the ones already there left out):
 * how many models joined. The atlas must pack them: a list it cannot throws here, and nothing is added.
 */
export function addModels(models: readonly ModelDef[], materials: readonly MaterialDef[] = []): number {
  const mats = materials.filter((m) => !MATERIALS.has(m.id));
  const fresh = models.filter((m) => !MODELS.has(m.id));
  // First what a registry would refuse (an id twice, a value that is not plain data), on registries of their own;
  // then what the atlas would: only a list that passes both is added, whole.
  new Registry<MaterialDef>("material").add(...mats);
  new Registry<ModelDef>("model").add(...fresh);
  packAtlas([...MODELS.all, ...fresh], [...MATERIALS.all, ...mats]);
  MATERIALS.add(...mats);
  MODELS.add(...fresh);
  return fresh.length;
}

export function looksSystem(): ClientSystem {
  let shown: { d: Display; row: number; anim2: Float32Array }[] = [];
  const stats = { drawn: 0 };
  const place = placeOf();

  function show(list: Display[] | null): number {
    shown = (list ?? []).map((d) => ({ d, row: d.model ? modelRow(d.model) : 0, anim2: d.anim2 ? new Float32Array(d.anim2) : NO_ANIM2 }));
    return shown.length;
  }

  function draw(ctx: ClientContext, _frame: FrameInfo, out: Parameters<NonNullable<ClientSystem["draw"]>>[2]): void {
    stats.drawn = 0;
    if (shown.length === 0) return;
    const cam = ctx.camera.view();
    for (const { d, row, anim2 } of shown) {
      const z = d.z ?? 0;
      const yaw = d.yaw ?? 0;
      if (d.grenade) {
        // Resting on the floor at z: rolled round its axis by roll, seen whole (no tumble).
        drawGrenade(out, d.grenade, d.x, d.y, z, yaw, d.roll ?? 0, 1, z);
      } else if (d.lying) {
        drawLying(out, cam, row, d.x, d.y, z, yaw, ORDER_DISPLAY, 0, d.scale ?? -1, d.anim);
      } else {
        place.x = d.x;
        place.y = d.y;
        place.z = z;
        place.yaw = yaw;
        place.pitch = d.pitch ?? 0;
        place.roll = d.roll ?? 0;
        place.scale = d.scale ?? -1;
        place.anim = d.anim ?? [0, 0, 0, 0];
        place.anim2 = anim2;
        place.baseX = d.x;
        place.baseY = d.y;
        place.floor = 0;
        place.shadow = d.shadow ?? 0;
        drawModel(out, cam, row, place, ORDER_DISPLAY);
      }
      stats.drawn++;
    }
  }

  return {
    name: "looks",
    attach(ctx) {
      void ctx;
      registerDebug("looks", {
        show,
        models: () => MODELS.all.map((m) => ({ id: m.id, row: modelRow(m.id), parts: m.parts.length })),
        add: addModels,
        limits: () => atlasUse(MODELS.all, MATERIALS.all),
        use: (item: string, model: string | null) => useModel(item, model),
        wield: (id: number, model: string | null) => wield(id, model),
        reset: () => {
          resetModels();
          show(null);
        },
        stats: () => ({ ...stats }),
      });
    },
    draw,
    dispose() {
      shown = [];
    },
  };
}
