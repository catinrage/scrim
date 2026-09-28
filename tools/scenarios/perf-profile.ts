/**
 * Reading Chrome DevTools profiles (perf-live, perf-cpu): the functions with
 * the most self time, the most total time, and the most bytes allocated, per
 * frame. Each is named by its function and the source module it came from
 * (the dev bundle keeps a `// src/…` comment above every module).
 */
import type { Page } from "playwright-core";

export interface CallFrame {
  functionName: string;
  url: string;
  lineNumber: number;
}

export interface CpuProfile {
  nodes: { id: number; callFrame: CallFrame; children?: number[] }[];
  samples: number[];
  timeDeltas: number[];
}

export interface AllocNode {
  callFrame: CallFrame;
  selfSize: number;
  children: AllocNode[];
}

/** Names call frames as "function  src/module.ts" (fetching each bundle chunk once). */
async function namer(page: Page, frames: CallFrame[]): Promise<(f: CallFrame) => string> {
  const sources = new Map<string, string[]>();
  for (const url of new Set(frames.map((f) => f.url))) {
    if (!url.startsWith("http")) continue;
    const text = (await page.evaluate(`fetch(${JSON.stringify(url)}).then((r) => r.text()).catch(() => "")`)) as string;
    sources.set(url, text.split("\n"));
  }
  return (f) => {
    const lines = sources.get(f.url);
    let module = f.url ? `${f.url.split("/").pop()}:${f.lineNumber + 1}` : "(native)";
    if (lines) {
      for (let i = Math.min(f.lineNumber, lines.length - 1); i >= 0; i--) {
        const m = /^\/\/ (src\/\S+|node_modules\/\S+)/.exec(lines[i]!);
        if (m) {
          module = m[1]!;
          break;
        }
      }
    }
    return `${f.functionName || "(anonymous)"}  ${module}`;
  };
}

const table = (m: Map<string, number>, n: number, fmt: (v: number) => string): string =>
  [...m.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => `  ${fmt(v)}  ${k}`)
    .join("\n");

/** Top functions by self time and by total time (ms per frame). */
export async function printProfile(page: Page, profile: CpuProfile, frames: number, top = Number(process.env.PERF_TOP ?? 30)): Promise<void> {
  const name = await namer(page, profile.nodes.map((n) => n.callFrame));
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map<number, number>();
  profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000));
  const parent = new Map<number, number>();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const key = (id: number): string => name(byId.get(id)!.callFrame);
  const selfBy = new Map<string, number>();
  const totalBy = new Map<string, number>();
  for (const [id, ms] of self) {
    selfBy.set(key(id), (selfBy.get(key(id)) ?? 0) + ms);
    // Count each function once per sample stack (recursion).
    const seen = new Set<string>();
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) {
      const k = key(at);
      if (seen.has(k)) continue;
      seen.add(k);
      totalBy.set(k, (totalBy.get(k) ?? 0) + ms);
    }
  }
  const ms = (v: number) => `${(v / frames).toFixed(3).padStart(7)} ms/frame`;
  console.log(`[perf-profile] self time, ${frames} frames:\n${table(selfBy, top, ms)}`);
  console.log(`[perf-profile] total time:\n${table(totalBy, top, ms)}`);
}

/** Bytes allocated per frame by function (sampled), largest first. */
export async function printAllocations(page: Page, head: AllocNode, frames: number, top: number): Promise<void> {
  const all: AllocNode[] = [];
  const parents = new Map<AllocNode, AllocNode>();
  const collect = (n: AllocNode) => {
    all.push(n);
    for (const c of n.children) {
      parents.set(c, n);
      collect(c);
    }
  };
  collect(head);
  const name = await namer(page, all.map((n) => n.callFrame));
  // A native allocator (an iterator's next, Math.hypot…) is named with the script function that called it.
  const label = (n: AllocNode): string => {
    if (n.callFrame.url) return name(n.callFrame);
    let p = parents.get(n);
    while (p && !p.callFrame.url) p = parents.get(p);
    return p ? `${name(n.callFrame)} ← ${name(p.callFrame)}` : name(n.callFrame);
  };
  const by = new Map<string, number>();
  for (const n of all) if (n.selfSize > 0) by.set(label(n), (by.get(label(n)) ?? 0) + n.selfSize);
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  const kb = (v: number) => `${(v / frames / 1024).toFixed(2).padStart(8)} KB/frame`;
  console.log(`[perf-cpu] allocations: ${(total / frames / 1024).toFixed(1)} KB/frame sampled\n${table(by, top, kb)}`);
}
