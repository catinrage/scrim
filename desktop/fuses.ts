/**
 * Native Electron Fuse hardening (`@electron/fuses`) applied during desktop packaging (`desktop/build.ts`).
 *
 * Flips Electron's compile-time FuseV1 wire directly in `Scrim.exe` / `scrim-app`:
 * - Disables `RunAsNode`, `EnableNodeOptionsEnvironmentVariable`, `EnableNodeCliInspectArguments`,
 *   and `GrantFileProtocolExtraPrivileges` (closes env-var / inspector injection & `file://` privileges).
 * - Enables `OnlyLoadAppFromAsar` (blocks dropping an unpacked `resources/app/` override folder).
 * - Enables `EnableEmbeddedAsarIntegrityValidation` on Windows (where `@electron/packager` embeds the
 *   ASAR header SHA-256 in the PE `Integrity` resource via `resedit`; Electron refuses to boot if
 *   `resources/app.asar` is modified or corrupted).
 */
import { flipFuses, FuseState, FuseV1Options, FuseVersion, getCurrentFuseWire } from "@electron/fuses";

export interface FusePolicyOptions {
  readonly linux: boolean;
}

/** Exact FuseV1 security policy applied to packaged Scrim binaries. */
export function desktopFuseConfig(o: FusePolicyOptions): {
  readonly version: FuseVersion.V1;
  readonly [FuseV1Options.RunAsNode]: boolean;
  readonly [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: boolean;
  readonly [FuseV1Options.EnableNodeCliInspectArguments]: boolean;
  readonly [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: boolean;
  readonly [FuseV1Options.OnlyLoadAppFromAsar]: boolean;
  readonly [FuseV1Options.GrantFileProtocolExtraPrivileges]: boolean;
} {
  return {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    // Electron enforces embedded ASAR integrity natively via PE resource on Windows (not Linux ELF).
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: !o.linux,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
  };
}

/** Flip Electron's security & ASAR integrity fuses inside `exePath` and verify the resulting wire. */
export async function hardenElectronBinary(exePath: string, o: FusePolicyOptions): Promise<void> {
  await flipFuses(exePath, desktopFuseConfig(o));
  await verifyElectronFuses(exePath, o);
}

/** Verify every expected fuse in `exePath` matches Scrim's hardening policy. Throws on mismatch. */
export async function verifyElectronFuses(exePath: string, o: FusePolicyOptions): Promise<void> {
  const wire = await getCurrentFuseWire(exePath);
  if (wire.version !== FuseVersion.V1) {
    throw new Error(`${exePath}: expected Electron FuseV1 wire, got version "${wire.version}"`);
  }
  const expected = desktopFuseConfig(o);
  const checks: readonly [FuseV1Options, boolean][] = [
    [FuseV1Options.RunAsNode, expected[FuseV1Options.RunAsNode]],
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable, expected[FuseV1Options.EnableNodeOptionsEnvironmentVariable]],
    [FuseV1Options.EnableNodeCliInspectArguments, expected[FuseV1Options.EnableNodeCliInspectArguments]],
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation, expected[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]],
    [FuseV1Options.OnlyLoadAppFromAsar, expected[FuseV1Options.OnlyLoadAppFromAsar]],
    [FuseV1Options.GrantFileProtocolExtraPrivileges, expected[FuseV1Options.GrantFileProtocolExtraPrivileges]],
  ];
  for (const [opt, want] of checks) {
    const actual = wire[opt];
    const wantByte = want ? FuseState.ENABLE : FuseState.DISABLE;
    if (actual !== wantByte) {
      throw new Error(`${exePath}: Electron fuse ${FuseV1Options[opt]} expected ${want ? "ENABLED" : "DISABLED"}, got ${actual}`);
    }
  }
}
