/**
 * Bytes as base64 text, and back (RFC 4648, with padding): how a piece of a file travels in a message that must stay
 * plain data (net/protocol.ts `TapeMessage`: JSON, a structured clone, the wire's values). Nothing of the engine's —
 * the same bits in Bun, a browser and the app.
 *
 * `fromBase64` reads text it does not trust: anything that is not base64 is null, never thrown on.
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const PAD = 61; // "="
/** Each character's six bits (-1: not base64). */
const VALUES = new Int16Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) VALUES[ALPHABET.charCodeAt(i)] = i;

/** `bytes` as base64. */
export function toBase64(bytes: Uint8Array): string {
  const out: string[] = [];
  let line = "";
  const n = bytes.length;
  let i = 0;
  for (; i + 2 < n; i += 3) {
    const v = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    line += ALPHABET[v >> 18]! + ALPHABET[(v >> 12) & 63]! + ALPHABET[(v >> 6) & 63]! + ALPHABET[v & 63]!;
    // (Joined in parts: a long string built a character at a time is slow in some engines.)
    if (line.length >= 4096) {
      out.push(line);
      line = "";
    }
  }
  if (i < n) {
    const v = (bytes[i]! << 16) | ((i + 1 < n ? bytes[i + 1]! : 0) << 8);
    line += ALPHABET[v >> 18]! + ALPHABET[(v >> 12) & 63]! + (i + 1 < n ? ALPHABET[(v >> 6) & 63]! : "=") + "=";
  }
  out.push(line);
  return out.join("");
}

/** The bytes base64 `text` writes; null: it is no base64 (a character outside it, a length no padding makes whole). */
export function fromBase64(text: unknown): Uint8Array | null {
  if (typeof text !== "string" || text.length % 4 !== 0) return null;
  const pad = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
  const out = new Uint8Array((text.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    const last = i + 4 === text.length;
    let v = 0;
    for (let j = 0; j < 4; j++) {
      const c = text.charCodeAt(i + j);
      // (Padding only at the very end, and only where the length says.)
      if (c === PAD && last && j >= 4 - pad) {
        v <<= 6;
        continue;
      }
      const six = c < 128 ? VALUES[c]! : -1;
      if (six < 0) return null;
      v = (v << 6) | six;
    }
    out[o++] = (v >> 16) & 255;
    if (o < out.length) out[o++] = (v >> 8) & 255;
    if (o < out.length) out[o++] = v & 255;
  }
  return out;
}
