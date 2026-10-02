/**
 * The atlas-spread scenario's bench (looks-atlas.ts, ATLAS_SPREAD_BENCH=rounds), and its lab (ATLAS_SPREAD_LAB=<dir>):
 * the model program and the atlas of another tree of the game — a checkout from before a change to the atlas or its
 * shader — built in the page beside the page's own, and the two drawn turn about on the same frames. What the change
 * costs is then measured in one GPU session, each round a pair: two runs of the harness are minutes apart, on a GPU
 * other runs share. The lab's two programs must draw the picture the page's own do (the bench says so first).
 *
 * The other tree packs this tree's models with its own packAtlas, so its encoding must hold them (as many materials,
 * as many parts); its rows are this tree's (a model's row is its registry index + 1 in both).
 */
import type { Page } from "playwright-core";
import { MATERIALS, MODELS } from "../../src/client/looks/models";
import type { MaterialDef, ModelDef } from "../../src/client/looks/model-types";
import { decodePng, diffImages } from "../png";
import { fail, run } from "./common";
import { js } from "./signature-kit";

const FULL_RES = `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); })()`;

/** What the lab reads of the other tree. */
interface OtherTree {
  packAtlas(models: readonly ModelDef[], materials: readonly MaterialDef[]): { width: number; height: number; data: Float32Array };
  MODEL_FS: string;
  ENTITY_VS: string;
  withoutWeather(src: string): string;
}

async function otherTree(dir: string): Promise<OtherTree> {
  const from = async (file: string): Promise<Record<string, unknown>> => (await import(`${dir}/src/render/${file}`)) as Record<string, unknown>;
  const [atlas, model, common, weather] = await Promise.all([from("model-atlas.ts"), from("glsl/entity-model.ts"), from("glsl/entity-common.ts"), from("weather-free.ts")]);
  return { packAtlas: atlas.packAtlas, MODEL_FS: model.MODEL_FS, ENTITY_VS: common.ENTITY_VS, withoutWeather: weather.withoutWeather } as OtherTree;
}

/**
 * Build the other tree's model program (and its weather-free copy) and its atlas in the page, beside the page's own:
 * `window.__atlasLab` holds both, and `useVariant` puts one in place — the "model" look's programs and the texture
 * the atlas is bound from (the renderer's own fields: a debug swap, as tools/scenarios/looks-perf.ts makes).
 */
export async function buildLab(page: Page, dir: string): Promise<void> {
  const other = await otherTree(dir);
  const atlas = other.packAtlas(MODELS.all, MATERIALS.all);
  const label = await page.evaluate(
    ({ vs, full, clear, width, height, data }) => {
      const w = window as unknown as { __scrim: { game: { renderer: Record<string, unknown> } }; __atlasLab: unknown };
      type Built = { finalize(): void; label: string };
      type Variant = { ready: boolean; failed: boolean; get(): Built };
      const r = w.__scrim.game.renderer as unknown as {
        gl: WebGL2RenderingContext;
        models: { texture: WebGLTexture };
        programs: { entityPrograms: Map<string, { full: Variant; clear: Variant }> };
        bindWorldSamplers(p: Built): void;
      };
      const gl = r.gl;
      const own = r.programs.entityPrograms.get("model")!;
      const Prog = own.clear.get().constructor as new (gl: WebGL2RenderingContext, vs: string, fs: string, label: string) => Built;
      const build = (fs: string, label: string): Variant => {
        const p = new Prog(gl, vs, fs, label);
        p.finalize();
        r.bindWorldSamplers(p);
        return { ready: true, failed: false, get: () => p };
      };
      const texture = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + 11);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, new Float32Array(data));
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      w.__atlasLab = { own: { pair: own, texture: r.models.texture }, lab: { pair: { full: build(full, "lab-model"), clear: build(clear, "lab-model:clear") }, texture } };
      return own.clear.get().label;
    },
    { vs: other.ENTITY_VS, full: other.MODEL_FS, clear: other.withoutWeather(other.MODEL_FS), width: atlas.width, height: atlas.height, data: [...atlas.data] },
  );
  console.log(`[atlas-spread] the lab: ${dir}'s model program and its atlas (${atlas.width} × ${atlas.height}) beside the page's own (${label})`);
}

/** Draw the spread with the page's own model program and atlas ("own") or the lab's ("lab"). */
export const useVariant = (page: Page, variant: string): Promise<unknown> =>
  run(page, `(() => { const v = window.__atlasLab && window.__atlasLab[${js(variant)}]; if (!v) return; const r = __scrim.game.renderer; r.programs.entityPrograms.set("model", v.pair); r.models.texture = v.texture; })()`);

