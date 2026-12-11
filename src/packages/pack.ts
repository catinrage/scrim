/**
 * Compressed `.scrimpack` client bundle packer & unpacker.
 *
 * Wire / archive format:
 *   1. Uncompressed framing (`SCRIMPK1`):
 *      - 8 bytes: ASCII magic `"SCRIMPK1"`
 *      - 4 bytes (uint32 LE): file count (1..128)
 *      - For each entry (sorted lexicographically by normalized UTF-8 relative path):
 *        - 2 bytes (uint16 LE): UTF-8 path byte length
 *        - path bytes (UTF-8)
 *        - 4 bytes (uint32 LE): file payload byte length
 *        - file payload bytes
 *   2. Standard gzip compression (`CompressionStream("gzip")` / `Bun.gzipSync`), with gzip header
 *      MTIME/OS normalized to 0 for cross-platform determinism.
 *   3. Identity: lowercase 64-char SHA-256 hex digest of the compressed `.scrimpack` bytes.
 *
 * Security guarantees:
 *   - Packer ALWAYS strips `scripts` from `scrim.json` and NEVER packs `scripts/**` or any
 *     executable/code extension (`.ts`, `.js`, `.mjs`, `.cjs`, `.wasm`, `.html`, `.svg`, ...).
 *   - Unpacker enforces exact SHA-256 verification, compressed cap (16 MB), streaming decompressed
 *     cap (32 MB — zip-bomb protection), max file count (128), strict client-safe extension
 *     allowlist (`.json`, `.png`, `.webp`, `.jpg`, `.mp3`, `.ogg`, `.wav`), and path-traversal
 *     rejection (`..`, leading `/`, `\`, drive letters, hidden segments).
 */
import { parseJsonMap } from "../maps/json-map";
import type { MapDef } from "../sim/map-types";
import { parseAttributesData, parseTeamsData, PACKAGE_DATA_BYTES_MOST, type PackageAttributesData, type PackageDataBundle, type TeamDisplayOverride } from "./data";
import { parseItemsData, type CustomItemSpec } from "./items";
import { parsePackageShaders, type ValidatedPackageShader } from "./shaders";
import { parseModelsData, type PackageModelsData } from "./models";
import { parseVfxData, type VfxRecipe } from "./vfx";
import {
  isPackageMapPath,
  normalizeClientPackPath,
  PACKAGE_MANIFEST,
  PACKAGE_MANIFEST_BYTES_MOST,
  parseClientPackageManifest,
  sanitizeManifestForClient,
  type ClientPackageManifest,
  type PackageManifest,
} from "./manifest";
import { defaultUiTsTranspiler, isUiPath, normalizeUiTsPath, resolveUiEntry, UI_FILE_BYTES_MOST, type UiTsTranspiler } from "./ui";

export const PACK_MAGIC = "SCRIMPK1";
export const PACK_COMPRESSED_MAX = 16 * 1024 * 1024;
export const PACK_UNCOMPRESSED_MAX = 32 * 1024 * 1024;
export const PACK_FILES_MAX = 128;
export const PACK_SHA256_RE = /^[0-9a-f]{64}$/;

/** True when `hash` is a valid lowercase 64-hex-char SHA-256 digest. */
export const isPackHash = (hash: unknown): hash is string => typeof hash === "string" && PACK_SHA256_RE.test(hash);

/** Canonical server HTTP path for a `.scrimpack` bundle. */
export const packPath = (hash: string): string => `/packs/${hash}.scrimpack`;

/** Result of packing a custom game package for client distribution. */
export interface PackedBundle {
  /** Gzip-compressed `.scrimpack` archive bytes. */
  readonly bytes: Uint8Array;
  /** Lowercase SHA-256 hex digest of `bytes`. */
  readonly hash: string;
  /** Compressed byte length (`bytes.length`). */
  readonly size: number;
  /** Uncompressed archive byte length. */
  readonly uncompressedSize: number;
  /** Sorted normalized relative paths included in the archive. */
  readonly files: readonly string[];
  /** Client-sanitized manifest (no server scripts). */
  readonly manifest: ClientPackageManifest;
}

