# Scrim — start here

> The project was renamed from **Echo Strike** to **Scrim**. Older commits, branches and historical docs (PLAN.md,
> docs/plan-status.md) use the old name; the debug API is now `window.__scrim`.

- **The plan is [PLAN.md](PLAN.md).** Read it first; it defines the sandbox prototype, the milestones (M0–M6) and the
  open questions. Work milestone by milestone.
- **Sister project: Sonic Sense**, at `/home/catinrage/projects/game/sonic-sense` (Bun + TypeScript + WebGL2). Scrim
  must look like it: same overhead perspective camera, walls ray-cast through a tile height field, procedural
  materials, SDF-drawn characters, particles, bloom/ACES/grain/shock post-processing.
  - **Look at it before building visuals.** Read its code, and see it running: `cd ../sonic-sense && bun run dev`, or
    take screenshots with its Playwright harness: `bun tools/shot.ts <scenario> <outDir>` (see `tools/shot.ts`;
    `SHOT_SCRIPT` + `custom` drives `window.__sonic`, `SHOT_LIVE=1` uses the live loop).
  - **Reuse its code by copying it into this project, then adapting it** (never import across projects). PLAN.md §6
    lists every file and its fate. The key ones, all under `../sonic-sense/src/`:
    - `render/gl.ts`, `render/renderer.ts`, `render/level-textures.ts` — WebGL plumbing, passes, adaptive resolution
    - `render/glsl/common.ts` (uniform block, noise, SDF helpers, `projectWorld`), `render/glsl/scene.ts` (height-field
      ray cast, floor/brick/wall materials), `render/glsl/post.ts` (bloom, composite, shock),
      `render/glsl/particles.ts`, `render/glsl/entity-common.ts` (`over()`/`finish()`)
    - `render/glsl/entity-player.ts` and `entity-warden.ts` — the technique for procedural characters (height-field
      normals, capsule limbs, CPU-computed IK legs in `game/entities/warden.ts`)
    - `game/camera.ts`, `game/collision.ts`, `game/pathfinding.ts`, `game/particles.ts`, `game/effects.ts`
    - `core/` (events, rng, math, input), `audio/engine.ts`, `audio/director.ts` (`echoTaps`)
    - `tools/build.ts`, `tools/shot.ts`, `index.ts`, `src/styles.css` (menu/HUD design language)
  - Sonic Sense's lighting is sound-only (`glsl/sonar.ts`); Scrim replaces it with sun + sky + shadowed point
    lights, as described in PLAN.md §3.
- Conventions carried over: Bun for everything (below), small modules (200–400 lines), `bun test` + `bunx tsc --noEmit`
  + `bun run build` green at the end of each milestone, screenshots to check visuals, no `console.log` in game code.
- Run the whole suite with `bun run test` (= `bun test --parallel=8`: ~5 s instead of ~23 s in one process); a single
  file or filter with plain `bun test <path>`.


Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Use `bunx <package> <command>` instead of `npx <package> <command>`
- Bun automatically loads .env, so don't use dotenv.

## APIs

- `Bun.serve()` supports WebSockets, HTTPS, and routes. Don't use `express`.
- `bun:sqlite` for SQLite. Don't use `better-sqlite3`.
- `Bun.redis` for Redis. Don't use `ioredis`.
- `Bun.sql` for Postgres. Don't use `pg` or `postgres.js`.
- `WebSocket` is built-in. Don't use `ws`.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Bun.$`ls` instead of execa.

## Testing

Use `bun test` to run tests.

```ts#index.test.ts
import { test, expect } from "bun:test";

test("hello world", () => {
  expect(1).toBe(1);
});
```

## Frontend

Use HTML imports with `Bun.serve()`. Don't use `vite`. HTML imports fully support React, CSS, Tailwind.

Server:

```ts#index.ts
import index from "./index.html"

Bun.serve({
  routes: {
    "/": index,
    "/api/users/:id": {
      GET: (req) => {
        return new Response(JSON.stringify({ id: req.params.id }));
      },
    },
  },
  // optional websocket support
  websocket: {
    open: (ws) => {
      ws.send("Hello, world!");
    },
    message: (ws, message) => {
      ws.send(message);
    },
    close: (ws) => {
      // handle close
    }
  },
  development: {
    hmr: true,
    console: true,
  }
})
```

HTML files can import .tsx, .jsx or .js files directly and Bun's bundler will transpile & bundle automatically. `<link>` tags can point to stylesheets and Bun's CSS bundler will bundle.

```html#index.html
<html>
  <body>
    <h1>Hello, world!</h1>
    <script type="module" src="./frontend.tsx"></script>
  </body>
</html>
```

With the following `frontend.tsx`:

```tsx#frontend.tsx
import React from "react";
import { createRoot } from "react-dom/client";

// import .css files directly and it works
import './index.css';

const root = createRoot(document.body);

export default function Frontend() {
  return <h1>Hello, world!</h1>;
}

root.render(<Frontend />);
```

Then, run index.ts

```sh
bun --hot ./index.ts
```

For more information, read the Bun API docs in `node_modules/bun-types/docs/**.mdx`.