interface Bench {
  gpu: { medians: Record<string, number> };
}

/** Frames in one sample: few, so two variants are sampled turn about within a second of each other. */
const SAMPLE = 24;

/** The value a share `p` of `xs` is under (nearest rank). */
function quantile(xs: readonly number[], p: number): number {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1))] ?? 0;
}

const pct = (x: number): string => `${x >= 1 ? "+" : "−"}${(Math.abs(x - 1) * 100).toFixed(1)} %`;

/**
 * The GPU's time over the entities pass on the frames the camera sees at `views` (label, x, y, view height), at
 * 1080p: `rounds` samples of SAMPLE frames for each of `variants`, turn about (the order turned round every other
 * round), and a few without the models' draws. A shared GPU only ever adds time, in bursts: the tenth of the samples
 * that were fastest say what a variant costs, and with two variants each round's pair says what one costs against
 * the other under the same load — the median of the pairs is the answer, the quartiles how sure it is.
 */
export async function benchSpread(page: Page, views: readonly (readonly [string, number, number, number])[], rounds: number, variants: readonly string[]): Promise<void> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await run(page, FULL_RES);
  const sample = async (): Promise<number> => {
    const b = JSON.parse((await run(page, `__scrim.ext.perf.bench(${SAMPLE}, { detailed: false, warmMs: 0 }).then(JSON.stringify)`)) as string) as Bench;
    return b.gpu.medians.entities ?? 0;
  };
  const pin = (x: number, y: number, viewHeight: number): Promise<unknown> => run(page, `__scrim.camera(${js({ x, y, viewHeight })})`);
  if (variants.length > 1) {
    // The variants draw the same picture, or what they cost is no comparison.
    for (const [label, x, y, viewHeight] of views) {
      await pin(x, y, viewHeight);
      const shots: ReturnType<typeof decodePng>[] = [];
      for (const v of variants) {
        await useVariant(page, v);
        await run(page, "__scrim.game.render()");
        shots.push(decodePng(new Uint8Array(await page.screenshot())));
      }
      const d = diffImages(shots[0]!, shots[1]!, 0);
      console.log(`[atlas-spread] ${label}: ${variants.join(" against ")}: the pictures differ by ${d.max} at most (${(d.changed * 100).toFixed(4)} % of pixels)`);
      if (d.max !== 0) fail(`${label}: the two variants do not draw the same picture`);
    }
  }
  // The driver optimises a new program for seconds, and the GPU clocks up: none of it measured.
  await pin(views[0]![1], views[0]![2], views[0]![3]);
  for (const v of variants) {
    await useVariant(page, v);
    await run(page, "__scrim.ext.perf.settle(6000)");
  }
  for (const [label, x, y, viewHeight] of views) {
    await pin(x, y, viewHeight);
    await run(page, "__scrim.ext.perf.settle(1000)");
    const t: Record<string, number[]> = Object.fromEntries(variants.map((v) => [v, []]));
    for (let r = 0; r < rounds; r++) {
      for (const v of r % 2 ? [...variants].reverse() : variants) {
        await useVariant(page, v);
        t[v]!.push(await sample());
      }
    }
    await run(page, `__scrim.game.renderer.skipEntities = new Set(["model"])`);
    const rest: number[] = [];
    for (let r = 0; r < 5; r++) rest.push(await sample());
    await run(page, "__scrim.game.renderer.skipEntities = null");
    for (const v of variants) {
      const all = t[v]!;
      console.log(`[atlas-spread] ${label}, ${v}: entities pass ${quantile(all, 0.1).toFixed(3)} ms (the fastest tenth of ${all.length} samples), median ${quantile(all, 0.5).toFixed(3)}, least ${Math.min(...all).toFixed(3)}; without the models' draws ${quantile(rest, 0.5).toFixed(3)}`);
    }
    if (variants.length > 1) {
      const [a, b] = [t[variants[0]!]!, t[variants[1]!]!];
      const ratios = a.map((x, i) => x / b[i]!);
      const slower = ratios.filter((x) => x > 1).length;
      console.log(
        `[atlas-spread] ${label}: ${variants[0]} against ${variants[1]}: ${pct(quantile(ratios, 0.5))} (the median of ${ratios.length} pairs; their quartiles ${pct(quantile(ratios, 0.25))} and ${pct(quantile(ratios, 0.75))}; slower in ${slower} of them), ${pct(quantile(a, 0.1) / quantile(b, 0.1))} between their fastest tenths`,
      );
    }
  }
  await useVariant(page, variants[0]!);
}
