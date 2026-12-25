/**
 * After one visit: the server is switched off and the work still gets done. Files shared
 * from another app arrive. Nothing but the site's own files is ever stored. And every
 * page a search engine is told about exists, says something of its own, and works.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Server } from "node:http";
import type { Browser, Page } from "playwright-core";
import { GUIDES } from "../lib/guides";
import { SITE_URL } from "../lib/site";
import { launchBrowser } from "./browser";
import { check, finish, section } from "./check";
import { App, fixture, PHONE, Report } from "./drive";
import { serveStatic } from "./serve-static";

const OUT = join(process.cwd(), "out");

const ready = (page: Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    for (let i = 0; i < 200 && !(registration.active?.state === "activated" && navigator.serviceWorker.controller); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return Boolean(navigator.serviceWorker.controller);
  });

/** Every address stored, and whether it is one of the site's own files, byte for byte. */
async function strangers(page: Page): Promise<string[]> {
  const stored = await page.evaluate(async () => {
    const all: [string, string][] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const body = await (await cache.match(request))?.arrayBuffer();
        const digest = await crypto.subtle.digest("SHA-256", body ?? new ArrayBuffer(0));
        all.push([decodeURIComponent(new URL(request.url).pathname), btoa(String.fromCharCode(...new Uint8Array(digest)))]);
      }
    }
    return all;
  });
  const { createHash } = await import("node:crypto");
  return stored
    .filter(([path, digest]) => {
      const file = join(OUT, path.endsWith("/") ? `${path}index.html` : path);
      return !existsSync(file) || createHash("sha256").update(readFileSync(file)).digest("base64") !== digest;
    })
    .map(([path]) => path);
}

async function offline(browser: Browser): Promise<void> {
  const PORT = 3331;
  const origin = `http://127.0.0.1:${PORT}`;
  const server: Server = await serveStatic(PORT);
  const t = new Report("offline");
  const app = await App.open(browser, origin, t, PHONE);
  const installed = await ready(app.page);
  const manifest = await app.page.locator('link[rel="manifest"]').count();
  await new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
  const down = await fetch(origin).then(() => false, () => true);
  await app.page.reload();
  const opened = await app.button("Choose files").waitFor({ timeout: 15_000 }).then(() => true, () => false);

  await app.choose(fixture("inverted-image.pdf"), fixture("photo.jpg"));
  await app.fit();
  const files = await app.saveMany(/^Save both$/, 2);
  await app.tool(/^PDF to Word/, fixture("text.pdf"));
  await app.press("Make the Word file");
  await app.finished();
  const word = await app.save();
  await app.page.goto(`${origin}/guide/ibps-photo-signature-size/`);
  const guide = await app.page.getByRole("heading", { level: 1 }).innerText();
  const strange = await strangers(app.page);
  await app.close();

  section("with no connection, after one visit");
  check("the app was kept, and can then be installed", installed && manifest === 1);
  check("the server really is off", down);
  check("it still opens", opened);
  check("a PDF and a photo still come out under the limit", files.length === 2 && files.every(({ bytes }) => bytes.length <= 200_000), files.map((f) => f.bytes.length).join());
  check("parts that had never been used work too", word.name === "text.docx" && word.bytes.length > 2_000);
  check("so do the pages of rules", /IBPS/.test(guide), guide);
  check("only the site's own files are stored, byte for byte", strange.length === 0, strange.join(", "));
  check("nothing else went wrong", t.failures === 0, t.lines.filter((line) => line.includes("FAIL")).join("; "));
}

async function shared(browser: Browser): Promise<void> {
  const PORT = 3332;
  const origin = `http://127.0.0.1:${PORT}`;
  const server = await serveStatic(PORT);
  const t = new Report("share");
  const app = await App.open(browser, origin, t, PHONE);
  await ready(app.page);
  let reached = false;
  server.on("request", (request) => {
    if (request.method !== "GET") reached = true;
  });
  // What Android does when somebody shares two files to the installed app.
  const bytes = [...readFileSync(fixture("photo-small.jpg"))];
  await app.page.evaluate((data) => {
    const form = document.createElement("form");
    Object.assign(form, { method: "POST", action: "/share/", enctype: "multipart/form-data" });
    const input = document.createElement("input");
    Object.assign(input, { type: "file", name: "files", multiple: true });
    const files = new DataTransfer();
    for (const name of ["from gallery.jpg", "from chat.jpg"]) files.items.add(new File([new Uint8Array(data)], name, { type: "image/jpeg" }));
    input.files = files.files;
    form.append(input);
    document.body.append(form);
    form.submit();
  }, bytes);
  const arrived = (await app.sees("from gallery.jpg", 15_000)) && (await app.sees("from chat.jpg"));
  const strange = await strangers(app.page);
  await app.page.reload();
  const again = await app.sees("from gallery.jpg", 1_500);
  server.close();

  section("files shared from another app");
  check("they arrive, ready to be fitted", arrived);
  check("without reaching the server", !reached);
  check("and are not stored", strange.length === 0 && !again, strange.join(", "));
  await app.page.context().close();
}

