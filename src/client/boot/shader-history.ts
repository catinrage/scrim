/**
 * Have this machine's shaders been prepared before? (docs/plan/milestones/shell.md SH.6: the loading state "says so
 * when shaders are being prepared for the first time".) The first time a GPU's driver is handed the game's programs
 * it compiles them, which takes a while — a minute on a backend that builds them one at a time; after that the
 * browser's own cache hands them back in seconds. A player who waits through the first time is told that it is the
 * first time, and that it is once.
 *
 * What is remembered, in the page's storage: one mark for each program this GPU has built — a hash of its two
 * sources and the GPU's own name (which names its driver, so a new driver's first time is a first time again). It is
 * a first time while most of the programs are not marked: a new build that changes a few shaders is not one.
 *
 * Storage can be missing (the shot harness's page, a private window): then nothing is known, and nothing is claimed.
 */

/** Where the marks are kept. */
export const SHADERS_KEY = "scrim:shaders:v1";

/** The subset of storage used. */
export interface ShaderStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** A program as the renderer knows it: its sources. */
export interface ShaderSources {
  readonly vs: string;
  readonly fs: string;
}

/** FNV-1a over a string's code units, as eight hex digits. */
function hash(text: string, seed = 0x811c9dc5): number {
  let h = seed;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A program's mark on GPU `gpu`: its sources and the GPU's name, hashed. */
export function shaderMark(program: ShaderSources, gpu: string): string {
  return hash(program.fs, hash(program.vs, hash(gpu))).toString(16).padStart(8, "0");
}

/** Marks kept at most (this build's first: older builds' and other GPUs' fall off the end). */
export const MAX_MARKS = 600;

/** It is a first time when more than this share of the programs has no mark. */
export const FIRST_TIME_SHARE = 0.5;

export class ShaderHistory {
  /** The marks of this build's programs on this GPU. */
  private readonly marks: readonly string[];
  /** Those of them storage held when the page started. */
  private readonly known: number;
  private saved = false;

  /** `storage`: where the marks are kept (null: nowhere — nothing is known, nothing is claimed). */
  constructor(
    private readonly storage: ShaderStorage | null,
    programs: readonly ShaderSources[],
    gpu: string,
  ) {
    this.marks = programs.map((p) => shaderMark(p, gpu));
    const kept = new Set(this.read());
    this.known = this.marks.filter((m) => kept.has(m)).length;
  }

  /** Are the shaders being prepared for the first time on this machine? False where nothing is remembered. */
  get firstTime(): boolean {
    if (!this.storage || this.marks.length === 0) return false;
    return this.marks.length - this.known > this.marks.length * FIRST_TIME_SHARE;
  }

  /** Every program is built: they are marked (once; a storage that refuses is asked again next time). */
  done(): void {
    if (this.saved || !this.storage) return;
    this.saved = true;
    try {
      // (With what was kept: another GPU's marks — a laptop that switches between two — are not lost to this one's.)
      const merged = [...new Set([...this.marks, ...this.read()])].slice(0, MAX_MARKS);
      this.storage.setItem(SHADERS_KEY, JSON.stringify(merged));
    } catch {
      // Not remembered: the next start says "first time" again, which costs a line of print.
    }
  }

  private read(): string[] {
    try {
      const raw: unknown = JSON.parse(this.storage?.getItem(SHADERS_KEY) ?? "[]");
      return Array.isArray(raw) ? raw.filter((m): m is string => typeof m === "string") : [];
    } catch {
      return [];
    }
  }
}
