/**
 * Tier 4 static GLSL custom post-shader validator & `.scrimpack` `shaders/*.frag` security tests.
 */
import { describe, expect, test } from "bun:test";
import {
  MAX_CUSTOM_SHADER_BYTES,
  validateCustomPostShader,
} from "../src/render/shader-validator";
import {
  MAX_PACKAGE_SHADERS,
  normalizeClientPackPath,
  packClientBundle,
  parsePackageManifest,
  parsePackageShaders,
  unpackClientBundle,
} from "../src/packages";

const enc = new TextEncoder();

const GRAYSCALE_SHADER = `
// Pure Rec.709 noir grayscale
vec4 scrimPost(vec2 uv, vec4 color) {
  float g = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  return vec4(vec3(g), 1.0);
}
`;

const CRT_CURVATURE_SHADER = `
// @uniform curvature 0
// @uniform scanStrength 1
vec4 scrimPost(vec2 uv, vec4 color) {
  vec2 centered = uv * 2.0 - 1.0;
  float k = max(0.0, curvature.x);
  vec2 warped = centered * (1.0 + dot(centered, centered) * k);
  vec2 suv = warped * 0.5 + 0.5;
  vec3 c = sampleScene(suv).rgb;
  float line = 0.5 + 0.5 * sin(gl_FragCoord.y * 3.14159265);
  c *= 1.0 - clamp(scanStrength.x, 0.0, 1.0) * 0.3 * (1.0 - line);
  return vec4(c, 1.0);
}
`;

const SOBEL_EDGE_SHADER = `
#define EDGE_BOOST 1.5
vec4 scrimPost(vec2 uv, vec4 color) {
  vec2 px = 1.0 / max(uRes, vec2(1.0));
  vec3 gx = vec3(0.0);
  vec3 gy = vec3(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec3 s = sampleScene(uv + vec2(float(x), float(y)) * px).rgb;
      float wx = float(x) * (y == 0 ? 2.0 : 1.0);
      float wy = float(y) * (x == 0 ? 2.0 : 1.0);
      gx += s * wx;
      gy += s * wy;
    }
  }
  float edge = clamp(length(sqrt(gx * gx + gy * gy)) * EDGE_BOOST, 0.0, 1.0);
  return vec4(mix(color.rgb, vec3(0.05, 0.95, 0.75), edge), 1.0);
}
`;

const CHROMATIC_WAVE_SHADER = `
vec4 scrimPost(vec2 uv, vec4 color) {
  float wave = sin(uv.y * 24.0 + uTime * 4.0) * (0.004 + uCustom0.x * 0.01);
  float r = sampleScene(uv + vec2(wave, 0.0)).r;
  float g = sampleScene(uv).g;
  float b = sampleScene(uv - vec2(wave, 0.0)).b;
  vec3 glow = sampleBloom(uv).rgb * 0.15;
  return vec4(vec3(r, g, b) + glow, 1.0);
}
`;

