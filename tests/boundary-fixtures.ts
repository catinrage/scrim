/**
 * What the boundary lints share (not a test file itself): the client side's modules — client systems, the UI, the
 * audio — as text with their comments blanked, the modules among them that drive the sim, and what a module imports
 * from the sim.
 */
import { Glob } from "bun";

export const ROOT = `${import.meta.dir}/..`;

/**
 * The client-side modules that drive the sim: they hold the mutable `Sim` (the game; its drivers — a replica's and
 * what one is made with, the local one, a replay's; where a match is opened; the debug channel — the operator's way to the sim that is
 * stepped — and the debug API that reads through it; and the replica driver's prediction, which takes the sim's own
 * step for the player's soldier on the replica and writes what of it the replica's record shows). They are the only
 * ones that may name the sim's whole records
 * (tests/boundary-known.test.ts).
 */
export const DRIVERS: ReadonlySet<string> = new Set([
  "src/client/game.ts",
  "src/client/driver.ts",
  "src/client/replica-driver.ts",
  "src/client/replica-options.ts",
  "src/client/listen.ts",
  "src/client/replay-driver.ts",
  "src/client/debug.ts",
  "src/client/debug-channel.ts",
  "src/client/net/prediction.ts",
  "src/client/net/prediction-record.ts",
  "src/client/net/prediction-stand-ins.ts",
  "src/client/net/prediction-seat.ts",
]);

/** The source with its comments blanked (a name in a comment is not a use). */
export const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

export interface Module {
  readonly path: string;
  readonly text: string;
}

/** Every client-side module: its path from the repository's root, and its code. */
export async function clientSide(): Promise<Module[]> {
  const out: Module[] = [];
  for (const pattern of ["src/client/**/*.ts", "src/ui/**/*.ts", "src/audio/**/*.ts"]) {
    for await (const raw of new Glob(pattern).scan({ cwd: ROOT })) {
      const path = raw.replaceAll("\\", "/");
      out.push({ path, text: code(await Bun.file(`${ROOT}/${path}`).text()) });
    }
  }
  return out;
}

export interface SimImport {
  /** The sim module, from src ("sim/items/inventory"). */
  readonly from: string;
  /** The names taken from it (an alias's own name), types and values alike. */
  readonly names: string[];
  /** The names that are not marked `type`: what is there when the page runs. */
  readonly values: string[];
}

/** What a module imports from the sim. */
export function simImports(text: string): SimImport[] {
  return [...text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+"((?:\.\.\/)+sim\/[^"]*)"/g)].map((m) => {
    const parts = m[2]!.split(",").map((n) => n.trim()).filter((n) => n !== "");
    const nameOf = (n: string): string => n.replace(/^type\s+/, "").split(/\s+as\s+/)[0]!;
    return { from: m[3]!.replace(/^(\.\.\/)+/, ""), names: parts.map(nameOf), values: m[1] ? [] : parts.filter((n) => !n.startsWith("type ")).map(nameOf) };
  });
}