async function pages(browser: Browser): Promise<void> {
  const PORT = 3333;
  const origin = `http://127.0.0.1:${PORT}`;
  const server = await serveStatic(PORT);
  const map = readFileSync(join(OUT, "sitemap.xml"), "utf8");
  const listed = [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  const seen = { titles: new Set<string>(), descriptions: new Set<string>() };
  const wrong: string[] = [];
  const thin: string[] = [];
  const links = new Set<string>();
  for (const url of listed) {
    const path = url.slice(SITE_URL.length);
    const response = await page.goto(origin + path);
    const facts = await page.evaluate(() => {
      return {
        title: document.title,
        description: document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "",
        canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? "",
        image: document.querySelector('meta[property="og:image"]')?.getAttribute("content") ?? "",
        words: (document.querySelector("main")?.innerText ?? "").split(/\s+/).length,
        links: [...document.querySelectorAll("a[href]")].map((a) => (a as HTMLAnchorElement).href),
      };
    });
    if (response?.status() !== 200) wrong.push(`${path} is ${response?.status()}`);
    if (facts.canonical.replace(/\/$/, "") !== url.replace(/\/$/, "")) wrong.push(`${path} canonical is ${facts.canonical}`);
    if (!existsSync(join(OUT, new URL(facts.image || "http://x/none").pathname))) wrong.push(`${path} has no picture`);
    if (seen.titles.has(facts.title) || !facts.title) wrong.push(`${path} shares its title`);
    if (seen.descriptions.has(facts.description) || !facts.description) wrong.push(`${path} shares its description`);
    seen.titles.add(facts.title);
    seen.descriptions.add(facts.description);
    if (path.startsWith("/guide/") && path !== "/guide/" && facts.words < 170) thin.push(`${path} ${facts.words} words`);
    for (const link of facts.links) if (link.startsWith(origin)) links.add(new URL(link).pathname);
  }
  const dead: string[] = [];
  for (const link of links) if ((await fetch(origin + link)).status !== 200) dead.push(link);

  // Each page opens its tool already set up, and the files chosen there are still there after.
  const t = new Report("guides");
  const limit = await App.open(browser, origin, t, PHONE, "/guide/send-files-over-email-limit/");
  await limit.sound("a page about a job");
  await limit.give("Choose files", [fixture("photo.jpg"), fixture("text.pdf")]);
  const mail = (await limit.sees(/Under 5 MB an email|Fit under 5 MB an email/)) && (await limit.sees("photo.jpg"));
  await limit.press("Back");
  await limit.close();
  const form = await App.open(browser, origin, t, PHONE, "/guide/ibps-photo-signature-size/");
  await form.sound("a page about a form");
  await form.press("Prepare these files");
  const apply = await form.page.getByRole("heading", { name: "IBPS", level: 1 }).waitFor({ timeout: 8_000 }).then(() => true, () => false);
  await form.close();
  const tool = await App.open(browser, origin, t, PHONE, "/guide/arrange-pdf-pages/");
  await tool.give("Choose a PDF", [fixture("text.pdf")]);
  const arrange = await tool.page.getByRole("button", { name: "Page 6, in place 6" }).waitFor({ timeout: 20_000 }).then(() => true, () => false);
  // Reading the small print must not cost anybody their files.
  await tool.go("files");
  await tool.press("Menu");
  await tool.page.getByRole("link", { name: "Privacy" }).click();
  await tool.page.getByRole("heading", { name: "Privacy", level: 1 }).waitFor();
  await tool.page.getByRole("link", { name: "Open the app" }).click();
  await tool.button(/^Files/).click();
  const kept = await tool.sees("text.pdf");
  await tool.close();
  server.close();

  section("the pages people arrive on");
  check(`all ${listed.length} listed pages exist, with their own title, description, address and picture`, listed.length === GUIDES.length + 5 && wrong.length === 0, wrong.join("; "));
  check("none of them is thin", thin.length === 0, thin.join("; "));
  check(`all ${links.size} places they link to exist`, dead.length === 0, dead.join(", "));
  check("the email page opens the email limit with the files in it", mail);
  check("the IBPS page opens the IBPS list", apply);
  check("the arranging page opens the pages", arrange);
  check("files survive a visit to the privacy page", kept);
  check("and the pages are sound", t.failures === 0, t.lines.filter((line) => line.includes("FAIL")).join("; "));
  await context.close();
}

async function main(): Promise<void> {
  if (!existsSync(join(OUT, "sw.js"))) throw new Error("No static build. Run npm run build:static first.");
  const browser = await launchBrowser();
  const steps = { offline, shared, pages };
  await Promise.all(
    Object.entries(steps).map(([name, step]) =>
      step(browser).catch((err: unknown) => check(`${name} ran to the end`, false, err instanceof Error ? err.message.replace(/\s+/g, " ") : String(err))),
    ),
  );
  await browser.close();
  finish("offline and pages");
}
void main();
