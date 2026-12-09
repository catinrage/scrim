/**
 * The guest library's bundle entry (INTERNAL; tools/script-api.ts bundles it into ./library.gen.ts): the API as the
 * global `scrim` (what `import … from "scrim"` reads: src/script/host/load.ts), and the host's entry points as
 * `__guest` (./_runtime.ts). Evaluated in each script's engine after the prelude (./prelude.ts), before the script.
 */
import * as api from "./index";
import * as std from "./std";
import { ENTRIES } from "./_runtime";

const g = globalThis as unknown as Record<string, unknown>;
Object.defineProperty(g, "scrim", { value: Object.freeze({ ...api }) });
Object.defineProperty(g, "scrimStd", { value: Object.freeze({ ...std }) });
Object.defineProperty(g, "__guest", { value: Object.freeze(ENTRIES) });
