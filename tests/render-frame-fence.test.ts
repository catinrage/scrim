/**
 * The frame fence (render/frame-fence.ts; shell.md SH.3): the GPU's own word
 * that what it was asked to draw is drawn — a sync object after the frame,
 * read once a frame and never waited on, and let go of as soon as it is
 * passed.
 */
import { describe, expect, test } from "bun:test";
import { FrameFence } from "../src/render/frame-fence";

/** A context with sync objects, as far as the fence uses one: what it was asked, and how many syncs are live. */
function syncGl() {
  const calls: string[] = [];
  const state = { live: 0, signaled: false, lost: false };
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    SYNC_STATUS: 0x9114,
    SIGNALED: 0x9119,
    UNSIGNALED: 0x9118,
    fenceSync(condition: number, flags: number) {
      calls.push(`fenceSync ${condition === gl.SYNC_GPU_COMMANDS_COMPLETE ? "commands complete" : condition} ${flags}`);
      state.live++;
      return { sync: calls.length };
    },
    flush: () => void calls.push("flush"),
    getSyncParameter(_sync: unknown, name: number) {
      calls.push(`getSyncParameter ${name === gl.SYNC_STATUS ? "status" : name}`);
      return state.signaled ? gl.SIGNALED : gl.UNSIGNALED;
    },
    deleteSync: () => void state.live--,
    isContextLost: () => state.lost,
  };
  return { gl: gl as unknown as WebGL2RenderingContext, calls, state };
}

describe("the frame fence", () => {
  test("with nothing marked there is nothing to wait for", () => {
    const { gl, calls } = syncGl();
    expect(new FrameFence(gl).passed).toBe(true);
    expect(calls).toEqual([]);
  });

  test("a mark is a sync after everything asked for, flushed; it is passed once the GPU signals it, and then let go", () => {
    const { gl, calls, state } = syncGl();
    const fence = new FrameFence(gl);
    fence.mark();
    expect(calls).toEqual(["fenceSync commands complete 0", "flush"]);
    expect([fence.passed, fence.passed, state.live]).toEqual([false, false, 1]);
    state.signaled = true;
    expect([fence.passed, state.live]).toEqual([true, 0]);
    // Passed stays passed, and asks the context nothing more.
    const asked = calls.length;
    expect([fence.passed, calls.length]).toEqual([true, asked]);
  });

  test("a new mark takes the place of one not yet passed: one sync at a time", () => {
    const { gl, state } = syncGl();
    const fence = new FrameFence(gl);
    fence.mark();
    fence.mark();
    fence.mark();
    expect([state.live, fence.passed]).toEqual([1, false]);
    state.signaled = true;
    expect([fence.passed, state.live]).toEqual([true, 0]);
  });

  test("a lost context draws nothing more: the fence is passed, and none is put up", () => {
    const { gl, calls, state } = syncGl();
    const fence = new FrameFence(gl);
    fence.mark();
    state.lost = true;
    expect([fence.passed, state.live]).toEqual([true, 0]);
    const asked = calls.length;
    fence.mark();
    expect([fence.passed, calls.length, state.live]).toEqual([true, asked, 0]);
  });

  test("a context without sync objects (the tests' fake) has nothing to wait for", () => {
    const calls: string[] = [];
    const gl = { isContextLost: () => false, flush: () => void calls.push("flush") } as unknown as WebGL2RenderingContext;
    const fence = new FrameFence(gl);
    fence.mark();
    expect([fence.passed, calls]).toEqual([true, []]);
  });
});
