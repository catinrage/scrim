import { describe, expect, test } from "bun:test";
import { clearPreferenceScript, GPU_PREFERENCE_KEY, preferenceValue, setPreferenceScript } from "../desktop/gpu-preference";

describe("Windows' per-app graphics preference (desktop/gpu-preference.ts)", () => {
  test("the value Windows reads: 2 is the high-performance GPU, 1 the power-saving one", () => {
    expect(preferenceValue("high-performance")).toBe("GpuPreference=2;");
    expect(preferenceValue("power-saving")).toBe("GpuPreference=1;");
    expect(GPU_PREFERENCE_KEY).toBe("HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences");
  });

  test("setting it names one exe by its path, and makes the key for a user who has none", () => {
    const script = setPreferenceScript("C:\\Users\\o'neil\\Scrim\\Scrim.exe", "high-performance");
    expect(script).toContain("if (-not (Test-Path 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences')) { New-Item");
    expect(script).toContain("-Name 'C:\\Users\\o''neil\\Scrim\\Scrim.exe' -Value 'GpuPreference=2;' -Type String");
  });

  test("clearing it removes that exe's value and nothing else", () => {
    const script = clearPreferenceScript("C:\\Temp\\lab\\app\\Scrim.exe");
    expect(script).toContain("Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences' -Name 'C:\\Temp\\lab\\app\\Scrim.exe'");
    expect(script).not.toContain("Remove-Item ");
  });
});
