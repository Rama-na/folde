/**
 * Driving the app the way a person does: press, choose, wait, save.
 *
 * One place knows what the controls are called. The journeys only say what somebody
 * wanted and what they were left holding.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, BrowserContext, BrowserContextOptions, Download, Locator, Page, Request } from "playwright-core";

export const FIXTURES = join(process.cwd(), "tests", "fixtures");
export const PILE = join(FIXTURES, "pile");
export const fixture = (name: string): string => join(FIXTURES, name);
export const sizeOf = (path: string): number => readFileSync(path).length;

export const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
export const DESKTOP: BrowserContextOptions = { viewport: { width: 1280, height: 860 } };

/** Results of one journey, kept together so several can run at once. */
export class Report {
  lines: string[] = [];
  failures = 0;
  constructor(readonly name: string) {}
  check(what: string, ok: boolean, detail = ""): void {
    if (!ok) this.failures += 1;
    this.lines.push(ok ? `  ok   ${what}` : `  FAIL ${what}${detail ? ` (${detail.slice(0, 300)})` : ""}`);
  }
  say(text: string): void {
    this.lines.push(`       ${text}`);
  }
}

export interface Saved {
  name: string;
  bytes: Buffer;
}

export class App {
  /** Set while something is meant to go wrong. */
  quiet = false;
  private constructor(
    readonly page: Page,
    private readonly context: BrowserContext,
    private readonly origin: string,
    readonly report: Report,
  ) {}

  static async open(browser: Browser, origin: string, report: Report, options: BrowserContextOptions, path = "/", expected: (request: Request) => boolean = () => false): Promise<App> {
    const context = await browser.newContext({ acceptDownloads: true, ...options });
    const page = await context.newPage();
    const app = new App(page, context, origin, report);
    page.on("pageerror", (err) => report.check("no uncaught error on the page", false, err.message));
    page.on("console", (m) => {
      // Gmail refusing the empty request that asks whether a stream gets through.
      const probe = m.text().includes("401") && m.location().url.startsWith("https://gmail.googleapis.com/");
      if (m.type() === "error" && !app.quiet && !probe) report.check("nothing complained in the console", false, `${m.text()} ${m.location().url}`);
    });
    // The promise this product makes, watched on every journey rather than in one test.
    context.on("request", (request) => {
      const url = new URL(request.url());
      if (expected(request)) return;
      const local = url.origin === origin || url.protocol === "blob:" || url.protocol === "data:";
      if (!local || request.method() !== "GET" || request.postDataBuffer()) {
        report.check("nothing is sent anywhere", false, `${request.method()} ${request.url()}`);
      }
    });
    await page.goto(origin + path);
    await page.waitForLoadState("networkidle");
    return app;
  }

  button(name: string | RegExp): Locator {
    return this.page.getByRole("button", { name }).filter({ visible: true }).first();
  }
  press(name: string | RegExp): Promise<void> {
    return this.button(name).click();
  }
  async sees(text: string | RegExp, timeout = 8_000): Promise<boolean> {
    return this.page.getByText(text).filter({ visible: true }).first().waitFor({ timeout }).then(
      () => true,
      () => false,
    );
  }
  text(): Promise<string> {
    return this.page.locator("main").innerText();
  }
  /** Long enough for anything moving to have stopped. */
  settle(): Promise<void> {
    return this.page.waitForTimeout(700);
  }

  async give(name: string | RegExp, paths: readonly string[]): Promise<void> {
    const [chooser] = await Promise.all([this.page.waitForEvent("filechooser"), this.press(name)]);
    await chooser.setFiles(chooser.isMultiple() ? [...paths] : paths.slice(0, 1));
  }
  /** From the first screen: choose files and arrive at the review. */
  async choose(...paths: string[]): Promise<void> {
    await this.give("Choose files", paths);
    await this.page.getByRole("list", { name: "Files" }).waitFor();
    await this.known(paths.length);
  }
  /** Wait until every file has been looked at. */
  async known(files: number): Promise<void> {
    await this.page.waitForFunction(
      (n) => {
        const rows = [...document.querySelectorAll('[aria-label="Files"] > li')];
        return rows.length >= n;
      },
      files,
    );
  }
  async tool(name: RegExp, ...paths: string[]): Promise<void> {
    await this.go("tools");
    await this.give(name, paths);
    await this.page.waitForFunction(() => location.hash.startsWith("#/tool/"));
  }
  async go(to: string): Promise<void> {
    await this.page.evaluate((hash) => void (location.hash = hash), to ? `#/${to}` : "");
    await this.settle();
  }

  async for(where: "a form" | "an email"): Promise<void> {
    await this.page.getByRole("tab", { name: `For ${where}` }).click();
  }
  async limit(size: number, unit: "KB" | "MB"): Promise<void> {
    await this.press(/Change the limit/);
    await this.page.getByLabel("Largest size").fill(String(size));
    await this.page.getByRole("radio", { name: unit, exact: true }).click();
    await this.press(/^Use (these rules|this limit)$/);
    await this.page.getByRole("dialog").waitFor({ state: "detached" });
  }
  /** Start, and wait for whichever ending comes. */
  async fit(timeout = 180_000): Promise<number> {
    const started = Date.now();
    await this.press(/^(Fit under|Make (it|both|all))/);
    await this.finished(timeout);
    return Date.now() - started;
  }
  async finished(timeout = 180_000): Promise<void> {
    await this.page.locator("[data-action-bar]").getByRole("button", { name: /^(Save|Try another limit|Change something)/ }).first().waitFor({ timeout });
    await this.settle();
  }

