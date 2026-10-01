/**
 * Windows' per-app graphics preference (Settings › System › Display › Graphics), from WSL: which GPU of a laptop with
 * two an exe is given — the value named by the exe's path under HKCU\Software\Microsoft\DirectX\UserGpuPreferences
 * ("GpuPreference=2;" the high-performance GPU, 1 the power-saving one, 0 or no value: Windows decides).
 */
import { powershell, psString } from "./windows";

export const GPU_PREFERENCE_KEY = "HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences";
export const GPU_PREFERENCES = { "power-saving": 1, "high-performance": 2 } as const;
export type GpuPreference = keyof typeof GPU_PREFERENCES;

/** The value Windows reads for a preference. */
export const preferenceValue = (preference: GpuPreference): string => `GpuPreference=${GPU_PREFERENCES[preference]};`;

/** PowerShell that sets the preference for one exe (a Windows path), making the key if this user has none yet. */
export function setPreferenceScript(exeWin: string, preference: GpuPreference): string {
  const key = psString(GPU_PREFERENCE_KEY);
  return [`if (-not (Test-Path ${key})) { New-Item -Path ${key} -Force | Out-Null }`, `Set-ItemProperty -Path ${key} -Name ${psString(exeWin)} -Value ${psString(preferenceValue(preference))} -Type String`].join("\n");
}

/** PowerShell that removes one exe's preference (nothing when it has none). */
export function clearPreferenceScript(exeWin: string): string {
  const key = psString(GPU_PREFERENCE_KEY);
  return `if (Test-Path ${key}) { Remove-ItemProperty -Path ${key} -Name ${psString(exeWin)} -ErrorAction SilentlyContinue }`;
}

export async function setGpuPreference(exeWin: string, preference: GpuPreference): Promise<void> {
  await powershell(setPreferenceScript(exeWin, preference));
}

export async function clearGpuPreference(exeWin: string): Promise<void> {
  await powershell(clearPreferenceScript(exeWin));
}
