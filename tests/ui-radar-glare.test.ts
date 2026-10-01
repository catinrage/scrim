/**
 * The radar under a flashbang (ui/radar-glare.ts): it washes out with the
 * local player's whiteout — white as the world at a full one, partly through
 * a partial one — bleaching what it shows, with an afterimage of the frame at
 * the flash burnt in while the whiteout fades, and a bloom round the disc;
 * nothing is drawn with none.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Writer } from "../src/ui/dom";
import { GLARE_CLEAR, glareLook, RadarGlare } from "../src/ui/radar-glare";

/** A 2D context that records what is drawn (enough of one for the glare). */
function fakeContext(log: string[]) {
  const state = { globalCompositeOperation: "source-over", globalAlpha: 1, filter: "none", fillStyle: "" as unknown };
  return new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key as keyof typeof target];
      if (key === "createRadialGradient") return () => ({ addColorStop: (at: number, c: string) => log.push(`stop ${at} ${c}`) });
      return (...args: unknown[]) => log.push(`${String(key)}${key === "drawImage" ? ` ${(args[0] as { name?: string }).name} ${target.globalCompositeOperation} ${target.globalAlpha} ${target.filter}` : ""}`);
    },
    set(target, key, value) {
      (target as Record<string, unknown>)[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

/** A canvas with a recording context. */
function fakeCanvas(name: string, log: string[]): HTMLCanvasElement {
  const ctx = fakeContext(log);
  return { name, width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
}

const made: string[] = [];
const savedDocument = (globalThis as { document?: unknown }).document;
beforeAll(() => {
  let n = 0;
  (globalThis as { document?: unknown }).document = { createElement: () => fakeCanvas(`copy${n++}`, made) };
});
afterAll(() => {
  // As it was: gone again when it was not there (never left as `undefined` for the next file in the same process).
  if (savedDocument === undefined) delete (globalThis as { document?: unknown }).document;
  else (globalThis as { document?: unknown }).document = savedDocument;
});

/** A radar root whose --glare writes are kept. */
function fakeRoot(): { root: HTMLElement; glare: () => string } {
  const props = new Map<string, string>();
  const root = { style: { setProperty: (k: string, v: string) => props.set(k, v) } } as unknown as HTMLElement;
  return { root, glare: () => props.get("--glare") ?? "" };
}

describe("the radar's whiteout", () => {
  test("the look: the wash is the whiteout as it is (white at a full one); the afterimage only once captured, slight", () => {
    expect(glareLook(1, true)).toEqual({ wash: 1, bleach: 1, burn: 0.6, bloom: 1 });
    const partial = glareLook(0.4, true);
    expect(partial.wash).toBeCloseTo(0.4, 12);
    expect(partial.bleach).toBeCloseTo(0.64, 12);
    expect(partial.burn).toBeCloseTo(0.48, 12);
    expect(glareLook(0.4, false).burn).toBe(0);
    expect(glareLook(0, true)).toEqual({ wash: 0, bleach: 0, burn: 0, bloom: 0 });
    expect(glareLook(1.4, false).wash).toBe(1);
  });

  test("clear: nothing drawn; a flash: the frame captured, bleached, the afterimage burnt in, washed; it fades back to clear", () => {
    const log: string[] = [];
    const canvas = fakeCanvas("radar", log);
    const g = canvas.getContext("2d") as CanvasRenderingContext2D;
    const { root, glare } = fakeRoot();
    const write = new Writer();
    const radar = new RadarGlare();
    radar.apply(g, canvas, 336, root, write, 0);
    expect(log).toEqual([]);
    expect(glare()).toBe("0");
    // The pop: the whiteout jumps; this frame is kept as the afterimage.
    radar.apply(g, canvas, 336, root, write, 0.9);
    expect(radar.afterimage).toBe(true);
    expect(made.some((m) => m.startsWith("drawImage radar copy"))).toBe(true);
    const draws = log.filter((l) => l.startsWith("drawImage"));
    // This frame bleached; the afterimage over it, and its glow added.
    expect(draws).toHaveLength(3);
    expect(draws[0]).toMatch(/^drawImage copy\d copy 1 saturate\(0\.150\) brightness\(2\.100\) blur/);
    expect(draws[1]).toMatch(/^drawImage copy\d source-over 0\.6 blur/);
    expect(draws[2]).toMatch(/^drawImage copy\d lighter 0\.3 blur/);
    expect(log).toContain("stop 0 rgba(255, 255, 255, 0.900)");
    expect(log).toContain("fillRect");
    expect(glare()).toBe("0.900");
    // Fading: still washing, partly; the afterimage with it.
    log.length = 0;
    radar.apply(g, canvas, 336, root, write, 0.3);
    expect(log).toContain("stop 0 rgba(255, 255, 255, 0.300)");
    expect(log.find((l) => l.includes("source-over 0."))).toMatch(/source-over 0\.36/);
    // Gone: nothing drawn, the bloom off, the afterimage let go.
    log.length = 0;
    radar.apply(g, canvas, 336, root, write, GLARE_CLEAR / 2);
    expect(log).toEqual([]);
    expect(glare()).toBe("0");
    expect(radar.afterimage).toBe(false);
  });

  test("a partial flash washes it partly and burns in less", () => {
    const log: string[] = [];
    const canvas = fakeCanvas("radar", log);
    const g = canvas.getContext("2d") as CanvasRenderingContext2D;
    const { root, glare } = fakeRoot();
    const radar = new RadarGlare();
    radar.apply(g, canvas, 336, root, new Writer(), 0.35);
    expect(log).toContain("stop 0 rgba(255, 255, 255, 0.350)");
    expect(log.find((l) => l.includes("source-over 0."))).toMatch(/source-over 0\.42/);
    expect(glare()).toBe("0.350");
  });
});
