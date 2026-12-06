import { describe, expect, test } from "bun:test";
import { chunkFiles, isBunRuntimeCrash, WIN_ISOLATED_FILES } from "../tools/test-shard";

describe("CI test sharding helpers (tools/test-shard.ts)", () => {
  test("chunkFiles splits files cleanly, preserves order, and isolates specified files", () => {
    expect(chunkFiles([], 32)).toEqual([]);
    expect(chunkFiles(["a", "b", "c"], 0)).toEqual([["a", "b", "c"]]);
    expect(chunkFiles(["a", "b", "c", "d", "e"], 2)).toEqual([["a", "b"], ["c", "d"], ["e"]]);
    expect(chunkFiles(["a", "b", "c"], 10)).toEqual([["a", "b", "c"]]);
    expect(chunkFiles(["a", "b", "tests/desktop-lane.test.ts", "c", "d"], 10, WIN_ISOLATED_FILES)).toEqual([
      ["a", "b"],
      ["tests/desktop-lane.test.ts"],
      ["c", "d"],
    ]);
  });

  test("isBunRuntimeCrash matches only native Bun panics, never normal test failures", () => {
    expect(isBunRuntimeCrash("panic(main thread): Segmentation fault at address 0xFFFFFFFFFFFFFFFF")).toBe(true);
    expect(isBunRuntimeCrash("oh no: Bun has crashed. This indicates a bug in Bun, not your code.")).toBe(true);
    expect(isBunRuntimeCrash("(fail) expected 1 to be 2\nError: expect(received).toBe(expected)")).toBe(false);
    expect(isBunRuntimeCrash("")).toBe(false);
  });
});