/** Validated, unpacked client package scoped to a single match. */
export interface UnpackedPackage {
  readonly hash: string;
  readonly size: number;
  readonly manifest: ClientPackageManifest;
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly customMap?: MapDef;
  readonly data?: PackageDataBundle;
  /** Client-safe media assets (`.png`, `.webp`, `.jpg`, `.mp3`, `.ogg`, `.wav`) by normalized path. */
  readonly assets: ReadonlyMap<string, Uint8Array>;
  /** Statically validated custom GLSL post shaders from `shaders/*.frag`, keyed by shader id. */
  readonly shaders?: ReadonlyMap<string, ValidatedPackageShader>;
  /** Sandboxed custom UI files under `ui/` (by normalized path), when present. */
  readonly uiFiles?: ReadonlyMap<string, Uint8Array>;
  /** Resolved HTML entry path inside `uiFiles` (e.g. `"ui/index.html"`), when present. */
  readonly uiEntry?: string;
}

/** Optional packing hooks (e.g. custom TypeScript stripper in Electron main process). */
export interface PackClientOptions {
  readonly transpileUiTs?: UiTsTranspiler | null;
}

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });
const MAGIC_BYTES = enc.encode(PACK_MAGIC);

function badPack(reason: string): never {
  throw new Error(`Invalid scrimpack: ${reason}.`);
}

/** Compute lowercase SHA-256 hex digest using standard Web Crypto (works in Bun, Electron, browsers). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  const view = new Uint8Array(digest);
  let out = "";
  for (let i = 0; i < view.length; i++) out += view[i]!.toString(16).padStart(2, "0");
  return out;
}

/** Deterministic gzip compression (normalizes header MTIME and OS bytes to 0). */
export async function gzipBytes(raw: Uint8Array): Promise<Uint8Array> {
  let gz: Uint8Array;
  if (typeof Bun !== "undefined" && typeof Bun.gzipSync === "function") {
    const src = new Uint8Array(raw.byteLength);
    src.set(raw);
    gz = new Uint8Array(Bun.gzipSync(src));
  } else {
    const cs = new CompressionStream("gzip");
    const writer = cs.writable.getWriter();
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    const writeDone = writer.write(copy).then(() => writer.close());
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = cs.readable.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    await writeDone;
    gz = concatChunks(chunks, total);
  }
  // RFC 1952: bytes 4..7 = MTIME, byte 9 = OS. Zeroing them makes compression deterministic.
  if (gz.length >= 10 && gz[0] === 0x1f && gz[1] === 0x8b && gz[2] === 0x08) {
    gz[4] = 0;
    gz[5] = 0;
    gz[6] = 0;
    gz[7] = 0;
    gz[9] = 0;
  }
  return gz;
}

/** Bounded streaming gzip decompression that aborts immediately if output exceeds `maxBytes` (zip-bomb protection). */
export async function gunzipBounded(compressed: Uint8Array, maxBytes: number = PACK_UNCOMPRESSED_MAX): Promise<Uint8Array> {
  if (compressed.length === 0) badPack("empty gzip payload");
  const ds = new DecompressionStream("gzip");
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let exceeded = false;

  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  // Write compressed bytes asynchronously while draining the reader so backpressure never deadlocks.
  const writePromise = (async () => {
    try {
      await writer.write(copy);
      await writer.close();
    } catch {
      // Aborted by reader on size limit or malformed stream.
    }
  })();

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        exceeded = true;
        await reader.cancel().catch(() => {});
        await writer.abort().catch(() => {});
        badPack(`decompressed size exceeds limit (${maxBytes} bytes)`);
      }
      chunks.push(value);
    }
  } catch (err) {
    if (exceeded) throw err;
    badPack(`corrupt gzip stream (${err instanceof Error ? err.message : String(err)})`);
  } finally {
    await writePromise;
  }
  return concatChunks(chunks, total);
}

function concatChunks(chunks: readonly Uint8Array[], total: number): Uint8Array {
  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0]!.slice();
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

