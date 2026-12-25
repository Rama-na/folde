import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright-core";

/**
 * Whichever Chromium there is: one named on purpose, the one this project's cloud
 * machine carries, or the one Playwright downloaded for itself in CI.
 */
export function launchBrowser(args: string[] = []): Promise<Browser> {
  const known = [process.env.CHROMIUM_PATH, "/opt/pw-browsers/chromium"].find(
    (path) => path && existsSync(path),
  );
  return chromium.launch({ args, ...(known ? { executablePath: known } : {}) });
}
