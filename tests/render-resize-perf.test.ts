/**
 * Render target resize, BloomChain FBO reuse, and release-mode trackGpuMemory gating
 * (src/render/bloom.ts, src/render/gl.ts, src/render/renderer.ts).
 */
import { describe, expect, test } from "bun:test";
import { BLOOM_LEVELS, BloomChain } from "../src/render/bloom";
import { RenderTarget } from "../src/render/gl";
import { Renderer } from "../src/render/renderer";
import { fakeGl, fakeRenderer, withWindow } from "./fake-gl";

describe("render resize and GPU memory tracking overhead", () => {
  test("BloomChain.resize reuses existing RenderTarget FBOs in place instead of disposing and recreating", () => {
    const fake = fakeGl();
    const bloom = new BloomChain(fake.gl);
    bloom.resize(1280, 720);
    const createdInitial = fake.calls.filter((c) => c.name === "createFramebuffer").length;
    expect(createdInitial).toBe(BLOOM_LEVELS);
    const before = fake.calls.length;
    bloom.resize(1024, 576);
    bloom.resize(960, 540);
    const afterCalls = fake.calls.slice(before);
    expect(afterCalls.filter((c) => c.name === "deleteFramebuffer")).toHaveLength(0);
    expect(afterCalls.filter((c) => c.name === "createFramebuffer")).toHaveLength(0);
    expect(bloom.texture).toBeDefined();
  });

  test("RenderTarget verifies completeness on creation, skips synchronous checkFramebufferStatus on resize unless glDebug", () => {
    const fake = fakeGl();
    const gl = fake.gl;
    // Initial creation catches incomplete FBOs.
    const bad = fakeGl();
    (bad.gl as unknown as { checkFramebufferStatus: () => number }).checkFramebufferStatus = () => 0x8cd6;
    expect(() => new RenderTarget(bad.gl, 16, 16, bad.gl.RGBA16F, bad.gl.RGBA, bad.gl.HALF_FLOAT)).toThrow(/Framebuffer incomplete/);

    // Normal creation checks status once.
    const rt = new RenderTarget(gl, 64, 64, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true);
    expect(fake.calls.filter((c) => c.name === "checkFramebufferStatus")).toHaveLength(1);

    // Adaptive resize of an already-complete FBO of the same format must NOT stall on checkFramebufferStatus.
    const beforeResize = fake.calls.length;
    rt.resize(128, 72);
    rt.resize(96, 54);
    expect(fake.calls.slice(beforeResize).filter((c) => c.name === "checkFramebufferStatus")).toHaveLength(0);
    rt.dispose();
  });

  test("Renderer skips checkFramebufferStatus on adaptive resize by default, and enables it under glDebug", () => {
    const normal = fakeRenderer({ eager: true });
    const nBefore = normal.fake.calls.length;
    normal.renderer.renderScale = 0.8;
    withWindow(() => normal.renderer.resize());
    expect(normal.fake.calls.slice(nBefore).filter((c) => c.name === "checkFramebufferStatus")).toHaveLength(0);
    expect(normal.fake.calls.slice(nBefore).filter((c) => c.name === "deleteFramebuffer")).toHaveLength(0);

    const debug = fakeRenderer({ eager: true, glDebug: true });
    const dBefore = debug.fake.calls.length;
    debug.renderer.renderScale = 0.8;
    withWindow(() => debug.renderer.resize());
    expect(debug.fake.calls.slice(dBefore).filter((c) => c.name === "checkFramebufferStatus").length).toBeGreaterThan(0);
  });

  test("Renderer gates trackGpuMemory(gl) behind SCRIM_DEBUG_API so release builds do not wrap GL upload calls", () => {
    const prev = globalThis.SCRIM_DEBUG_API;
    try {
      globalThis.SCRIM_DEBUG_API = false;
      const fake = fakeGl();
      const origTexImage2D = fake.gl.texImage2D;
      const origBufferData = fake.gl.bufferData;
      const canvas = { getContext: () => fake.gl, clientWidth: 1280, clientHeight: 720, width: 0, height: 0 } as unknown as HTMLCanvasElement;
      const renderer = withWindow(() => new Renderer(canvas, { eager: true }));
      // Release build must leave hot GL upload methods unwrapped.
      expect(fake.gl.texImage2D).toBe(origTexImage2D);
      expect(fake.gl.bufferData).toBe(origBufferData);
      const snap = renderer.gpuMemory.snapshot();
      expect(snap.buffers).toBe(0);
      expect(Number.isFinite(snap.total)).toBe(true);
    } finally {
      if (prev === undefined) delete (globalThis as Record<string, unknown>).SCRIM_DEBUG_API;
      else globalThis.SCRIM_DEBUG_API = prev;
    }
  });
});