  async save(name: string | RegExp = /^Save$/): Promise<Saved> {
    const [download] = await Promise.all([this.page.waitForEvent("download", { timeout: 30_000 }), this.press(name)]);
    return saved(download);
  }
  async saveMany(name: string | RegExp, count: number, within?: Locator): Promise<Saved[]> {
    const downloads: Download[] = [];
    const listen = (download: Download): void => void downloads.push(download);
    this.page.on("download", listen);
    await (within ? within.getByRole("button", { name }) : this.button(name)).click();
    for (let waited = 0; downloads.length < count && waited < 90_000; waited += 100) await this.page.waitForTimeout(100);
    this.page.off("download", listen);
    return Promise.all(downloads.map(saved));
  }

  /* ------------------------------------------------ what is true of any screen */

  async sound(where: string): Promise<void> {
    await this.settle();
    const { check } = { check: this.report.check.bind(this.report) };
    const over = await this.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`${where}: nothing runs off the side`, over <= 0, `${over}px`);

    const found = (await this.page.evaluate(LOOK)) as { small: string[]; faint: string[]; nameless: string[]; clipped: string[]; looked: number };
    check(`${where}: every control is at least 44px tall`, found.small.length === 0, found.small.join(", "));
    check(`${where}: all ${found.looked} pieces of text clear WCAG AA`, found.looked > 0 && found.faint.length === 0, found.faint.join(", "));
    check(`${where}: every control has a name`, found.nameless.length === 0, found.nameless.join(", "));
    check(`${where}: no control is cut off`, found.clipped.length === 0, found.clipped.join(", "));
  }

  /** The end of every journey: what is left behind on the device. */
  async close(): Promise<void> {
    const left = (await this.page.evaluate(async () => {
      const databases = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name ?? "") : [];
      const cached: string[] = [];
      for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) cached.push(request.url);
      return { local: { ...localStorage }, session: Object.keys(sessionStorage), databases, cached, cookies: document.cookie };
    })) as { local: Record<string, string>; session: string[]; databases: string[]; cached: string[]; cookies: string };
    const keys = Object.keys(left.local).filter((key) => key !== "readypdf.limit" && key !== "readypdf.theme");
    // Whoever is signed in stays signed in, in a cookie that pages cannot read.
    const foreign = left.cached.filter((url) => new URL(url).origin !== this.origin || /blob:|\/shared\//.test(url));
    this.report.check(
      "nothing about the files is left in the browser",
      keys.length + left.session.length + left.databases.length + foreign.length + left.cookies.length === 0,
      JSON.stringify({ keys, ...left, local: undefined, cached: foreign }),
    );
    await this.context.close();
  }
}

async function saved(download: Download): Promise<Saved> {
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
}

/** Runs in the page. A string, because the bundler's helpers do not exist there. */
const LOOK = `(() => {
  const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (colour) => {
    paint.clearRect(0, 0, 1, 1); paint.fillStyle = "#000"; paint.fillStyle = colour; paint.fillRect(0, 0, 1, 1);
    const d = paint.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const light = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const ground = (el) => {
    for (let node = el; node; node = node.parentElement) {
      const c = rgba(getComputedStyle(node).backgroundColor);
      if (c[3] > 0.95) return c;
    }
    return rgba(getComputedStyle(document.body).backgroundColor);
  };
  const scope = document.querySelector("dialog[open]") || document.body;
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  };
  const name = (el) => (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 30);
  const out = { small: [], faint: [], nameless: [], clipped: [], looked: 0 };

  for (const el of scope.querySelectorAll("button, input, select, textarea, a[href]")) {
    if (!shown(el)) continue;
    const box = (el.closest("label") || el).getBoundingClientRect();
    // A link inside a sentence is as tall as the sentence.
    const inSentence = el.closest("p, li") && getComputedStyle(el).display === "inline";
    if (box.height < 44 && !inSentence && !(el.tagName === "BUTTON" && el.closest("p"))) out.small.push(name(el) + " " + Math.round(box.height) + "px");
    const labelled = el.getAttribute("aria-label") || el.textContent.trim() || (el.labels && el.labels.length) || el.getAttribute("aria-hidden");
    if (!labelled) out.nameless.push(el.outerHTML.slice(0, 80));
    const r = el.getBoundingClientRect();
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      const s = getComputedStyle(up);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      if (up.matches(".tape") || /auto|scroll/.test(s.overflowY)) break;
      const b = up.getBoundingClientRect();
      if (r.right > b.right + 1 || r.left < b.left - 1 || r.bottom > b.bottom + 1 || r.top < b.top - 1) { out.clipped.push(name(el)); break; }
    }
  }

  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent.trim();
    const el = walker.currentNode.parentElement;
    if (!text || !el || !shown(el) || el.closest(":disabled, script, style, noscript")) continue;
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize), bold = Number(style.fontWeight) >= 700;
    const least = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    const got = ratio(rgba(style.color), ground(el));
    out.looked += 1;
    if (got < least) out.faint.push('"' + text.slice(0, 24) + '" ' + got.toFixed(2));
  }
  return out;
})()`;
