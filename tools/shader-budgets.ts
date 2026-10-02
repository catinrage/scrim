/**
 * The shader budgets (load performance): the seconds FXC — ANGLE's D3D compiler, which Chrome on Windows runs on the
 * CPU for every program — may take over each shader of each program the renderer builds on its backend, as
 * tools/glsl-cost.ts estimates them. tests/shader-budget.test.ts holds every program to its budget, and
 * `bun tools/shader-cost.ts` prints the table and where a program's cost is.
 *
 * A budget is never raised to let a feature in: see OVER_BUDGET (and docs/ARCHITECTURE.md, "Shader features and the
 * FXC budget").
 */

/**
 * The seconds FXC may take over any shader (fxcSeconds, on the machine it was fitted on): the largest healthy ones'
 * today (~3.9 s: the dummy, a streetlight, the gun in hand) and some room.
 */
export const BUDGET_S = 4.5;

/** The known heavy shaders, each with its own budget (today's estimate and some room), and why they may be. */
export const NAMED_BUDGETS_S: Readonly<Record<string, number>> = {
  // The scene's parts with the weather's code: drawn only while the weather shows or a light crosses smoke, and
  // built in the background after the first frame (their clear copies are the first frame's). They were 7, 9, 7.5
  // and 9 s, and full: the air over the scene (the fog of war, the mist, the smoke's glow) is a pass of its own now,
  // built once and not in each part, and their tile reads are lean — each has more than a quarter of this free.
  "scene-ground": 5,
  "scene-paved": 6.5,
  "scene-masonry": 5.5,
  "scene-works": 7,
  // The street props' copies with the weather's code: the same.
  "entity:lamp": 6,
  "entity:prop": 6,
  // The legacy looks' passes — what is carried, and a model's surface, with the custom parts' hand-written code: built
  // only when one is drawn, which no shipped item is (they were whole bodies of 52 s and 18 s: now a pass each).
  "entity:soldier-custom#1": 10.5,
  "entity:model-custom#0": 8.5,
};

/** The budget of the program labelled `label` (seconds for FXC, each of its shaders). */
export const budgetFor = (label: string): number => NAMED_BUDGETS_S[label] ?? BUDGET_S;

/** What to do about a shader over its budget: the last line of the budget test's failure. */
export const OVER_BUDGET = [
  "A budget is not raised to let a feature in (the budgets are what keeps Chrome on Windows loading in seconds). Instead:",
  "  1. `bun tools/shader-cost.ts <label>` shows where the program's cost is, by feature and by function;",
  "  2. what only some matches, maps or looks need is a variant (src/render/shader-features.ts: `#ifndef NO_<ID>`), compiled only into the programs of a match that can show it;",
  "  3. what is still too much gets a part or a pass of its own, or its heavy functions one call site (FXC inlines every call).",
  "docs/ARCHITECTURE.md, \"Shader features and the FXC budget\", has the steps.",
].join("\n");
