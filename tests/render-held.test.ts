/**
 * A frame held behind a menu (PostParams.hold; docs/plan/milestones/shell.md
 * SH.6: "dimmed and blurred by the game's own post-processing rather than a
 * grey sheet"): the bloom's chain carries the whole frame then, out of focus,
 * and the composite shows it in the sharp one's place, darker.
 */
import { describe, expect, test } from "bun:test";
import { createPost, resetTransientPost } from "../src/client/post";
import { BLOOM_LEVELS, HELD_LEVELS, HELD_WEIGHTS, heldChain } from "../src/render/bloom";
import { COMPOSITE_FS } from "../src/render/glsl/post";

describe("the frame held behind a menu", () => {
  test("at rest the bloom's chain is the bloom's own: its levels, its bright pass, every level added whole", () => {
    for (const levels of [4, 5, 6]) {
      const c = heldChain(0, levels, 1);
      expect([c.levels, c.threshold, [...c.weights]]).toEqual([levels, 1, new Array<number>(levels).fill(1)]);
    }
    // Night vision's lowered bright pass stays its own.
    expect(heldChain(0, 6, 0.35).threshold).toBe(0.35);
  });

  test("held, the chain carries the whole frame — no bright pass — weighed toward its middle levels, and says its share of the sum", () => {
    const c = heldChain(1, 6, 1);
    expect([c.levels, c.threshold, [...c.weights]]).toEqual([6, 0, [...HELD_WEIGHTS]]);
    // What each level comes to in the first one's sum: the level's weight times those above it.
    const parts = [1, 4, 12, 18, 9, 2.7];
    const total = parts.reduce((a, b) => a + b, 0);
    expect(c.share).toBeCloseTo(1 / total, 12);
    // The third and fourth levels (an eighth and a sixteenth of the frame) are most of the picture; the sharpest the least.
    expect((parts[2]! + parts[3]!) / total).toBeGreaterThan(0.6);
    expect(parts[0]! / total).toBeLessThan(0.03);
    // A tight bloom — or none at all — still blurs through enough levels to be smooth.
    for (const levels of [0, 1, 4]) expect(heldChain(1, levels, 1).levels).toBe(HELD_LEVELS);
    expect(heldChain(1, 4, 1).share).toBeCloseTo(1 / 35, 12);
    expect(heldChain(1, 99, 1).levels).toBe(BLOOM_LEVELS);
  });

  test("between the two it is eased: a menu comes up without a jump", () => {
    let last = heldChain(0, 6, 1);
    for (let h = 0.1; h <= 1.0001; h += 0.1) {
      const c = heldChain(h, 6, 1);
      expect(c.threshold).toBeLessThan(last.threshold);
      expect(c.weights[1]!).toBeGreaterThan(last.weights[1]!);
      expect(c.weights[5]!).toBeLessThan(last.weights[5]!);
      last = { ...c, weights: [...c.weights] };
    }
    // Out of range is the nearest end.
    expect(heldChain(7, 6, 1).share).toBe(heldChain(1, 6, 1).share);
    expect(heldChain(-1, 6, 1).threshold).toBe(1);
    // The list handed in is the one filled (no allocation a frame).
    const out: number[] = [];
    expect(heldChain(0.5, 5, 1, out).weights).toBe(out);
    expect(out).toHaveLength(5);
  });

  test("the hold is a layer of the frame like the others: raised by whoever shows a menu, gone the frame nobody does", () => {
    const post = createPost();
    post.hold = 0.8;
    resetTransientPost(post);
    expect(post.hold).toBe(0);
  });

  test("the composite shows the chain's frame in the sharp one's place, darker and a little greyer", () => {
    expect(COMPOSITE_FS).toContain("float held = uPost10.z;");
    expect(COMPOSITE_FS).toContain("col = col * (1.0 - held) + texture(uBloom, uv).rgb * mix(uPost.y * (1.0 + uPost7.x * 1.5), uPost10.w, held);");
    expect(COMPOSITE_FS).toContain("col *= uPost.x * (1.0 - HELD_DIM * held);");
    expect(COMPOSITE_FS).toContain("col = mix(col, vec3(luma), HELD_GREY * held);");
  });
});
