/**
 * The page's boot timeline (client/boot/timeline.ts), started as the bundle starts to run: src/main.ts imports this
 * module first, so its line runs before any other module's. It also starts watching the main thread's long tasks
 * (a task over 50 ms: the page could not answer input or paint meanwhile).
 */
import { BootTimeline } from "./timeline";

interface ChromeMemory {
  readonly usedJSHeapSize: number;
}

export const BOOT = new BootTimeline(performance);
// Every module's top level, until src/main.ts's own runs (it ends the step).
BOOT.begin("modules");

/** The JS heap in use (bytes), where the browser says (Chrome's non-standard performance.memory). */
export function heapBytes(): number | null {
  const memory = (performance as Performance & { memory?: ChromeMemory }).memory;
  return memory ? memory.usedJSHeapSize : null;
}

try {
  if (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("longtask")) {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) BOOT.longTask(e.duration);
    }).observe({ type: "longtask", buffered: true });
  }
} catch {
  // No long-task timing in this browser: the report says 0.
}
BOOT.sampleHeap(heapBytes());
