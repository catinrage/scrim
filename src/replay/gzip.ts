/**
 * A replay file's body, deflated (src/replay/tape.ts, format 2): gzip, by the streams every engine the game runs in
 * has — Bun, a browser, the desktop app's page, Node — so the same bytes are written and read everywhere.
 *
 * What is read is not trusted: what a body inflates to is counted as it comes, and given up past `most` bytes (a
 * small file that would inflate to gigabytes is refused, not held). Neither throws.
 */

/** `bytes`, gzipped. */
export async function gzip(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** What gzipped `bytes` inflate to — or null: they are no gzip, or would inflate past `most` bytes. */
export async function gunzip(bytes: Uint8Array, most: number): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const reader = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > most) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      parts.push(value);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  } catch {
    return null;
  }
}