describe("Tier 4 static GLSL shader validator", () => {
  test("accepts safe shaders (grayscale, CRT curvature, Sobel edge outline, chromatic wave)", () => {
    const gray = validateCustomPostShader(GRAYSCALE_SHADER);
    expect(gray.ok).toBe(true);
    if (gray.ok) {
      expect(gray.wrappedSource).toContain("#version 300 es");
      expect(gray.wrappedSource).toContain("uniform sampler2D uScene;");
      expect(gray.wrappedSource).toContain("uniform sampler2D uBloom;");
      expect(gray.wrappedSource).toContain("uniform float uTime;");
      expect(gray.wrappedSource).toContain("uniform vec2 uRes;");
      expect(gray.wrappedSource).toContain("uniform vec4 uCustom[16];");
      expect(gray.wrappedSource).toContain("vec4 sampleScene(vec2 uv)");
      expect(gray.wrappedSource).toContain("vec4 sampleBloom(vec2 uv)");
      expect(gray.textureFetches).toBe(0);
      expect(gray.maxLoopDepth).toBe(0);
    }

    const crt = validateCustomPostShader(CRT_CURVATURE_SHADER);
    expect(crt.ok).toBe(true);
    if (crt.ok) {
      expect(crt.uniformSlots.get("curvature")).toBe(0);
      expect(crt.uniformSlots.get("scanStrength")).toBe(1);
      expect(crt.wrappedSource).toContain("#define curvature uCustom[0]");
      expect(crt.textureFetches).toBe(1);
    }

    const sobel = validateCustomPostShader(SOBEL_EDGE_SHADER);
    expect(sobel.ok).toBe(true);
    if (sobel.ok) {
      expect(sobel.maxLoopDepth).toBe(2);
      expect(sobel.textureFetches).toBe(9);
    }

    const wave = validateCustomPostShader(CHROMATIC_WAVE_SHADER);
    expect(wave.ok).toBe(true);
    if (wave.ok) {
      expect(wave.textureFetches).toBe(4);
    }
  });

  test("rejects while, do-while, goto, and unbounded / non-constant / excessive for loops", () => {
    const badLoops = [
      `vec4 scrimPost(vec2 uv, vec4 color) { while (true) {} return color; }`,
      `vec4 scrimPost(vec2 uv, vec4 color) { do { color *= 0.9; } while (color.r > 0.1); return color; }`,
      `vec4 scrimPost(vec2 uv, vec4 color) { goto fail; return color; }`,
      `vec4 scrimPost(vec2 uv, vec4 color) { int n = int(uTime); for (int i = 0; i < n; i++) { color *= 0.99; } return color; }`,
      `vec4 scrimPost(vec2 uv, vec4 color) { for (int i = 0; i < 1000; i++) { color *= 0.999; } return color; }`,
      `vec4 scrimPost(vec2 uv, vec4 color) { for (;;) { break; } return color; }`,
      `vec4 scrimPost(vec2 uv, vec4 color) { for (int i = 0; i < 8; i++) { i--; } return color; }`,
      `vec4 scrimPost(vec2 uv, vec4 color) {
        for (int a = 0; a < 2; a++) {
          for (int b = 0; b < 2; b++) {
            for (int c = 0; c < 2; c++) { color *= 0.99; }
          }
        }
        return color;
      }`,
    ];
    for (const src of badLoops) {
      expect(validateCustomPostShader(src).ok).toBe(false);
    }
  });

  test("rejects forbidden directives, token pasting, macro smuggling, gl_FragDepth, discard in loops, and custom main/uniforms", () => {
    const badDirectives = [
      `#version 300 es\nvec4 scrimPost(vec2 uv, vec4 color) { return color; }`,
      `#extension GL_OES_standard_derivatives : enable\nvec4 scrimPost(vec2 uv, vec4 color) { return color; }`,
      `#pragma optimize(off)\nvec4 scrimPost(vec2 uv, vec4 color) { return color; }`,
      `#define CAT(a, b) a ## b\nvec4 scrimPost(vec2 uv, vec4 color) { return color; }`,
      `#define W while\nvec4 scrimPost(vec2 uv, vec4 color) { W(true){} return color; }`,
      `vec4 scrimPost(vec2 uv, vec4 color) { gl_FragDepth = 0.5; return color; }`,
      `vec4 scrimPost(vec2 uv, vec4 color) { for (int i = 0; i < 4; i++) { if (color.r < 0.1) discard; } return color; }`,
      `uniform float secret;\nvec4 scrimPost(vec2 uv, vec4 color) { return color * secret; }`,
      `void main() { outColor = vec4(1.0); }\nvec4 scrimPost(vec2 uv, vec4 color) { return color; }`,
    ];
    for (const src of badDirectives) {
      expect(validateCustomPostShader(src).ok).toBe(false);
    }
  });

  test("rejects excessive texture taps (direct, looped, or via helper), recursion, and oversized sources", () => {
    // 17 direct taps
    const seventeen = `vec4 scrimPost(vec2 uv, vec4 color) {
      vec4 c = vec4(0.0);
      ${Array.from({ length: 17 }, (_, i) => `c += sampleScene(uv + vec2(${(i * 0.001).toFixed(3)}, 0.0));`).join("\n")}
      return c / 17.0;
    }`;
    expect(validateCustomPostShader(seventeen).ok).toBe(false);

    // 5x5 = 25 taps inside nested loops
    const fiveByFive = `vec4 scrimPost(vec2 uv, vec4 color) {
      vec3 acc = vec3(0.0);
      for (int y = -2; y <= 2; y++) {
        for (int x = -2; x <= 2; x++) {
          acc += sampleScene(uv + vec2(float(x), float(y)) * 0.002).rgb;
        }
      }
      return vec4(acc / 25.0, 1.0);
    }`;
    expect(validateCustomPostShader(fiveByFive).ok).toBe(false);

    // Helper function called 10 times with 2 taps each = 20 taps > 16
    const helperBypass = `
    vec3 tap2(vec2 uv) { return (sampleScene(uv).rgb + sampleBloom(uv).rgb) * 0.5; }
    vec4 scrimPost(vec2 uv, vec4 color) {
      vec3 acc = vec3(0.0);
      for (int i = 0; i < 10; i++) { acc += tap2(uv); }
      return vec4(acc * 0.1, 1.0);
    }`;
    expect(validateCustomPostShader(helperBypass).ok).toBe(false);

    // Recursion
    const recursive = `
    vec3 rec(vec3 c) { return rec(c * 0.5); }
    vec4 scrimPost(vec2 uv, vec4 color) { return vec4(rec(color.rgb), 1.0); }`;
    expect(validateCustomPostShader(recursive).ok).toBe(false);

    // Oversized (> 24576 bytes)
    const huge = `vec4 scrimPost(vec2 uv, vec4 color) {\n${"// ".padEnd(MAX_CUSTOM_SHADER_BYTES + 64, "a")}\nreturn color;\n}`;
    expect(validateCustomPostShader(huge).ok).toBe(false);
  });
});

