/**
 * Custom post-processing shaders carried inside addon packages (`shaders/*.frag`).
 *
 * Enforces strict package limits (max 8 shaders per package, max 24 KB each) and runs the static
 * GLSL validator (`validateCustomPostShader`) before any shader enters the client.
 * Also provides a match-scoped registry (`installCustomShaders`) cleaned up on match end / package unload.
 */
import {
  MAX_CUSTOM_SHADER_BYTES,
  validateCustomPostShader,
} from "../render/shader-validator";

export const MAX_PACKAGE_SHADERS = 8;
export const PACKAGE_SHADER_BYTES_MOST = MAX_CUSTOM_SHADER_BYTES;
export const SHADER_FILE_RE = /^shaders\/([a-zA-Z0-9][a-zA-Z0-9._-]{0,47})\.frag$/i;

/** A statically validated custom post shader extracted from a package. */
export interface ValidatedPackageShader {
  readonly id: string;
  readonly path: string;
  readonly wrappedSource: string;
  readonly uniformSlots: ReadonlyMap<string, number>;
  readonly textureFetches: number;
  readonly maxLoopDepth: number;
}

const dec = new TextDecoder("utf-8", { fatal: true });

/** True if `relPath` is a valid package shader path (`shaders/<id>.frag`). */
export const isPackageShaderPath = (relPath: string): boolean => SHADER_FILE_RE.test(relPath);

/** Extract the shader id from a `shaders/<id>.frag` path, or `null` if invalid. */
export function shaderIdFromPath(relPath: string): string | null {
  const m = SHADER_FILE_RE.exec(relPath);
  return m ? m[1]! : null;
}

/**
 * Scan and strictly validate all `shaders/*.frag` entries in a package file map.
 * Throws if limits are exceeded or any shader fails static GLSL validation.
 */
export function parsePackageShaders(files: ReadonlyMap<string, Uint8Array>): ReadonlyMap<string, ValidatedPackageShader> {
  const out = new Map<string, ValidatedPackageShader>();
  for (const [path, bytes] of files) {
    if (!path.toLowerCase().endsWith(".frag")) continue;
    const id = shaderIdFromPath(path);
    if (!id) throw new Error(`Invalid shader path "${path}" (must be shaders/<id>.frag)`);
    if (out.size >= MAX_PACKAGE_SHADERS) {
      throw new Error(`Package exceeds maximum of ${MAX_PACKAGE_SHADERS} custom shaders`);
    }
    if (bytes.byteLength === 0 || bytes.byteLength > PACKAGE_SHADER_BYTES_MOST) {
      throw new Error(`Shader "${path}" size (${bytes.byteLength} bytes) out of bounds (1..${PACKAGE_SHADER_BYTES_MOST})`);
    }
    let source: string;
    try {
      source = dec.decode(bytes);
    } catch {
      throw new Error(`Shader "${path}" is not valid UTF-8 text`);
    }
    const res = validateCustomPostShader(source);
    if (!res.ok) throw new Error(`Shader "${path}" failed validation: ${res.error}`);
    out.set(id, {
      id,
      path,
      wrappedSource: res.wrappedSource,
      uniformSlots: res.uniformSlots,
      textureFetches: res.textureFetches,
      maxLoopDepth: res.maxLoopDepth,
    });
  }
  return out;
}

/** Match-scoped active package shaders, installed for the lifetime of a match and cleared on unload. */
const activeShaders = new Map<string, ValidatedPackageShader>();
let activeShaderVersion = 0;

/** Install validated custom shaders for the active match; returns an idempotent cleanup callback. */
export function installCustomShaders(shaders: ReadonlyMap<string, ValidatedPackageShader>): () => void {
  const added: string[] = [];
  for (const [id, entry] of shaders) {
    activeShaders.set(id, entry);
    added.push(id);
  }
  activeShaderVersion++;
  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    for (const id of added) activeShaders.delete(id);
    activeShaderVersion++;
  };
}

/** Look up an installed validated custom shader by id. */
export const getInstalledCustomShader = (id: string): ValidatedPackageShader | undefined => activeShaders.get(id);

/** Current generation counter bumped whenever installed custom shaders change. */
export const customShaderRegistryVersion = (): number => activeShaderVersion;

/** Clear all installed custom shaders (used on full reset / test teardown). */
export function clearInstalledCustomShaders(): void {
  if (activeShaders.size === 0) return;
  activeShaders.clear();
  activeShaderVersion++;
}
