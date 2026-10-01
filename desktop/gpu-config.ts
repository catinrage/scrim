/**
 * The Chromium GPU switches the app starts with (desktop/main.ts adds them before Chromium reads its command line).
 * First draft for the experiments: `--gpu=bare` starts with none of them, so a run's own switches are all there are.
 */

/** A Chromium switch: its name, and its value when it has one. */
export type Switch = readonly [name: string, value?: string];

/** What the app asks the command line as Chromium has it so far. */
export interface CommandLine {
  has(name: string): boolean;
}

export function gpuSwitches(mode: string | null, cmd: CommandLine): Switch[] {
  if (mode === "bare") return [];
  const out: Switch[] = [];
  // WebGL on ANGLE's Vulkan backend, unless the command line names a backend itself (`--use-angle=d3d11` to compare).
  if (!cmd.has("use-angle")) out.push(["use-angle", "vulkan"]);
  out.push(["ignore-gpu-blocklist"], ["force_high_performance_gpu"]);
  return out;
}