describe("package shaders/*.frag allowlist and .scrimpack integration", () => {
  test("allowlists shaders/*.frag, excludes .frag outside shaders/, and round-trips through .scrimpack", async () => {
    expect(normalizeClientPackPath("shaders/noir.frag")).toBe("shaders/noir.frag");
    expect(normalizeClientPackPath("evil.frag")).toBeNull();
    expect(normalizeClientPackPath("shaders/nested/deep.frag")).toBeNull();
    expect(normalizeClientPackPath("scripts/hack.frag")).toBeNull();

    const parsed = parsePackageManifest(
      "shader-pack",
      JSON.stringify({ id: "shader-pack", title: "Shader Pack", version: "1.0.0", baseMode: "tdm" }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const files = new Map<string, Uint8Array>([
      ["shaders/noir.frag", enc.encode(GRAYSCALE_SHADER)],
      ["shaders/crt.frag", enc.encode(CRT_CURVATURE_SHADER)],
      ["root.frag", enc.encode(GRAYSCALE_SHADER)],
    ]);

    const bundle = await packClientBundle(parsed.manifest, files);
    expect(bundle.files).toContain("shaders/noir.frag");
    expect(bundle.files).toContain("shaders/crt.frag");
    expect(bundle.files).not.toContain("root.frag");

    const unpacked = await unpackClientBundle(bundle.bytes, bundle.hash);
    expect(unpacked.shaders?.size).toBe(2);
    expect(unpacked.shaders?.get("noir")?.wrappedSource).toContain("#version 300 es");
    expect(unpacked.shaders?.get("crt")?.uniformSlots.get("curvature")).toBe(0);
  });

  test("enforces max 8 shaders per package and rejects invalid shader code", () => {
    const tooMany = new Map<string, Uint8Array>();
    for (let i = 0; i <= MAX_PACKAGE_SHADERS; i++) {
      tooMany.set(`shaders/s${i}.frag`, enc.encode(GRAYSCALE_SHADER));
    }
    expect(() => parsePackageShaders(tooMany)).toThrow(/maximum/i);

    const malicious = new Map<string, Uint8Array>([
      ["shaders/evil.frag", enc.encode("vec4 scrimPost(vec2 uv, vec4 c) { while(true){} return c; }")],
    ]);
    expect(() => parsePackageShaders(malicious)).toThrow(/failed validation/i);
  });
});
