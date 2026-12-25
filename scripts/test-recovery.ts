/**
 * What happens when it does not go well, in a real browser against the static export.
 *
 * Cancelling, a worker that never loads, a worker that dies partway, and a worker
 * that goes silent. Each of these used to end in something that looked like success
 * or like nothing at all.
 *
 * `OUT_DIR` points it at another build, which is how these were seen to fail on the
 * code they were written about.
 */
import { gzipSync } from "node:zlib";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Browser, Page } from "playwright-core";
import { launchBrowser } from "./browser";
import { check, finish, section } from "./check";
import { buildPile, pileExists } from "./make-pile";
import { serveStatic } from "./serve-static";

const PORT = Number(process.env.PORT ?? 3313);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const OUT = resolve(process.env.OUT_DIR ?? "out");
const FIXTURES = join(process.cwd(), "tests", "fixtures");
const PILE = join(FIXTURES, "pile");

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

/** Up to the point of starting. The limits these use are the ones it opens with. */
async function review(page: Page, files: string[], where: "a form" | "an email"): Promise<void> {
  await page.goto(ORIGIN);
  await page.getByRole("tab", { name: `For ${where}` }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Choose files" }).filter({ visible: true }).click(),
  ]);
  await chooser.setFiles(files);
  await page.getByRole("list", { name: "Files" }).waitFor();
}

async function load(page: Page, files: string[], where: "a form" | "an email"): Promise<void> {
  await review(page, files, where);
  await page.getByRole("button", { name: /^Fit under/ }).click();
}

const says = async (page: Page, text: RegExp): Promise<boolean> =>
  (await page.locator("body").innerText()).search(text) >= 0;

/**
 * Take a worker down after it has handed over this many files, the way a phone does:
 * no message, no goodbye, just the browser's own error event on the page's side.
 */
const killAfter = (files: number) => `
  const Real = window.Worker;
  let armed = true;
  window.Worker = class extends Real {
    constructor(...args) {
      super(...args);
      let seen = 0;
      super.addEventListener("message", (event) => {
        if (event.data?.type !== "file" || !armed || ++seen < ${files}) return;
        armed = false;
        setTimeout(() => { this.terminate(); this.dispatchEvent(new ErrorEvent("error", { message: "" })); }, 0);
      });
    }
  };`;

async function cancelled(browser: Browser): Promise<void> {
  section("1. cancelling a run of 42 files");
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  const names = readdirSync(PILE).sort();
  await load(page, names.map((n) => join(PILE, n)), "an email");
  await page.waitForFunction(() => /\b([3-9]|[1-3]\d)\s*of 42/.test(document.body.innerText), null, { timeout: 120_000 });
  await page.getByRole("button", { name: "Stop" }).click();
  await page.waitForTimeout(400);

  check("it is not presented as finished", !(await says(page, /as sent|became|files fit/i)));
  check("no part of the job is offered for saving or sending", (await page.getByRole("button", { name: /^(Save|Share)/ }).count()) === 0);
  check("all 42 files are still loaded", await says(page, /42 files/));
  check("it says that it stopped", await says(page, /stopped/i));
  check("and it can be started again", await page.getByRole("button", { name: /^Fit under/ }).isEnabled());
  await context.close();
}

async function neverLoads(browser: Browser): Promise<void> {
  section("2. a worker that never starts");
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await page.addInitScript(`
    const Real = window.Worker;
    window.Worker = class extends Real { constructor(url, options) { super(window.breakWorkers ? "/missing.js" : url, options); } };`);
  await review(page, [join(FIXTURES, "photo.jpg")], "a form");
  await page.waitForTimeout(800);
  await page.evaluate("window.breakWorkers = true");
  await page.getByRole("button", { name: /^Fit under/ }).click();
  await page.waitForTimeout(2_500);
  check("it says that it stopped, instead of spinning", await says(page, /stopped early[\s\S]*1 of 1 file left to do/i), (await page.locator("main").innerText()).slice(0, 160).replace(/\s+/g, " "));
  check("and names the file", await says(page, /photo\.jpg/));

  await page.evaluate("window.breakWorkers = false");
  await page.getByRole("button", { name: /Try the rest again/ }).click({ timeout: 5_000 }).catch(() => undefined);
  const saved = await page.getByRole("button", { name: /^Save/ }).first().waitFor({ timeout: 60_000 }).then(() => true, () => false);
  check("trying again in a fresh worker finishes the job", saved);
  await context.close();
}