function comparePaths(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function decodeUtf8Strict(bytes: Uint8Array, label: string): string {
  try {
    return dec.decode(bytes);
  } catch {
    badPack(`invalid UTF-8 in ${label}`);
  }
}

/** Encode strictly validated client-safe file entries into the uncompressed `SCRIMPK1` binary framing. */
export function encodePackArchive(entries: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const sorted: { readonly path: string; readonly pathBytes: Uint8Array; readonly data: Uint8Array }[] = [];
  const seenLower = new Set<string>();
  let totalSize = 8 + 4;
  for (const [rawPath, data] of entries) {
    const path = normalizeClientPackPath(rawPath);
    if (!path) badPack(`disallowed file path "${rawPath}"`);
    const lower = path.toLowerCase();
    if (seenLower.has(lower)) badPack(`duplicate entry "${path}"`);
    seenLower.add(lower);
    if (isUiPath(path) && data.byteLength > UI_FILE_BYTES_MOST) {
      badPack(`UI file "${path}" exceeds size limit (${UI_FILE_BYTES_MOST} bytes)`);
    }
    const pathBytes = enc.encode(path);
    if (pathBytes.length === 0 || pathBytes.length > 0xffff) badPack(`path too long "${path}"`);
    sorted.push({ path, pathBytes, data });
    totalSize += 2 + pathBytes.length + 4 + data.byteLength;
  }
  if (sorted.length === 0) badPack("archive must contain at least scrim.json");
  if (sorted.length > PACK_FILES_MAX) badPack(`file count ${sorted.length} exceeds limit of ${PACK_FILES_MAX}`);
  if (totalSize > PACK_UNCOMPRESSED_MAX) badPack(`uncompressed size ${totalSize} exceeds limit of ${PACK_UNCOMPRESSED_MAX} bytes`);
  sorted.sort((a, b) => comparePaths(a.path, b.path));

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  out.set(MAGIC_BYTES, 0);
  view.setUint32(8, sorted.length, true);
  let offset = 12;
  for (const item of sorted) {
    view.setUint16(offset, item.pathBytes.length, true);
    offset += 2;
    out.set(item.pathBytes, offset);
    offset += item.pathBytes.length;
    view.setUint32(offset, item.data.byteLength, true);
    offset += 4;
    out.set(item.data, offset);
    offset += item.data.byteLength;
  }
  return out;
}

/** Decode and strictly validate an uncompressed `SCRIMPK1` archive buffer. */
export function decodePackArchive(raw: Uint8Array): Map<string, Uint8Array> {
  if (raw.byteLength < 12) badPack("archive too short");
  if (raw.byteLength > PACK_UNCOMPRESSED_MAX) badPack(`uncompressed size exceeds limit (${PACK_UNCOMPRESSED_MAX} bytes)`);
  for (let i = 0; i < 8; i++) {
    if (raw[i] !== MAGIC_BYTES[i]) badPack("invalid archive magic header");
  }
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const count = view.getUint32(8, true);
  if (count < 1 || count > PACK_FILES_MAX) badPack(`invalid file count ${count}`);

  const files = new Map<string, Uint8Array>();
  const seenLower = new Set<string>();
  let offset = 12;
  for (let i = 0; i < count; i++) {
    if (offset + 2 > raw.byteLength) badPack("truncated path length");
    const pathLen = view.getUint16(offset, true);
    offset += 2;
    if (pathLen === 0 || offset + pathLen + 4 > raw.byteLength) badPack("truncated file header");
    const rawPath = decodeUtf8Strict(raw.subarray(offset, offset + pathLen), "entry path");
    offset += pathLen;
    const path = normalizeClientPackPath(rawPath);
    if (!path || path !== rawPath) badPack(`unsafe or disallowed entry path "${rawPath}"`);
    const lower = path.toLowerCase();
    if (files.has(path) || seenLower.has(lower)) badPack(`duplicate entry "${path}"`);
    seenLower.add(lower);
    const dataLen = view.getUint32(offset, true);
    offset += 4;
    if (offset + dataLen > raw.byteLength) badPack(`truncated payload for "${path}"`);
    if (isUiPath(path) && dataLen > UI_FILE_BYTES_MOST) {
      badPack(`UI file "${path}" exceeds size limit (${UI_FILE_BYTES_MOST} bytes)`);
    }
    files.set(path, raw.slice(offset, offset + dataLen));
    offset += dataLen;
  }
  if (offset !== raw.byteLength) badPack("trailing bytes after archive entries");
  return files;
}

/**
 * Pack ONLY client-safe files from an addon package into a gzip-compressed `.scrimpack` bundle.
 * Server-only `scripts/**` and disallowed extensions outside `ui/` are strictly excluded; `scrim.json`
 * is sanitized with `scripts` stripped. Safe `ui/*.ts` sources are transpiled to `ui/*.js` automatically
 * when a transpiler is available.
 */
export async function packClientBundle(
  manifest: PackageManifest,
  packageFiles: ReadonlyMap<string, Uint8Array>,
  options: PackClientOptions = {},
): Promise<PackedBundle> {
  const clientManifest = sanitizeManifestForClient(manifest);
  const entries = new Map<string, Uint8Array>();
  entries.set(PACKAGE_MANIFEST, enc.encode(`${JSON.stringify(clientManifest, null, 2)}\n`));

  const transpiler = options.transpileUiTs !== undefined ? options.transpileUiTs : defaultUiTsTranspiler();
  const explicitJs = new Set<string>();
  for (const rawPath of packageFiles.keys()) {
    const norm = normalizeClientPackPath(rawPath);
    if (norm && isUiPath(norm) && norm.endsWith(".js")) explicitJs.add(norm);
  }

  for (const [rawPath, bytes] of packageFiles) {
    const uiTs = normalizeUiTsPath(rawPath);
    if (uiTs) {
      if (!transpiler) continue;
      const jsPath = uiTs.replace(/\.ts$/i, ".js");
      if (explicitJs.has(jsPath)) continue;
      const compiled = transpiler(dec.decode(bytes), uiTs);
      entries.set(jsPath, enc.encode(compiled));
      continue;
    }
    const norm = normalizeClientPackPath(rawPath);
    // Strictly exclude server scripts, disallowed extensions, hidden files, and raw unsanitized scrim.json.
    if (!norm || norm === PACKAGE_MANIFEST) continue;
    entries.set(norm, bytes);
  }
  parsePackageShaders(entries);

  const uncompressed = encodePackArchive(entries);
  const compressed = await gzipBytes(uncompressed);
  if (compressed.byteLength > PACK_COMPRESSED_MAX) {
    badPack(`compressed bundle size ${compressed.byteLength} exceeds limit of ${PACK_COMPRESSED_MAX} bytes`);
  }
  const hash = await sha256Hex(compressed);
  const files = [...entries.keys()].sort(comparePaths);
  return {
    bytes: compressed,
    hash,
    size: compressed.byteLength,
    uncompressedSize: uncompressed.byteLength,
    files,
    manifest: clientManifest,
  };
}

/**
 * Verify SHA-256, decompress with zip-bomb protection, validate every file path & schema,
 * and extract the client-safe manifest, custom map (if any), static data, and assets.
 */
export async function unpackClientBundle(compressed: Uint8Array, expectedHash?: string): Promise<UnpackedPackage> {
  if (compressed.byteLength === 0 || compressed.byteLength > PACK_COMPRESSED_MAX) {
    badPack(`compressed size ${compressed.byteLength} out of bounds (1..${PACK_COMPRESSED_MAX})`);
  }
  if (expectedHash !== undefined && !isPackHash(expectedHash)) {
    badPack("expected SHA-256 hash is malformed");
  }
  const actualHash = await sha256Hex(compressed);
  if (expectedHash !== undefined && actualHash !== expectedHash) {
    badPack("SHA-256 hash mismatch");
  }

  const raw = await gunzipBounded(compressed, PACK_UNCOMPRESSED_MAX);
  const files = decodePackArchive(raw);

  const manifestBytes = files.get(PACKAGE_MANIFEST);
  if (!manifestBytes) badPack(`missing ${PACKAGE_MANIFEST}`);
  if (manifestBytes.byteLength > PACKAGE_MANIFEST_BYTES_MOST) badPack(`${PACKAGE_MANIFEST} exceeds size limit`);
  const parsedManifest = parseClientPackageManifest(decodeUtf8Strict(manifestBytes, PACKAGE_MANIFEST));
  if (!parsedManifest.ok) badPack(parsedManifest.error);
  const manifest = parsedManifest.manifest;

  let customMap: MapDef | undefined;
  if (isPackageMapPath(manifest.map)) {
    const mapBytes = files.get(manifest.map!);
    if (!mapBytes) badPack(`declared map "${manifest.map}" is missing from pack`);
    customMap = parseJsonMap(decodeUtf8Strict(mapBytes, manifest.map!));
  }

  let attributes: PackageAttributesData | undefined;
  if (manifest.data?.attributes) {
    const attrBytes = files.get(manifest.data.attributes);
    if (!attrBytes) badPack(`declared attributes data "${manifest.data.attributes}" is missing from pack`);
    if (attrBytes.byteLength > PACKAGE_DATA_BYTES_MOST) badPack(`declared attributes data exceeds size limit`);
    attributes = parseAttributesData(decodeUtf8Strict(attrBytes, manifest.data.attributes));
  }

  let teams: readonly TeamDisplayOverride[] | undefined;
  if (manifest.data?.teams) {
    const teamBytes = files.get(manifest.data.teams);
    if (!teamBytes) badPack(`declared teams data "${manifest.data.teams}" is missing from pack`);
    if (teamBytes.byteLength > PACKAGE_DATA_BYTES_MOST) badPack(`declared teams data exceeds size limit`);
    teams = parseTeamsData(decodeUtf8Strict(teamBytes, manifest.data.teams));
  }

  let items: readonly CustomItemSpec[] | undefined;
  if (manifest.data?.items) {
    const itemBytes = files.get(manifest.data.items);
    if (!itemBytes) badPack(`declared items data "${manifest.data.items}" is missing from pack`);
    if (itemBytes.byteLength > PACKAGE_DATA_BYTES_MOST) badPack(`declared items data exceeds size limit`);
    items = parseItemsData(decodeUtf8Strict(itemBytes, manifest.data.items));
  }

  let models: PackageModelsData | undefined;
  if (manifest.data?.models) {
    const modelBytes = files.get(manifest.data.models);
    if (!modelBytes) badPack(`declared models data "${manifest.data.models}" is missing from pack`);
    if (modelBytes.byteLength > PACKAGE_DATA_BYTES_MOST) badPack(`declared models data exceeds size limit`);
    models = parseModelsData(decodeUtf8Strict(modelBytes, manifest.data.models));
  }

  let vfx: readonly VfxRecipe[] | undefined;
  if (manifest.data?.vfx) {
    const vfxBytes = files.get(manifest.data.vfx);
    if (!vfxBytes) badPack(`declared vfx data "${manifest.data.vfx}" is missing from pack`);
    if (vfxBytes.byteLength > PACKAGE_DATA_BYTES_MOST) badPack(`declared vfx data exceeds size limit`);
    vfx = parseVfxData(decodeUtf8Strict(vfxBytes, manifest.data.vfx));
  }

  const data: PackageDataBundle | undefined =
    attributes || teams || items || models || vfx
      ? {
          ...(attributes ? { attributes } : {}),
          ...(teams ? { teams } : {}),
          ...(items ? { items } : {}),
          ...(models ? { models } : {}),
          ...(vfx ? { vfx } : {}),
        }
      : undefined;

  const shaders = parsePackageShaders(files);

  const assets = new Map<string, Uint8Array>();
  const uiFiles = new Map<string, Uint8Array>();
  for (const [path, bytes] of files) {
    if (isUiPath(path)) {
      uiFiles.set(path, bytes);
    } else if (!path.endsWith(".json") && !path.toLowerCase().endsWith(".frag")) {
      assets.set(path, bytes);
    }
  }

  if (manifest.ui?.entry && !uiFiles.has(manifest.ui.entry)) {
    badPack(`declared ui entry "${manifest.ui.entry}" is missing from pack`);
  }
  const uiEntry = resolveUiEntry(manifest, uiFiles);

  return {
    hash: actualHash,
    size: compressed.byteLength,
    manifest,
    files,
    ...(customMap ? { customMap } : {}),
    ...(data ? { data } : {}),
    ...(shaders.size > 0 ? { shaders } : {}),
    assets,
    ...(uiFiles.size > 0 ? { uiFiles } : {}),
    ...(uiEntry ? { uiEntry } : {}),
  };
}
