/**
 * Single-pass entity bucketing and drawing (extracted from render/renderer.ts):
 * partitions `FrameView.entities` into the four entity groups in one scan per world pass
 * (counting culled off-screen entities in the same pass instead of scanning 8× per frame)
 * and draws each bucket in stable order.
 */
import type { CameraView, EntityDraw } from "./frame";
import type { GL, RenderTarget } from "./gl";
import { BodyScratch, drawPrePasses, type PixelBox } from "./body-scratch";
import { ENTITY_GROUP, entityGroup, entityOnScreen, type EntityGroup } from "./entity-list";
import type { GpuTimer } from "./gpu-timer";
import type { RendererPrograms } from "./renderer-programs";

/** Each entity group's GPU pass, and its tag in a detailed timing (render/gpu-timer.ts). */
const GROUP_PASS = ["entities", "glow", "overhead", "overhead"] as const;
const GROUP_TAG = ["ent", "add", "top", "air"] as const;

/** Reused per-group entity lists, indexed by ENTITY_GROUP (0..3). */
export type EntityBuckets = readonly [EntityDraw[], EntityDraw[], EntityDraw[], EntityDraw[]];

export const createEntityBuckets = (): EntityBuckets => [[], [], [], []];

/**
 * Partition visible entities across all four groups in a single scan, stably sorted by `order`
 * (zero allocations; reuses `buckets`). Returns how many entities were culled off-screen.
 */
export function bucketVisibleEntities(
  entities: readonly EntityDraw[],
  cam: CameraView,
  halfW: number,
  halfH: number,
  buckets: EntityBuckets,
): number {
  buckets[0].length = 0;
  buckets[1].length = 0;
  buckets[2].length = 0;
  buckets[3].length = 0;
  let culled = 0;
  for (let j = 0; j < entities.length; j++) {
    const e = entities[j]!;
    if (!entityOnScreen(e, cam, halfW, halfH)) {
      culled++;
      continue;
    }
    const out = buckets[entityGroup(e)]!;
    let i = out.length;
    out.push(e);
    while (i > 0 && out[i - 1]!.order > e.order) {
      out[i] = out[i - 1]!;
      i--;
    }
    out[i] = e;
  }
  return culled;
}

export interface EntityDrawEnv {
  readonly gl: GL;
  readonly quadVao: WebGLVertexArrayObject;
  readonly programs: RendererPrograms;
  readonly bodyScratch: BodyScratch;
  readonly bodyBox: PixelBox;
  readonly timer: GpuTimer;
  readonly weatherShows: boolean;
  readonly skipEntities: ReadonlySet<string> | null;
  /** Optional 16:9 play-box scissor `[x, y, w, h]` clipping dynamic gameplay entities while static scenery draws full-screen. */
  playScissor?: readonly [number, number, number, number] | null;
}

/** Draw one pre-bucketed entity group in order; `hide`: an entity id left out (FrameView.hide). */
export function drawEntityBucket(
  env: EntityDrawEnv,
  list: readonly EntityDraw[],
  group: EntityGroup,
  cam: CameraView,
  aspect: number,
  target: RenderTarget,
  main: boolean,
  hide?: number,
): void {
  if (list.length === 0) return;
  const { gl, programs, bodyScratch, bodyBox, timer } = env;
  gl.bindVertexArray(env.quadVao);
  const detail = main && timer.detailed && timer.enabled;
  const skip = env.skipEntities;
  const aloft = group === ENTITY_GROUP.aloft;
  const playScissor = main ? (env.playScissor ?? null) : null;
  let scissorOn = false;
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!;
    const pair = programs.entityPrograms.get(e.shader);
    if (!pair || skip?.has(e.shader) || (hide !== undefined && e.entityId === hide)) continue;
    // Its look still building (a first grenade before the pre-warm reached it): it waits, whole.
    const prog = programs.weatherFree.pick(pair, env.weatherShows);
    const passes = programs.entityPrePasses.get(e.shader);
    // Its passes are asked for with its own program, so they all build at once.
    if (passes) for (const pass of passes) pass.get();
    if (!prog) continue;
    if (playScissor) {
      const want = e.scenery !== true;
      if (want !== scissorOn) {
        scissorOn = want;
        if (want) {
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(playScissor[0], playScissor[1], playScissor[2], playScissor[3]);
          bodyScratch.restoreScissor = playScissor;
        } else {
          bodyScratch.restoreScissor = null;
          gl.disable(gl.SCISSOR_TEST);
        }
      }
    }
    if (passes && !drawPrePasses(gl, bodyScratch, e, passes, cam, aspect, target, bodyBox)) continue;
    if (detail) timer.begin(GROUP_PASS[group], `${GROUP_TAG[group]}:${e.shader}`);
    prog.use();
    prog.f4("uEnt", e.x, e.y, e.z, e.rot).f2("uHalf", e.hw, e.hh).f4v("uP[0]", e.params);
    prog.f2("uVisual", (e.visualScale ?? 1) - 1, (e.opacity ?? 1) - 1);
    if (e.extra) prog.f4v("uExtra[0]", e.extra);
    if (passes) prog.f2("uScratchOrigin", bodyBox.x, bodyBox.y);
    // (Only the aloft group mixes the two blendings: a light's halo is added there too.)
    if (aloft) gl.blendFunc(gl.ONE, e.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(!e.additive && e.depth === true);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  if (scissorOn) {
    bodyScratch.restoreScissor = null;
    gl.disable(gl.SCISSOR_TEST);
  }
  gl.depthMask(false);
}
