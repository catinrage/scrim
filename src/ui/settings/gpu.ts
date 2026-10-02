/**
 * The Video tab's small print (shell.md SH.4: "the detected GPU and backend
 * as a line of small print"): what the renderer says it draws with — the
 * GPU's name, and the backend under it (the desktop app's is Vulkan, a
 * browser's on Windows Direct3D 11) with the size the world is drawn at. Pure
 * (`gpuFacts`); the page's own figures are read through the perf track's
 * debug helpers, as the frame stats card reads them (ui/gpu-readout.ts), so
 * the UI needs no handle on the renderer.
 */
import { DEBUG_EXT } from "../../client/debug-ext";

export interface GpuInfo {
  /** The renderer string (WEBGL_debug_renderer_info's unmasked one). */
  readonly gpu: string;
  /** The drawing buffer (px): the size the world is drawn at. */
  readonly width: number;
  readonly height: number;
}

/** A device's name without the noise drivers put round it: its id in brackets, the API it speaks, the bus. */
function tidy(name: string): string {
  return name
    .replace(/\(0x[0-9a-f]+\)/gi, "")
    .replace(/\b(Direct3D ?\d+\w*|vs_\d_\d|ps_\d_\d|D3D\d+)\b/gi, "")
    .replace(/\/PCIe\/SSE2|\(TM\)|\(R\)/gi, "")
    .replace(/\s+/g, " ")
    .replace(/^\((.*)\)$/, "$1")
    .trim();
}

/** The GPU's name and the backend it is drawn through, from the renderer string. */
export function gpuName(renderer: string): { gpu: string; backend: string } {
  const angle = /^ANGLE \((.*)\)$/.exec(renderer.trim());
  if (!angle) return { gpu: tidy(renderer) || "Unknown GPU", backend: "WebGL" };
  // "Vendor, Device, Driver": the device may hold commas of its own inside brackets.
  const inner = angle[1]!;
  const first = inner.indexOf(",");
  const last = inner.lastIndexOf(",");
  const device = (first >= 0 && last > first ? inner.slice(first + 1, last) : inner).trim();
  const driver = last > first ? inner.slice(last + 1).trim() : "";
  if (/SwiftShader/i.test(inner)) return { gpu: "SwiftShader (software)", backend: "Vulkan" };
  const vulkan = /^Vulkan [\d.]+ \((.*)\)$/.exec(device);
  if (vulkan) return { gpu: tidy(vulkan[1]!.replace(/^(NVIDIA|AMD|Intel) \1/i, "$1")), backend: "Vulkan" };
  // Mesa's D3D12 driver under OpenGL (WSL): "D3D12 (NVIDIA GeForce …), OpenGL 4.6".
  const mesa = /^D3D12 \((.*)\)$/.exec(device);
  if (mesa) return { gpu: tidy(mesa[1]!), backend: "OpenGL on D3D12" };
  const metal = /^ANGLE Metal Renderer: (.*)$/.exec(device);
  if (metal) return { gpu: tidy(metal[1]!), backend: "Metal" };
  if (/Direct3D ?11|D3D11/i.test(inner)) return { gpu: tidy(device), backend: "Direct3D 11" };
  if (/Direct3D ?9|D3D9/i.test(inner)) return { gpu: tidy(device), backend: "Direct3D 9" };
  if (/OpenGL/i.test(driver) || /OpenGL/i.test(device)) return { gpu: tidy(device.replace(/,? ?OpenGL.*$/i, "")), backend: "OpenGL" };
  return { gpu: tidy(device), backend: "ANGLE" };
}

/** The line's facts: the GPU, and its backend with the size the world is drawn at. */
export function gpuFacts(info: GpuInfo): string[] {
  const { gpu, backend } = gpuName(info.gpu);
  return [gpu, `${backend} · ${info.width} × ${info.height}`];
}

/** The page's own facts now ([] where the perf helpers are not registered: a test's page). */
export function videoFacts(): string[] {
  const info = (DEBUG_EXT.perf as { info?: () => Partial<GpuInfo> } | undefined)?.info;
  if (typeof info !== "function") return [];
  const i = info();
  if (typeof i.gpu !== "string" || typeof i.width !== "number" || typeof i.height !== "number") return [];
  return gpuFacts({ gpu: i.gpu, width: i.width, height: i.height });
}
