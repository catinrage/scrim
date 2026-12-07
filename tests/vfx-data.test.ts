import { describe, expect, test } from "bun:test";
import { AddonFolder, type AddonFs } from "../desktop/addons";
import { parseLocalPackagePayload } from "../src/client/addons";
import { cleanToolsProjectPath } from "../src/client/desktop-api";
import {
  allPackageVfxRecipes,
  findPackageVfxRecipe,
  installCustomVfx,
  MAX_VFX_LAYERS,
  MAX_VFX_RECIPES,
  packClientBundle,
  parsePackageManifest,
  parseVfxData,
  unpackClientBundle,
} from "../src/packages";

const enc = new TextEncoder();

describe("Data-Driven VFX Recipes (`data/vfx.json`, src/packages/vfx.ts)", () => {
  test("parses valid multi-layer recipes across all layer kinds, particle shapes, and decal styles", () => {
    const raw = JSON.stringify([
      {
        id: "arcane-nova",
        layers: [
          {
            kind: "particles",
            count: 24,
            shape: "spark",
            speed: [2, 6],
            spread: 3.14,
            gravity: 4,
            drag: 1.5,
            life: [0.3, 0.8],
            sizeStart: 0.08,
            sizeEnd: 0.02,
            colorStart: "#44AAFF",
            colorEnd: "#FFFFFF",
            emissive: 2.2,
            z: 0.5,
            zSpeed: [0.5, 2.5],
            radius: 0.4,
          },
          { kind: "particles", count: 6, shape: "smoke", speed: [0.5, 1.5], life: [0.8, 1.4], sizeStart: 0.3, sizeEnd: 1.2, colorStart: "#334455" },
          { kind: "particles", count: 8, shape: "shard", speed: [3, 5], life: [0.6, 1.0], sizeStart: 0.1, sizeEnd: 0.08, colorStart: "#8899aa" },
          { kind: "shock", radius: 6, strength: 0.8, duration: 0.45, color: "#66CCFF" },
          { kind: "light", color: "#55bbff", radius: 10, intensity: 4, duration: 0.5, z: 1.4, flicker: 0.25 },
          { kind: "beam", width: 0.12, color: "#33ccff", colorEnd: "#ff55aa", glow: 2.0, jitter: 0.35, duration: 0.35 },
          { kind: "decal", style: "rune", radius: 2.5, color: "#44aaff", duration: 6 },
          { kind: "decal", style: "scorch", radius: 1.8, color: "#141010" },
        ],
      },
      {
        id: "plasma-hit",
        layers: [
          { kind: "particles", count: 4, shape: "orb", speed: [0, 1], life: [0.2, 0.4], sizeStart: 0.2, sizeEnd: 0.05, colorStart: "#00ffaa" },
          { kind: "particles", count: 2, shape: "ring", speed: [0, 0], life: [0.3, 0.3], sizeStart: 0.2, sizeEnd: 1.5, colorStart: "#00ffaa" },
          { kind: "particles", count: 8, shape: "streak", speed: [4, 8], life: [0.15, 0.3], sizeStart: 0.05, sizeEnd: 0.01, colorStart: "#aaffdd" },
          { kind: "decal", style: "crack", radius: 1.2, color: "#222222" },
          { kind: "decal", style: "splat", radius: 0.9, color: "#00cc88" },
          { kind: "decal", style: "ring", radius: 1.4, color: "#00ffaa", duration: 2 },
        ],
      },
    ]);

    const recipes = parseVfxData(raw);
    expect(recipes).toHaveLength(2);
    expect(recipes[0]!.id).toBe("arcane-nova");
    expect(recipes[0]!.layers).toHaveLength(8);
    expect(recipes[0]!.layers[0]!).toMatchObject({ kind: "particles", count: 24, shape: "spark", colorStart: "#44aaff", colorEnd: "#ffffff" });
    expect(recipes[0]!.layers[3]!).toMatchObject({ kind: "shock", radius: 6, color: "#66ccff" });
    expect(recipes[0]!.layers[4]!).toMatchObject({ kind: "light", color: "#55bbff", flicker: 0.25 });
    expect(recipes[0]!.layers[5]!).toMatchObject({ kind: "beam", width: 0.12, jitter: 0.35 });
    expect(recipes[0]!.layers[6]!).toMatchObject({ kind: "decal", style: "rune", radius: 2.5 });

    // Wrapped object forms ({ recipes: [...] } and { vfx: [...] }) also parse identically.
    const wrappedA = parseVfxData(JSON.stringify({ recipes: [{ id: "ok-a", layers: [{ kind: "shock", radius: 3 }] }] }));
    const wrappedB = parseVfxData(JSON.stringify({ vfx: [{ id: "ok-b", layers: [{ kind: "shock", radius: 3 }] }] }));
    expect(wrappedA[0]!.id).toBe("ok-a");
    expect(wrappedB[0]!.id).toBe("ok-b");
  });

  test("clamps out-of-range finite numeric values and normalizes reversed [min, max] tuples", () => {
    const recipes = parseVfxData(
      JSON.stringify([
        {
          id: "clamped-fx",
          layers: [
            {
              kind: "particles",
              count: 999,
              shape: "spark",
              speed: [120, -5],
              spread: 99,
              gravity: -999,
              drag: 100,
              life: [50, 0.001],
              sizeStart: 99,
              sizeEnd: -4,
              colorStart: "#ff0000",
              emissive: 99,
              z: 50,
              zSpeed: [90, -90],
              radius: 999,
            },
            { kind: "shock", radius: 500, strength: 20, duration: 99 },
            { kind: "light", color: "#ff8800", radius: 200, intensity: 100, duration: 99, z: 40, flicker: 5 },
            { kind: "beam", width: 10, color: "#00ffff", glow: 99, jitter: 50, duration: 99 },
            { kind: "decal", style: "scorch", radius: 99, color: "#111111", duration: 999 },
          ],
        },
      ]),
    );
    const layers = recipes[0]!.layers;
    expect(layers[0]).toMatchObject({
      count: 64,
      speed: [0, 60],
      gravity: -50,
      drag: 30,
      life: [0.02, 15],
      sizeStart: 12,
      sizeEnd: 0,
      emissive: 8,
      z: 8,
      zSpeed: [-30, 30],
      radius: 20,
    });
    expect(layers[1]).toMatchObject({ radius: 30, strength: 4, duration: 5 });
    expect(layers[2]).toMatchObject({ radius: 40, intensity: 12, duration: 15, z: 8, flicker: 1 });
    expect(layers[3]).toMatchObject({ width: 2, glow: 6, jitter: 2, duration: 10 });
    expect(layers[4]).toMatchObject({ radius: 20, duration: 120 });
  });

  test("rejects malformed JSON, prototype pollution, bad ids/layers, duplicates, and count caps", () => {
    expect(() => parseVfxData("")).toThrow(/empty/);
    expect(() => parseVfxData("{not json")).toThrow();
    expect(() => parseVfxData('{"__proto__":{"x":1}}')).toThrow(/reserved key/);
    expect(() => parseVfxData(JSON.stringify({ nope: [] }))).toThrow(/expected an array/);
    expect(() => parseVfxData(JSON.stringify([{ id: "BAD ID", layers: [{ kind: "shock", radius: 2 }] }]))).toThrow(/id/);
    expect(() => parseVfxData(JSON.stringify([{ id: "empty", layers: [] }]))).toThrow(/1..8 layers/);
    expect(() => parseVfxData(JSON.stringify([{ id: "dup", layers: [{ kind: "shock", radius: 2 }] }, { id: "dup", layers: [{ kind: "shock", radius: 2 }] }]))).toThrow(/duplicate/);
    expect(() => parseVfxData(JSON.stringify([{ id: "bad-kind", layers: [{ kind: "voxel", radius: 2 }] }]))).toThrow(/not supported/);
    expect(() => parseVfxData(JSON.stringify([{ id: "bad-shape", layers: [{ kind: "particles", count: 4, shape: "cube", speed: [1, 2], life: [1, 2], sizeStart: 1, sizeEnd: 1, colorStart: "#ffffff" }] }]))).toThrow(/shape/);
    expect(() => parseVfxData(JSON.stringify([{ id: "bad-style", layers: [{ kind: "decal", style: "spray", radius: 1, color: "#ffffff" }] }]))).toThrow(/style/);
    expect(() => parseVfxData(JSON.stringify([{ id: "bad-color", layers: [{ kind: "light", color: "blue", radius: 4 }] }]))).toThrow(/hex color/);
    expect(() => parseVfxData(JSON.stringify([{ id: "bad-num", layers: [{ kind: "shock", radius: "big" }] }]))).toThrow(/finite number/);
    expect(() => parseVfxData(JSON.stringify([{ id: "extra-key", layers: [{ kind: "shock", radius: 2, evil: true }] }]))).toThrow(/unknown property/);

    // Exceeding MAX_VFX_LAYERS (8) per recipe
    const nineLayers = Array.from({ length: MAX_VFX_LAYERS + 1 }, () => ({ kind: "shock", radius: 2 }));
    expect(() => parseVfxData(JSON.stringify([{ id: "too-many-layers", layers: nineLayers }]))).toThrow(/1..8 layers/);

    // Exceeding MAX_VFX_RECIPES (64) per package
    const sixtyFive = Array.from({ length: MAX_VFX_RECIPES + 1 }, (_, i) => ({
      id: `fx-${i}`,
      layers: [{ kind: "shock", radius: 2 }],
    }));
    expect(() => parseVfxData(JSON.stringify(sixtyFive))).toThrow(/up to 64/);
  });

  test("installCustomVfx stacks per match and restores cleanly on teardown", () => {
    const [a] = parseVfxData(JSON.stringify([{ id: "stack-fx", layers: [{ kind: "shock", radius: 2 }] }]));
    const [b] = parseVfxData(JSON.stringify([{ id: "stack-fx", layers: [{ kind: "shock", radius: 7 }] }]));
    expect(findPackageVfxRecipe("stack-fx")).toBeUndefined();
    const offA = installCustomVfx([a!]);
    expect(findPackageVfxRecipe("stack-fx")?.layers[0]).toMatchObject({ radius: 2 });
    const offB = installCustomVfx([b!]);
    expect(findPackageVfxRecipe("stack-fx")?.layers[0]).toMatchObject({ radius: 7 });
    expect(allPackageVfxRecipes().some((r) => r.id === "stack-fx")).toBe(true);
    offB();
    offB(); // idempotent
    expect(findPackageVfxRecipe("stack-fx")?.layers[0]).toMatchObject({ radius: 2 });
    offA();
    expect(findPackageVfxRecipe("stack-fx")).toBeUndefined();
  });

  test("wires data/vfx.json through scrim.json manifest, .scrimpack pack/unpack, client payload, and desktop AddonFolder", async () => {
    const manifestJson = JSON.stringify({
      id: "vfx-pack",
      title: "VFX Pack",
      version: "1.0.0",
      baseMode: "tdm",
      data: { vfx: "data/vfx.json" },
    });
    const parsed = parsePackageManifest("vfx-pack", manifestJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.manifest.data?.vfx).toBe("data/vfx.json");

    const vfxJson = JSON.stringify([
      { id: "nova", layers: [{ kind: "shock", radius: 4, color: "#ffaa00" }, { kind: "light", color: "#ffaa00", radius: 8 }] },
    ]);

    // .scrimpack pack/unpack roundtrip
    const packed = await packClientBundle(
      parsed.manifest,
      new Map([
        ["scrim.json", enc.encode(manifestJson)],
        ["data/vfx.json", enc.encode(vfxJson)],
        ["scripts/server.ts", enc.encode("export const secret = 1;")],
      ]),
    );
    expect(packed.files).toEqual(["data/vfx.json", "scrim.json"]);
    const unpacked = await unpackClientBundle(packed.bytes, packed.hash);
    expect(unpacked.data?.vfx).toHaveLength(1);
    expect(unpacked.data?.vfx?.[0]?.id).toBe("nova");

    // Local client payload parsing + Tools allowlist
    const local = parseLocalPackagePayload({ vfxJson });
    expect(local.data?.vfx?.[0]?.id).toBe("nova");
    expect(cleanToolsProjectPath("data/vfx.json")).toBe("data/vfx.json");

    // Desktop AddonFolder reads & validates data/vfx.json
    const files = new Map<string, string>([
      ["/addons/vfx-pack/scrim.json", manifestJson],
      ["/addons/vfx-pack/data/vfx.json", vfxJson],
    ]);
    const dirs = new Set(["/addons", "/addons/vfx-pack", "/addons/vfx-pack/data"]);
    const fs: AddonFs = {
      exists: (p) => files.has(p) || dirs.has(p),
      files: () => [],
      dirs: (p) => (p === "/addons" ? ["vfx-pack"] : []),
      isDir: (p) => dirs.has(p),
      isSymlink: () => false,
      size: (p) => (files.has(p) ? Buffer.byteLength(files.get(p)!, "utf8") : Number.POSITIVE_INFINITY),
      read: (p) => files.get(p) ?? null,
      mkdir: (p) => void dirs.add(p),
      write: (p, text) => void files.set(p, text),
    };
    const folder = new AddonFolder("/addons", fs, (...parts) => parts.join("/"), null);
    expect(folder.packageData("vfx-pack")?.vfxJson).toBe(vfxJson);
    expect(folder.readProject("vfx-pack")?.vfxJson).toBe(vfxJson);
    expect(folder.writeProjectFile("vfx-pack", "data/vfx.json", '[{"id":"bad","layers":[]}]').ok).toBe(false);
    expect(folder.writeProjectFile("vfx-pack", "data/vfx.json", vfxJson).ok).toBe(true);
  });
});
