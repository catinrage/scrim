/**
 * Deterministic hashing of plain data (FNV-1a over exact float bits). Used for
 * determinism tests and, later, for desync checks between client and server.
 * Object keys are walked in insertion order, so fields added by later
 * milestones are covered automatically.
 */
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export class Hasher {
  h = FNV_OFFSET;

  u32(v: number): this {
    let h = this.h;
    h = Math.imul(h ^ (v & 0xff), FNV_PRIME);
    h = Math.imul(h ^ ((v >>> 8) & 0xff), FNV_PRIME);
    h = Math.imul(h ^ ((v >>> 16) & 0xff), FNV_PRIME);
    h = Math.imul(h ^ (v >>> 24), FNV_PRIME);
    this.h = h >>> 0;
    return this;
  }

  num(v: number): this {
    f64[0] = v;
    return this.u32(u32[0]!).u32(u32[1]!);
  }

  str(s: string): this {
    this.u32(s.length);
    for (let i = 0; i < s.length; i++) this.u32(s.charCodeAt(i));
    return this;
  }

  /** Hash any plain value (numbers, strings, booleans, null, arrays, plain objects). */
  value(v: unknown): this {
    if (v === null || v === undefined) return this.u32(v === null ? 1 : 2);
    switch (typeof v) {
      case "number":
        return this.u32(3).num(v);
      case "string":
        return this.u32(4).str(v);
      case "boolean":
        return this.u32(v ? 5 : 6);
      case "object": {
        if (Array.isArray(v)) {
          this.u32(7).u32(v.length);
          for (const item of v) this.value(item);
          return this;
        }
        this.u32(8);
        for (const [k, item] of Object.entries(v as Record<string, unknown>)) this.str(k).value(item);
        return this;
      }
      default:
        throw new Error(`Cannot hash a ${typeof v} (sim state must be plain data)`);
    }
  }

  digest(): number {
    return this.h >>> 0;
  }
}

export const hashValue = (v: unknown): number => new Hasher().value(v).digest();
