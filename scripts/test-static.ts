/**
 * Every journey, against the static export: plain files with nothing running behind them.
 * This is what is deployed. Run `npm run build:static` first.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { runJourneys } from "./journeys";
import { serveStatic } from "./serve-static";

const PORT = 3321;

async function main(): Promise<void> {
  if (!existsSync(join(process.cwd(), "out", "index.html"))) throw new Error("No static build. Run npm run build:static first.");

  /*
   * Everything the bundle asks for by absolute path has to be in the export.
   *
   * pdf.js's worker is the one that matters and the one that went missing: it is
   * copied into public/ by a prebuild hook, it is gitignored, and npm keys its
   * hooks to the exact script name — so `prebuild` ran for `npm run build` and not
   * for `npm run build:static`, which is the command the deploy uses. Every
   * deployed build shipped without it for weeks. Nothing failed. pdf.js 404s, falls
   * back to running the renderer inline on the calling thread, and the app simply
   * becomes slow enough to look like it has hung.
   *
   * Checked against the chunks rather than against a hardcoded list, so a second
   * asset referenced this way is covered the day it is added.
   */
  const chunks = join(process.cwd(), "out", "_next", "static", "chunks");
  const referenced = new Set<string>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".js")) {
        for (const m of readFileSync(full, "utf8").matchAll(
          /"\/((?:[\w.-]+\/)*[\w.-]+\.(?:mjs|wasm|js))"/g,
        )) {
          referenced.add(m[1]);
        }
      }
    }
  };
  if (existsSync(chunks)) walk(chunks);
  const missing = [...referenced].filter(
    (ref) => !existsSync(join(process.cwd(), "out", ref)),
  );
  console.log(missing.length === 0 ? "  ok   every asset the bundle fetches by path is in the export" : `  FAIL missing from the export: ${missing.join(", ")}`);

  const server = await serveStatic(PORT);
  const failures = missing.length + (await runJourneys(`http://127.0.0.1:${PORT}`, process.argv[2]));
  server.close();
  console.log(failures === 0 ? "\nAll static checks passed.\n" : `\n${failures} static check(s) FAILED.\n`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