async function diesPartway(browser: Browser): Promise<void> {
  section("2. a worker that dies partway through");
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await page.addInitScript(killAfter(2));
  await load(
    page,
    ["photo-small.jpg", "signature.png", "text.pdf", "photo.jpg"].map((n) => join(FIXTURES, n)),
    "a form",
  );
  await page.waitForTimeout(8_000);
  check("it says how many are left and names them",
    (await says(page, /2 of 4 files left to do/i)) && (await says(page, /text\.pdf/)) && (await says(page, /photo\.jpg/)),
    (await page.locator("main").innerText()).slice(0, 200).replace(/\s+/g, " "));
  check("it does not claim to be finished", !(await says(page, /files fit/)));
  await page.getByRole("button", { name: /Try the rest again/ }).click({ timeout: 5_000 }).catch(() => undefined);
  const done = await page.getByRole("button", { name: /^Save/ }).first().waitFor({ timeout: 60_000 }).then(() => true, () => false);
  check("retrying keeps the first two and adds the rest", done && (await says(page, /4\s*files fit/)), done ? (await page.locator("main").innerText()).slice(0, 160).replace(/\s+/g, " ") : "never finished");
  await context.close();
}

async function goesQuiet(browser: Browser): Promise<void> {
  section("2. a worker that goes silent without an error");
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await page.clock.install();
  await page.addInitScript(`
    const Real = window.Worker;
    let mute = true;
    window.Worker = class extends Real { postMessage(message, ...rest) {
      if (message?.type === "shrink" && mute) { mute = false; return; }
      super.postMessage(message, ...rest);
    } };`);
  await load(page, [join(FIXTURES, "photo.jpg")], "a form");
  await page.clock.runFor(60_000);
  check("after a minute it says nothing has changed", await says(page, /nothing has changed for a while/i));
  await page.getByRole("button", { name: /Restart what is left/ }).click({ timeout: 5_000 }).catch(() => undefined);
  const done = await page.getByRole("button", { name: /^Save/ }).first().waitFor({ timeout: 60_000 }).then(() => true, () => false);
  check("and restarting finishes the job", done);
  await context.close();
}

async function budget(browser: Browser): Promise<void> {
  section("9. what opening the page costs");
  const page = await browser.newPage();
  const bodies: Promise<Buffer>[] = [];
  page.on("response", (r) => { if (/\.m?js(\?|$)/.test(r.url())) bodies.push(r.body()); });
  await page.goto(ORIGIN, { waitUntil: "networkidle" });
  const total = (await Promise.all(bodies)).reduce((n, b) => n + gzipSync(b).length, 0);
  check("under 200 KB of script before anything is chosen", total < 200_000, `${Math.round(total / 1000)} KB compressed, ${bodies.length} files`);
  console.log(`       ${Math.round(total / 1000)} KB compressed in ${bodies.length} files`);
  await page.close();
}

async function headers(browser: Browser): Promise<void> {
  section("the export's own rules");
  const page = await browser.newPage();
  const refused: string[] = [];
  page.on("console", (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) refused.push(m.text()); });
  const response = await page.goto(ORIGIN, { waitUntil: "networkidle" });
  const policy = response?.headers()["content-security-policy"] ?? "";
  check("a content policy is sent with the page", /default-src 'none'/.test(policy) && /frame-ancestors 'none'/.test(policy));
  check("and the page runs under it without a complaint", refused.length === 0, refused[0]);
  const escaped = await page.evaluate(() => fetch("https://example.com/", { method: "POST", body: "x" }).then(() => true, () => false));
  check("the browser itself refuses to send anything elsewhere", !escaped && refused.length > 0);
  const missing = await page.goto(`${ORIGIN}/no-such-page/`);
  check("an unknown address gets a real 404 page", missing?.status() === 404 && (await page.getByRole("link", { name: /limit/i }).count()) > 0);
  await page.close();
}

async function main(): Promise<void> {
  if (!existsSync(join(OUT, "index.html"))) throw new Error("No static build. Run npm run build:static first.");
  if (!pileExists()) await buildPile();
  const server = await serveStatic(PORT, OUT);
  const browser = await launchBrowser();
  const only = process.argv[2];
  const steps = { cancelled, neverLoads, diesPartway, goesQuiet, budget, headers };
  try {
    for (const [name, step] of Object.entries(steps)) {
      if (only && only !== name) continue;
      try { await step(browser); } catch (err) { check(`${name} ran to the end`, false, err instanceof Error ? err.message.split("\n")[0] : String(err)); }
    }
  } finally {
    await browser.close();
    server.close();
  }
  finish("recovery");
}
void main();
