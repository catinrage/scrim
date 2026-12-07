/**
 * Build-time manifest generation & runtime file integrity verification for the desktop app (`desktop/`).
 *
 * Uses streaming Node `crypto.createHash("sha256")` so checking `app.asar` (~13 MB) and `scrim-server.exe` (~85 MB)
 * runs quickly without spiking memory.
 */
import { createHash } from "node:crypto";
import { closeSync, createReadStream, fstatSync, openSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  INTEGRITY_FILE,
  parseIntegrityManifest,
  serializeIntegrityManifest,
  type IntegrityManifest,
  type IntegrityReport,
} from "../src/core/integrity";

/** Open a raw OS file descriptor bypassing Electron's virtual `.asar` filesystem interception. */
function openRawFile(filePath: string): number {
  const proc = process as { noAsar?: boolean };
  const prev = proc.noAsar;
  proc.noAsar = true;
  try {
    const fd = openSync(filePath, "r");
    try {
      if (!fstatSync(fd).isFile()) {
        closeSync(fd);
        throw new Error(`Not a regular file: ${filePath}`);
      }
      return fd;
    } catch (err) {
      try {
        closeSync(fd);
      } catch {
        // Already closed.
      }
      throw err;
    }
  } finally {
    proc.noAsar = prev;
  }
}

/** Stream-compute the lowercase SHA-256 hex digest of a file on disk (safe on `.asar` files inside Electron). */
export function sha256File(filePath: string): Promise<string> {
  return new Promise((resolveHash, rejectHash) => {
    let fd: number;
    try {
      fd = openRawFile(filePath);
    } catch (err) {
      rejectHash(err);
      return;
    }
    const hash = createHash("sha256");
    const stream = createReadStream("", { fd, autoClose: true });
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", rejectHash);
    stream.on("end", () => resolveHash(hash.digest("hex")));
  });
}

/** Compute a deterministic SHA-256 digest over every file in a compiled game bundle directory (`dist/`). */
export async function computeDirBundleHash(dir: string): Promise<string> {
  const root = resolve(dir);
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((e) => !e.isDirectory())
    .map((e) => `${e.parentPath}/${e.name}`.slice(root.length + 1).replaceAll("\\", "/"))
    .sort();
  const hash = createHash("sha256");
  for (const rel of files) {
    // Exclude build.json so timestamps don't perturb bundle identity if needed; include all code/assets/wasm.
    if (rel === "build.json") continue;
    hash.update(rel);
    hash.update("\0");
    hash.update(await sha256File(join(root, rel)));
    hash.update("\n");
  }
  return hash.digest("hex");
}

/** Generate and write `resources/integrity.json` for a freshly packaged desktop app folder. */
export async function writeInstallIntegrityManifest(
  packagedDir: string,
  distDir: string,
  build: string,
  serverFile: string | null,
): Promise<IntegrityManifest> {
  const resourcesDir = join(packagedDir, "resources");
  const targets = ["app.asar", ...(serverFile ? [serverFile] : [])];
  const files: Record<string, string> = {};
  for (const name of targets) {
    files[name] = await sha256File(join(resourcesDir, name));
  }
  const bundleHash = await computeDirBundleHash(distDir);
  const manifest: IntegrityManifest = { version: 1, build, bundleHash, files };
  await writeFile(join(resourcesDir, INTEGRITY_FILE), serializeIntegrityManifest(manifest), "utf8");
  return manifest;
}

/** Verify every file recorded in `<resourcesDir>/integrity.json` against disk. */
export async function verifyInstallIntegrity(resourcesDir: string): Promise<IntegrityReport> {
  const manifestPath = join(resourcesDir, INTEGRITY_FILE);
  let raw: string;
  try {
    raw = await readFile(manifestPath, "utf8");
  } catch {
    return {
      ok: false,
      verified: false,
      build: "",
      bundleHash: "",
      missing: [INTEGRITY_FILE],
      mismatched: [],
      reason: `Missing ${INTEGRITY_FILE} in installation directory.`,
    };
  }
  const manifest = parseIntegrityManifest(raw);
  if (!manifest) {
    return {
      ok: false,
      verified: true,
      build: "",
      bundleHash: "",
      missing: [],
      mismatched: [INTEGRITY_FILE],
      reason: `Corrupted ${INTEGRITY_FILE} manifest.`,
    };
  }

  const missing: string[] = [];
  const mismatched: string[] = [];
  for (const [name, expected] of Object.entries(manifest.files)) {
    const target = join(resourcesDir, name);
    try {
      const actual = await sha256File(target);
      if (actual !== expected) mismatched.push(name);
    } catch {
      missing.push(name);
    }
  }

  const ok = missing.length === 0 && mismatched.length === 0;
  let reason: string | undefined;
  if (!ok) {
    const parts: string[] = [];
    if (missing.length > 0) parts.push(`missing: ${missing.join(", ")}`);
    if (mismatched.length > 0) parts.push(`modified/corrupted: ${mismatched.join(", ")}`);
    reason = `Install integrity check failed (${parts.join("; ")}).`;
  }
  return {
    ok,
    verified: true,
    build: manifest.build,
    bundleHash: ok ? manifest.bundleHash : "",
    missing,
    mismatched,
    ...(reason ? { reason } : {}),
  };
}
