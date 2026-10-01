import { describe, expect, test } from "bun:test";

const read = (file: string): Promise<string> => Bun.file(new URL(`../${file}`, import.meta.url)).text();

describe("the desktop app's boot report (desktop/boot-report.ts)", () => {
  test("reads the game's boot report from the global the game publishes its debug API on", async () => {
    // The script that reads it runs in the page as text, so no type ties it to the game: this does.
    const global = /window\.(__\w+) = createDebugApi\(/.exec(await read("src/main.ts"))?.[1];
    expect(global).toBeDefined();
    const script = /const READ_REPORT = "(.*)";/.exec(await read("desktop/boot-report.ts"))?.[1] ?? "";
    expect(script).toContain(`window.${global}.boot`);
    expect(script.match(/window\.__\w+/g)?.every((name) => name === `window.${global}`)).toBe(true);
  });
});
