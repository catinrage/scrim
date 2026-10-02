/**
 * A headless Game for integration tests (not a test file itself): the real
 * Game, its sim, systems and FrameBuilder, over a fake renderer whose GL is a
 * no-op proxy and an idle input. No DOM, no WebGL, no audio device.
 *
 * The game's match is stepped by a server, as in the page (client/listen.ts),
 * and `game.sim` is the game's replica of it: read it as a system does. A
 * test that sets a scene by hand — a soldier moved or armed, a blow dealt, a
 * sim function called with the sim — writes to the sim that is stepped:
 * `game.authority`. Writing to `game.sim` gets nowhere, and a headless game
 * says so (`watchReplica`: the next frame throws, naming this).
 */
import { Game, type GameInput, type GameOptions } from "../src/client/game";
import type { Action } from "../src/core/input";
import type { FrameView } from "../src/render/frame";
import { levelFor, type LevelOptions, type LevelTextures, type TileSource } from "../src/render/level-textures";
import type { Renderer } from "../src/render/renderer";

/** GL constants read as 1, every method is a no-op returning an empty object. */
const NULL_GL = new Proxy({}, { get: (_t, k) => (typeof k === "string" && /^[A-Z_0-9]+$/.test(k) ? 1 : () => ({})) });

export interface FakeRenderer {
  gl: unknown;
  ready: boolean;
  width: number;
  height: number;
  renderScale: number;
  bloomLevels: number;
  /** Every frame handed to render(). */
  frames: FrameView[];
  /** Throw this from render() (a fatal). */
  failWith: Error | null;
  /** Every frame is drawn whole (no program to wait for). */
  frameWhole: boolean;
  /** No program is waiting to be built. */
  buildsIdle: boolean;
  /** The level it draws: kept from one game to the next on the same renderer when it serves, as the real one's is. */
  level: LevelTextures | null;
  useLevel(tiles: TileSource, options?: LevelOptions): LevelTextures;
  render(view: FrameView): void;
  pump(): void;
  markBooted(): void;
  /** How often a match was about to play (the real one then wants every program left). */
  required: number;
  requireAll(): void;
  buildProgress(): { ready: number; wanted: number; total: number; building: string; pending: number };
  /** What the match made last said it can show (render/shader-features.ts), and what it showed that it had not said. */
  features: ReadonlySet<string> | null;
  undeclared: string[];
  setFeatures(has: ReadonlySet<string> | null): void;
  needFeature(id: string): void;
}

export class ScriptedInput implements GameInput {
  readonly down = new Set<Action>();
  readonly pressedNow = new Set<Action>();
  /** The devices' own switch (core/input.ts `Input.enabled`: the session turns it off while nobody has the input). */
  enabled = true;
  mouseX = 640;
  mouseY = 360;
  mouseInside = false;
  viewWidth = 1280;
  viewHeight = 720;
  move = { x: 0, y: 0 };
  isDown = (a: Action) => this.down.has(a);
  pressed = (a: Action) => this.pressedNow.has(a);
  released = () => false;
  moveVector = () => this.move;
  aimStick = () => null;
  pollGamepad(): void {}
  endFrame(): void {
    this.pressedNow.clear();
  }
}

/** The fake renderer on its own (a session builds its games on one: tests/session-fixtures.ts). */
export function fakeGameRenderer(): FakeRenderer {
  return {
    gl: NULL_GL,
    ready: true,
    width: 1280,
    height: 720,
    renderScale: 1,
    bloomLevels: 6,
    frames: [],
    failWith: null,
    frameWhole: true,
    buildsIdle: true,
    level: null,
    useLevel(tiles, options) {
      return (this.level = levelFor(NULL_GL as never, this.level, tiles, options));
    },
    render(view) {
      if (this.failWith) throw this.failWith;
      this.frames.push(view);
    },
    pump() {},
    markBooted() {},
    required: 0,
    requireAll() {
      this.required++;
    },
    buildProgress: () => ({ ready: 0, wanted: 0, total: 0, building: "", pending: 0 }),
    features: null,
    undeclared: [],
    setFeatures(has) {
      this.features = has;
    },
    needFeature(id) {
      this.undeclared.push(id);
    },
  };
}

export function headlessGame(opts: GameOptions = {}): { game: Game; renderer: FakeRenderer; input: ScriptedInput } {
  const renderer = fakeGameRenderer();
  const input = new ScriptedInput();
  // A headless game fights at once, as a bare sim does: no spawn protection unless the test asks for it. Its replica
  // is watched: a test that writes to `game.sim` is told to write to `game.authority`.
  const game = new Game(renderer as unknown as Renderer, input, { spawnProtection: 0, watchReplica: true, ...opts });
  return { game, renderer, input };
}

/**
 * `headlessGame` for a test file that ends what it makes: every game made through `make` is ended by `end()` (the
 * file's `afterEach`), so none of them — its systems, the debug helpers registered for it — is there for the next
 * test file in the process.
 */
export function gamesToEnd(): { make: typeof headlessGame; end(): void } {
  const made: Game[] = [];
  return {
    make(opts) {
      const headless = headlessGame(opts);
      made.push(headless.game);
      return headless;
    },
    end() {
      for (const game of made.splice(0)) game.dispose();
    },
  };
}
