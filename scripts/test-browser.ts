/** Every journey, against the server build. Run `npm run build:server` first. */
import { spawn } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { runJourneys } from "./journeys";

const PORT = 3311;
const ORIGIN = `http://127.0.0.1:${PORT}`;

async function main(): Promise<void> {
  if (!existsSync(".next-server/standalone/server.js")) throw new Error("No server build. Run npm run build:server first.");
  cpSync(".next-server/static", ".next-server/standalone/.next-server/static", { recursive: true });
  cpSync("public", ".next-server/standalone/public", { recursive: true });
  const server = spawn("node", [".next-server/standalone/server.js"], {
    env: { ...process.env, PORT: String(PORT), HOSTNAME: "127.0.0.1" },
    stdio: "ignore",
  });
  try {
    for (let tries = 0; !(await fetch(ORIGIN).then((r) => r.ok, () => false)); tries++) {
      if (tries > 150) throw new Error("The server did not start.");
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    const failures = await runJourneys(ORIGIN, process.argv[2]);
    console.log(failures === 0 ? "\nAll browser checks passed.\n" : `\n${failures} browser check(s) FAILED.\n`);
    process.exitCode = failures === 0 ? 0 : 1;
  } finally {
    server.kill();
  }
}
void main();
