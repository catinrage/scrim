/**
 * The pinned toolchain (docs/plan D13): one Bun for every agent, machine and
 * the nightly check — `.bun-version` says which. An older Bun rewrites
 * bun.lock, ignores `--parallel` and has engine bugs the suite trips over, so
 * a run on another version fails here first, with the reason.
 */
import { expect, test } from "bun:test";

const ROOT = `${import.meta.dir}/..`;
const PINNED = (await Bun.file(`${ROOT}/.bun-version`).text()).trim();

test("the suite runs on the pinned Bun (.bun-version)", () => {
  if (Bun.version !== PINNED) throw new Error(`Scrim is pinned to Bun ${PINNED} (.bun-version); you are running ${Bun.version}`);
});

test("package.json pins the same Bun, and exact versions of TypeScript and the Bun types", async () => {
  const pkg = (await Bun.file(`${ROOT}/package.json`).json()) as { packageManager?: string; engines?: Record<string, string>; devDependencies?: Record<string, string> };
  expect(PINNED).toMatch(/^\d+\.\d+\.\d+$/);
  expect({ packageManager: pkg.packageManager, engine: pkg.engines?.bun }).toEqual({ packageManager: `bun@${PINNED}`, engine: PINNED });
  for (const name of ["typescript", "@types/bun"]) expect({ name, version: pkg.devDependencies?.[name] }).toEqual({ name, version: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
});
