import { describe, expect, test } from "bun:test";
import { FALL_BACK_WITHIN_MS, fallbackText, GPU_FALLBACK_FILE, gpuPlan, gpuTrouble, onTrouble, parseFallback, switchText, type GpuPlanInput } from "../desktop/gpu-config";

/** A command line with these switches on it already. */
const commandLine = (switches: Readonly<Record<string, string>> = {}) => ({ has: (name: string) => name in switches, value: (name: string) => switches[name] ?? "" });
const input = (o: Partial<GpuPlanInput> = {}): GpuPlanInput => ({ override: null, commandLine: commandLine(), fallback: null, build: "abc1234 2026-10-01 20:00 UTC", platform: "win32", ...o });
const names = (o: Partial<GpuPlanInput> = {}): string => switchText(gpuPlan(input(o)).switches);

describe("the desktop app's GPU backend (desktop/gpu-config.ts)", () => {
  test("by itself the app runs on Vulkan, with the GPU process outside the sandbox: inside it the window is composited in software", () => {
    const plan = gpuPlan(input());
    expect(plan.backend).toBe("vulkan");
    expect(plan.own).toBe(true);
    expect(switchText(plan.switches)).toBe("--use-angle=vulkan --ignore-gpu-blocklist --force_high_performance_gpu --disable-gpu-sandbox");
  });

  test("the sandbox is left alone where the window is not another process's to the driver (not Windows)", () => {
    expect(names({ platform: "darwin", override: "vulkan" })).toBe("--use-angle=vulkan --ignore-gpu-blocklist --force_high_performance_gpu");
    expect(names({ platform: "linux", override: "vulkan" })).toBe("--use-angle=vulkan --ignore-gpu-blocklist --force_high_performance_gpu");
  });

  test("on Linux and macOS the app chooses Chromium's own backend (OpenGL / Metal): no FXC to wait for there", () => {
    const linux = gpuPlan(input({ platform: "linux" }));
    expect([linux.backend, linux.own, switchText(linux.switches)]).toEqual(["default", true, "--ignore-gpu-blocklist --force_high_performance_gpu"]);
    expect(linux.why).toContain("OpenGL");
    const mac = gpuPlan(input({ platform: "darwin" }));
    expect([mac.backend, mac.own, switchText(mac.switches)]).toEqual(["default", true, "--ignore-gpu-blocklist --force_high_performance_gpu"]);
    expect(mac.why).toContain("Metal");
  });

  test("a profile that remembers Vulkan's trouble with this build starts on Chromium's own backend, sandboxed", () => {
    const fallback = { build: "abc1234 2026-10-01 20:00 UTC", trouble: "the window is composited in software (gpu_compositing: disabled_software)" };
    const plan = gpuPlan(input({ fallback }));
    expect(plan.backend).toBe("default");
    expect(plan.own).toBe(true);
    expect(switchText(plan.switches)).toBe("--ignore-gpu-blocklist --force_high_performance_gpu");
    expect(plan.why).toContain("composited in software");
    // A later build of the app tries Vulkan again.
    expect(gpuPlan(input({ fallback: { ...fallback, build: "an older build" } })).backend).toBe("vulkan");
  });

  test("a backend named on the command line is the backend: the app adds only what goes with it", () => {
    const d3d11 = gpuPlan(input({ commandLine: commandLine({ "use-angle": "d3d11" }) }));
    expect([d3d11.backend, d3d11.own]).toEqual(["custom", false]);
    expect(switchText(d3d11.switches)).toBe("--ignore-gpu-blocklist --force_high_performance_gpu");
    expect(d3d11.why).toContain("--use-angle=d3d11");
    // Vulkan asked for by name needs its unsandboxed GPU process as much as Vulkan chosen.
    expect(names({ commandLine: commandLine({ "use-angle": "vulkan" }) })).toBe("--ignore-gpu-blocklist --force_high_performance_gpu --disable-gpu-sandbox");
    // It wins over what the profile remembers and over --gpu.
    expect(gpuPlan(input({ commandLine: commandLine({ "use-angle": "gl" }), override: "vulkan" })).backend).toBe("custom");
  });

  test("--gpu insists on a backend, whatever the profile remembers; --gpu=bare adds no switch at all", () => {
    const fallback = { build: input().build, trouble: "x" };
    expect(gpuPlan(input({ override: "vulkan", fallback }))).toMatchObject({ backend: "vulkan", own: false });
    expect(names({ override: "vulkan", fallback })).toContain("--use-angle=vulkan");
    expect(gpuPlan(input({ override: "default" }))).toMatchObject({ backend: "default", own: false });
    expect(names({ override: "default" })).toBe("--ignore-gpu-blocklist --force_high_performance_gpu");
    expect(gpuPlan(input({ override: "bare", commandLine: commandLine({ "use-angle": "vulkan" }) }))).toMatchObject({ backend: "bare", own: false, switches: [] });
  });

  test("trouble: the window composited in software, or WebGL not drawn straight to the screen by the GPU", () => {
    expect(gpuTrouble({ gpu_compositing: "enabled", webgl: "enabled", webgl2: "enabled" })).toBeNull();
    // What `--use-angle=vulkan` alone gave on the owner's laptop.
    expect(gpuTrouble({ gpu_compositing: "disabled_software", webgl: "enabled_readback" })).toContain("composited in software");
    expect(gpuTrouble({ gpu_compositing: "enabled", webgl: "unavailable_software" })).toContain("webgl: unavailable_software");
    expect(gpuTrouble({ gpu_compositing: "enabled", webgl: "enabled", webgl2: "disabled_off" })).toContain("webgl2: disabled_off");
    // A status Chromium does not report is not trouble.
    expect(gpuTrouble({})).toBeNull();
  });

  test("the trouble is remembered in the profile as JSON, and read back; anything else in the file is no memory", () => {
    const fallback = { build: "abc1234", trouble: "the window is composited in software (gpu_compositing: disabled_software)" };
    expect(parseFallback(fallbackText(fallback))).toEqual(fallback);
    expect(GPU_FALLBACK_FILE).toBe("gpu-fallback.json");
    for (const bad of [null, "", "{", "[]", "null", '"vulkan"', '{"build":1,"trouble":"x"}', '{"build":"x"}']) expect(parseFallback(bad)).toBeNull();
  });

  test("the app leaves Vulkan by itself only when it chose it, and only for trouble seen while it is still loading", () => {
    const own = gpuPlan(input());
    const trouble = "the window is composited in software (gpu_compositing: disabled_software)";
    expect(onTrouble(own, trouble, 1500, false)).toBe("fall-back");
    // Later trouble (a driver reset in the middle of a game, the GPU process going as the app quits) costs nothing.
    expect(onTrouble(own, trouble, FALL_BACK_WITHIN_MS + 1, false)).toBe("nothing");
    expect(onTrouble(own, null, 1500, false)).toBe("nothing");
    // A test run reports what it sees.
    expect(onTrouble(own, trouble, 1500, true)).toBe("nothing");
    // Asked for by name (it would be chosen again after a restart: a loop), or already on the backend fallen back to.
    expect(onTrouble(gpuPlan(input({ override: "vulkan" })), trouble, 1500, false)).toBe("nothing");
    expect(onTrouble(gpuPlan(input({ commandLine: commandLine({ "use-angle": "vulkan" }) })), trouble, 1500, false)).toBe("nothing");
    expect(onTrouble(gpuPlan(input({ fallback: { build: input().build, trouble } })), trouble, 1500, false)).toBe("nothing");
  });

  test("after falling back, the next start is not on Vulkan: no second restart", () => {
    const first = gpuPlan(input());
    const trouble = gpuTrouble({ gpu_compositing: "disabled_software", webgl: "enabled_readback" })!;
    expect(onTrouble(first, trouble, 2000, false)).toBe("fall-back");
    const next = gpuPlan(input({ fallback: parseFallback(fallbackText({ build: input().build, trouble })) }));
    expect(next.backend).toBe("default");
    expect(onTrouble(next, trouble, 2000, false)).toBe("nothing");
  });
});
