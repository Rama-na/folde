/**
 * What people come here to do, done in a real browser and checked on the files they
 * would be left holding. Every number is taken from the saved bytes, not the screen.
 *
 * The same journeys run against the static export and the server build.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { unzipSync } from "fflate";
import type { Browser, BrowserContextOptions, Page } from "playwright-core";
import sharp from "sharp";
import { formatBytes } from "../lib/bytes";
import { profileById } from "../lib/presets";
import { App, DESKTOP, fixture, PHONE, PILE, Report, sizeOf, type Saved } from "./drive";
import { launchBrowser } from "./browser";
import { buildPile, pileExists } from "./make-pile";

type Journey = (browser: Browser, origin: string, t: Report) => Promise<void>;

const isPdf = (bytes: Buffer): boolean => bytes.subarray(0, 5).toString() === "%PDF-";
const pagesIn = async (bytes: Buffer, password?: string): Promise<number> =>
  (await PDFDocument.load(new Uint8Array(bytes), password === undefined ? {} : ({ password } as never))).getPageCount();

/** What a mail server weighs: base64 in 76-character lines, with each part's own headers. */
function asSent(files: readonly Saved[]): number {
  const boundary = "----=_Part_0123456789abcdef";
  const head = `From: someone@example.com\r\nTo: someone@example.com\r\nSubject: Documents\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n`;
  return files.reduce((n, { name, bytes }) => {
    const part =
      `--${boundary}\r\nContent-Type: application/octet-stream; name="${name}"\r\nContent-Transfer-Encoding: base64\r\n` +
      `Content-Disposition: attachment; filename="${name}"\r\n\r\n`;
    return n + part.length + (bytes.toString("base64").match(/.{1,76}/g) ?? []).join("\r\n").length + 2;
  }, head.length + boundary.length + 6);
}

/* ------------------------------------------------------------ under a limit */

const scanTo200 = (options: BrowserContextOptions): Journey => async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, options);
  await app.sound("the first screen");
  await app.choose(fixture("scan-300dpi.pdf"));
  await app.sound("the review");
  const took = await app.fit();
  t.check("it says that it fits", await app.sees(/^Fits$/));
  await app.sound("the result");
  const file = await app.save();
  t.say(`5.3 MB became ${file.bytes.length} bytes in ${(took / 1000).toFixed(1)}s`);
  t.check("the saved file is under 200 KB", file.bytes.length <= 200_000, `${file.bytes.length} bytes`);
  t.check("and is a PDF that opens with all its pages", isPdf(file.bytes) && (await pagesIn(file.bytes)) === 3);
  t.check("the size on screen is the size of the file", (await app.text()).replace(/\s+/g, "").includes(formatBytes(file.bytes.length).replace(" ", "")));
  t.check("its name tells it from the one that was refused", file.name === "scan-300dpi-under-200KB.pdf", file.name);
  t.check("in well under a minute", took < 60_000, `${took}ms`);
  await app.close();
};

const rasterize: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.choose(fixture("inverted-image.pdf"));
  await app.fit();
  t.check("the last resort ran and reached the limit", await app.sees(/pages were turned into pictures/), (await app.text()).slice(0, 200));
  t.check("and the person is told the text cannot be selected", await app.sees(/can no longer be selected or searched/));
  const { bytes } = await app.save();
  t.check("the saved file is under 200 KB", bytes.length <= 200_000, `${bytes.length} bytes`);
  t.check("and is a PDF", isPdf(bytes) && (await pagesIn(bytes)) > 0);
  await app.close();
};

const untouched: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.choose(fixture("tiny.pdf"));
  t.check("it says it will leave it alone", await app.sees(/already small enough, so it will be left as it is/));
  await app.fit();
  const file = await app.save();
  t.check("the original bytes come back unchanged", Buffer.compare(readFileSync(fixture("tiny.pdf")), file.bytes) === 0);
  t.check("under the original name", file.name === "tiny.pdf", file.name);
  await app.close();
};

const refused: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.choose(fixture("text.pdf"), fixture("photo-small.jpg"), fixture("corrupt.pdf"));
  await app.limit(6, "KB");
  await app.fit();
  t.check("what does not fit is named first", await app.sees("1 file does not fit") && /1 file does not fit\s+text\.pdf/.test(await app.text()), (await app.text()).slice(0, 300));
  t.check("and what could not be opened is not called too big", /1 file could not be opened\s+corrupt\.pdf/.test(await app.text()), (await app.text()).slice(0, 500));
  t.check("with the smallest size it does reach", /text\.pdf[\s\S]*smallest this file goes is [\d.]+ KB/.test(await app.text()), (await app.text()).slice(0, 400));
  t.check("a damaged file is called damaged", await app.sees(/may be damaged/));
  t.check("a form is never handed pieces of a document", !(await app.sees(/divided/, 300)));
  await app.sound("a partly refused job");
  const file = await app.save();
  t.check("and the one that fits really does", file.bytes.length <= 6_000, `${file.bytes.length}`);
  await app.close();
};

const exactRules: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.press("type your form's rules");
  await app.sound("the rules sheet");
  await app.page.getByLabel("Largest size").fill("50");
  await app.page.getByLabel(/^Smallest size/).fill("60");
  t.check("rules that cannot be met are caught as they are typed", await app.sees(/has to be below the largest/));
  await app.page.getByLabel(/^Smallest size/).fill("20");
  await app.page.getByLabel("Width in pixels").fill("200");
  await app.page.getByLabel("Height in pixels").fill("230");
  await app.page.getByRole("radio", { name: "JPG" }).click();
  await app.press("Use these rules");
  t.check("the rules are written out", await app.sees(/JPG, 20 to 50 KB, 200/));
  await app.choose(fixture("photo.jpg"));
  await app.fit();
  t.check("every rule has a line on the receipt", (await app.page.getByRole("row").count()) >= 5, `${await app.page.getByRole("row").count()}`);
  const { bytes } = await app.save();
  const { width, height, format } = await sharp(bytes).metadata();
  t.check("the file is inside the window", bytes.length >= 20 * 1024 && bytes.length <= 50_000, `${bytes.length}`);
  t.check("at the exact pixels, as a JPG", width === 200 && height === 230 && format === "jpeg", `${width}x${height} ${format}`);
  await app.close();
};

/* ------------------------------------------------------------- one application */

const application = (options: BrowserContextOptions): Journey => async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, options);
  await app.press("IBPS");
  await app.sound("the application");
  await app.give("Choose Photo", [fixture("photo.jpg")]);
  await app.button("Use this").waitFor();
  await app.settle();
  await app.sound("lining up the photo");
  // Keyboard, slider and turn all have to do something.
  const stage = app.page.getByRole("application");
  await stage.focus();
  await app.page.keyboard.press("+");
  await app.page.keyboard.press("+");
  t.check("the keyboard zooms", Number(await app.page.getByRole("slider", { name: "Zoom" }).inputValue()) > 0);
  await app.press("Use this");
  await app.give("Choose Signature", [fixture("signature.png")]);
  await app.page.getByRole("checkbox").check();
  await app.press("Use this");
  await app.give("Choose Document", [fixture("scan-300dpi.pdf")]);
  await app.fit();
  t.check("all three fit", /3\s*files fit/.test(await app.text()), (await app.text()).slice(0, 120));
  await app.sound("the finished application");
  const files = await app.saveMany(/^Save all 3$/, 3);
  t.check("three files are saved", files.length === 3, files.map((f) => f.name).join(", "));
  for (const [id, find] of [
    ["ibps-photo", /photo/],
    ["ibps-signature", /signature/],
    ["ibps-document", /scan/],
  ] as const) {
    const rule = profileById(id)?.requirement;
    const file = files.find(({ name }) => find.test(name));
    if (!rule || !file) {
      t.check(`${id} came out`, false);
      continue;
    }
    t.check(`${id} is inside its size window`, file.bytes.length <= rule.maxBytes && file.bytes.length >= (rule.minBytes ?? 0), `${file.bytes.length}`);
    if (rule.format === "pdf") {
      t.check(`${id} opens as a PDF`, isPdf(file.bytes) && (await pagesIn(file.bytes)) === 3);
      continue;
    }
    const { width, height, format } = await sharp(file.bytes).metadata();
    const pixels = rule.pixels?.kind === "exact" ? rule.pixels : null;
    t.check(`${id} is a JPG of exactly ${pixels?.width} x ${pixels?.height}`, format === "jpeg" && width === pixels?.width && height === pixels?.height, `${format} ${width}x${height}`);
    if (id === "ibps-signature") {
      const { data, info } = await sharp(file.bytes).greyscale().raw().toBuffer({ resolveWithObject: true });
      const inked = (from: number, to: number): boolean => data.some((v, i) => v < 110 && i % info.width >= from && i % info.width < to);
      t.check("the whole signature is in it, with paper at both ends", !inked(0, 3) && !inked(info.width - 3, info.width) && inked(0, info.width * 0.15) && inked(info.width * 0.85, info.width));
    }
    t.check(`${id} is called a JPG`, /\.jpe?g$/.test(file.name), file.name);
  }
  await app.close();
};

/* --------------------------------------------------------------------- email */

const smallPile: Journey = async (browser, origin, t) => {
  const names = ["scan-300dpi.pdf", "scan-heavy.pdf", "text.pdf", "many-pages.pdf"];
  const app = await App.open(browser, origin, t, DESKTOP);
  await app.for("an email");
  await app.choose(...names.map(fixture));
  const total = formatBytes(names.reduce((n, name) => n + sizeOf(fixture(name)), 0));
  const bar = await app.page.locator("header").innerText();
  t.check("all four are there, and the total matches the disk", /4 files/.test(bar) && bar.includes(total), `${total} in "${bar}"`);
  const plan = await app.page.locator("[data-action-bar]").innerText();
  t.check("a pile far over the cap is not said to fit", !/already fits/i.test(plan), plan);
  await app.fit();
  t.check("nothing is reported as failing", !(await app.sees(/do(es)? not fit/, 300)));
  await emails(app, t, names.length);
  await app.close();
};

async function emails(app: App, t: Report, count: number): Promise<void> {
  const list = app.page.getByRole("region", { name: "Emails" }).locator("ol > li");
  const parts = await list.count();
  let files = 0;
  const weights: string[] = [];
  for (let i = 0; i < parts; i++) {
    const part = list.nth(i);
    const holds = await part.locator("ul > li").count();
    const got = await app.saveMany(/^Save (this file|these \d+)$/, holds, part);
    const sent = asSent(got);
    files += got.length;
    weights.push(formatBytes(sent));
    if (sent > 5_000_000 || got.length !== holds) t.check(`email ${i + 1} is under 5 MB once encoded`, false, `${sent} bytes, ${got.length} of ${holds} files`);
    const shown = Number(/([\d.]+) MB as sent/.exec(await part.innerText())?.[1] ?? "0");
    if (shown && Math.abs(shown - sent / 1e6) > 0.2) t.check(`email ${i + 1} weighs what the page says`, false, `${shown} against ${sent}`);
  }
  t.say(`${parts} emails: ${weights.join(", ")} once encoded`);
  t.check("every email is under 5 MB after encoding, measured from the saved files", parts > 0 && weights.length === parts);
  t.check(`all ${count} files are in one of them`, files === count, `${files}`);
}

const pile = (options: BrowserContextOptions): Journey => async (browser, origin, t) => {
  if (!pileExists()) await buildPile();
  const paths = readdirSync(PILE).sort().map((name) => join(PILE, name));
  const total = paths.reduce((n, path) => n + sizeOf(path), 0);
  const app = await App.open(browser, origin, t, options);
  await app.for("an email");
  await app.choose(...paths);
  t.check(`all ${paths.length} files are there`, (await app.page.locator("header").innerText()).includes(`${paths.length} files`));
  await app.sound("a pile, waiting");
  const took = await app.fit(600_000);
  t.say(`${formatBytes(total)} in ${(took / 1000).toFixed(1)}s`);
  const became = /([\d.]+ [KM]B) became ([\d.]+ [KM]B)/.exec(await app.text());
  t.check("the starting total is the real one", became?.[1] === formatBytes(total), became?.[0] ?? "none");
  t.check("nothing is reported as failing", !(await app.sees(/do(es)? not fit/, 300)));
  await app.sound("a pile, packed");
  await emails(app, t, paths.length);
  await app.close();
};

const zip: Journey = async (browser, origin, t) => {
  const names = ["photo-small.jpg", "text.pdf", "signature.png", "tiny.pdf"];
  const app = await App.open(browser, origin, t, PHONE);
  await app.for("an email");
  await app.choose(...names.map(fixture));
  await app.fit();
  t.check("nothing needed shrinking, and it says so", await app.sees(/small enough already/));
  t.check("separate files unless asked otherwise", (await app.page.getByRole("radio", { name: "Separate files" }).getAttribute("aria-checked")) === "true" && (await app.button("Save these 4").isVisible()));
  await app.page.getByRole("radio", { name: "One ZIP each" }).click();
  const file = await app.save(/^Save 01 of 01\.zip$/);
  t.check("one ZIP, named as a part", file.name === "01 of 01.zip" && file.bytes.subarray(0, 2).toString() === "PK", file.name);
  const inside = unzipSync(new Uint8Array(file.bytes));
  t.check("with every file inside, unchanged and under its own name", names.every((name) => inside[name] && Buffer.compare(Buffer.from(inside[name]), readFileSync(fixture(name))) === 0), Object.keys(inside).join(", "));
  await app.close();
};

const divided: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, DESKTOP);
  await app.for("an email");
  await app.limit(10, "KB");
  await app.choose(fixture("text.pdf"));
  await app.fit();
  t.check("it says the document was divided", await app.sees(/One document was divided/), (await app.text()).slice(0, 300));
  t.check("and that nobody has to join it up again", await app.sees(/Each one opens by itself/));
  const pieces = await app.page.getByRole("region", { name: "Emails" }).locator("ol > li ul > li").allInnerTexts();
  t.check("the pieces are named by page", pieces.length >= 2 && pieces.every((text) => /\(pages? \d/.test(text)), pieces.join(" | "));
  const before = /([\d.]+ KB) became/.exec(await app.text())?.[1];
  t.check("the document is counted once, not once a piece", before === undefined || before === formatBytes(sizeOf(fixture("text.pdf"))), before);
  const all = await app.saveMany(/^Save (all|both)/, pieces.length);
  let pages = 0;
  for (const { bytes } of all) pages += await pagesIn(bytes);
  t.check("every page is in exactly one piece, and each opens alone", pages === 6, `${pages} pages`);
  await app.close();
};

/* --------------------------------------------------------------------- tools */

const chain = (options: BrowserContextOptions): Journey => async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, options);
  await app.tool(/^Join files/, fixture("text.pdf"), fixture("photo.jpg"), fixture("tiny.pdf"));
  await app.button("Move photo.jpg up").click();
  await app.settle();
  const order = await app.page.getByRole("list", { name: "Files in order" }).locator("li").allInnerTexts();
  t.check("they can be put in order", /photo/.test(order[0]) && /text/.test(order[1]), order.join(" | "));
  await app.sound("joining");
  await app.press("Join them");
  await app.finished();
  const joined = await app.save();
  const doc = await PDFDocument.load(new Uint8Array(joined.bytes));
  const tiny = await pagesIn(readFileSync(fixture("tiny.pdf")));
  t.check("PDFs and a photo are all in it", doc.getPageCount() === 6 + 1 + tiny, `${doc.getPageCount()} pages`);
  const pictures = doc.getPages().map((page) => (page.node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict)?.keys().length ?? 0) > 0);
  t.check("in the order that was chosen", pictures[0] && !pictures[1], pictures.join(","));
  // Straight on to the limit, without choosing anything again.
  await app.press(/^Fit it under a limit$/);
  await app.known(1);
  await app.limit(300, "KB");
  await app.fit();
  const fitted = await app.save();
  t.check("the joined file is fitted without being chosen again", fitted.bytes.length <= 300_000 && (await pagesIn(fitted.bytes)) === 7 + tiny, `${fitted.bytes.length}`);
  // And a different limit from the same place.
  await app.press("Try another limit");
  await app.limit(150, "KB");
  await app.fit();
  const smaller = await app.save();
  t.check("another limit can be tried from there", smaller.bytes.length <= 150_000, `${smaller.bytes.length}`);
  await app.press("Compare with the original");
  await app.page.getByRole("radio", { name: "Original" }).click();
  t.check("both versions can be looked at", await app.page.getByRole("img", { name: "Page 1", exact: true }).waitFor({ timeout: 20_000 }).then(() => true, () => false));
  await app.sound("comparing");
  await app.close();
};

const arrange: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.tool(/^Arrange pages/, fixture("text.pdf"));
  const pages = app.page.getByRole("list", { name: "Pages in order" }).locator("> li");
  await app.page.waitForFunction(() => document.querySelectorAll('[aria-label="Pages in order"] img').length === 6, null, { timeout: 60_000 });
  t.check("the pages are drawn, with real pixels", await app.page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('[aria-label="Pages in order"] img')].every((img) => img.naturalWidth > 50)));
  await app.page.getByRole("button", { name: "Page 2, in place 2" }).click();
  await app.sound("a chosen page");
  await app.press("Remove");
  t.check("a page is removed", (await pages.count()) === 5);
  await app.press("Undo");
  t.check("and can be brought back", (await pages.count()) === 6);
  await app.page.getByRole("button", { name: "Page 2, in place 2" }).click();
  await app.press("Remove");
  await app.page.getByRole("button", { name: "Page 6, in place 5" }).click();
  await app.press("Turn");
  await app.press("Earlier");
  t.check("a page moves", await app.page.getByRole("button", { name: "Page 6, in place 4" }).isVisible());
  await app.press("Done");
  // The same with a finger: hold, then slide.
  await hold(app.page, 'button[aria-label="Page 1, in place 1"]', 'button[aria-label="Page 3, in place 2"]');
  t.check("holding and sliding moves a page too", await app.page.getByRole("button", { name: "Page 1, in place 2" }).isVisible());
  await app.press("Make the new PDF");
  await app.finished();
  const { bytes } = await app.save();
  const doc = await PDFDocument.load(new Uint8Array(bytes));
  t.check("the file has the five pages that were kept", doc.getPageCount() === 5, `${doc.getPageCount()}`);
  t.check("with the turned one turned, in its new place", doc.getPage(3).getRotation().angle === 90, doc.getPages().map((p) => p.getRotation().angle).join(","));
  await app.close();
};

/** Press, wait, slide, let go, through the browser's own touch input. */
async function hold(page: Page, from: string, to: string): Promise<void> {
  const centre = async (selector: string) => {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} is not on the screen`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const [a, b] = [await centre(from), await centre(to)];
  const touch = await page.context().newCDPSession(page);
  const send = (type: string, points: { x: number; y: number }[]) => touch.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
  await send("touchStart", [a]);
  await page.waitForTimeout(450);
  for (let i = 1; i <= 6; i++) {
    await send("touchMove", [{ x: a.x + ((b.x - a.x) * i) / 6, y: a.y + ((b.y - a.y) * i) / 6 }]);
    await page.waitForTimeout(40);
  }
  await send("touchEnd", []);
  await page.waitForTimeout(400);
}

const takeOut: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.tool(/^Keep some pages/, fixture("text.pdf"));
  await app.page.getByLabel("Which pages").fill("2-4");
  t.check("the range is read back before anything is done", await app.sees("3 pages: 2, 3, 4"));
  await app.page.getByRole("button", { name: "Page 6", exact: true }).click();
  t.check("pressing a page adds it to the range", (await app.page.getByLabel("Which pages").inputValue()) === "2-4, 6");
  await app.sound("choosing pages");
  await app.press("Keep 4 pages");
  await app.finished();
  t.check("exactly those pages come out", (await pagesIn((await app.save()).bytes)) === 4);

  await app.tool(/^PDF to photos/, fixture("text.pdf"));
  await app.press("Make the photos");
  await app.finished();
  const photos = await app.saveMany(/^Save all 6$/, 6);
  const kinds = await Promise.all(photos.map(async ({ bytes }) => (await sharp(bytes).metadata()).format));
  t.check("every page becomes a JPG of its own", photos.length === 6 && kinds.every((kind) => kind === "jpeg") && new Set(photos.map((p) => p.name)).size === 6, photos.map((p) => p.name).join(", "));
  await app.close();
};

const word: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.tool(/^PDF to Word/, fixture("text.pdf"));
  t.check("it is called a draft before the button is pressed", await app.sees(/treat it as a draft/));
  await app.press("Make the Word file");
  await app.finished();
  const file = await app.save();
  const inside = unzipSync(new Uint8Array(file.bytes));
  const words = new TextDecoder().decode(inside["word/document.xml"] ?? new Uint8Array()).replace(/<[^>]+>/g, " ");
  t.check("a Word file with the words in it", file.name === "text.docx" && words.replace(/\s+/g, " ").length > 500, `${file.name}, ${words.length}`);
  await app.tool(/^PDF to Word/, fixture("scan-300dpi.pdf"));
  await app.press("Make the Word file");
  t.check("a scan is called a scan, not turned into an empty file", await app.sees(/is a scan/, 30_000));
  await app.close();
};

const locks: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.tool(/^Add a password/, fixture("text.pdf"));
  t.check("the warning is there before the button is pressed", await app.sees(/If it is lost, nobody can open the file again/));
  await app.page.getByLabel("New password").fill("hunter2");
  await app.press("Lock it");
  await app.finished();
  const locked = await app.save();
  t.check("the locked file will not open without it", await pagesIn(locked.bytes).then(() => false, () => true));
  t.check("and opens with it", (await pagesIn(locked.bytes, "hunter2")) === 6);

  const [chooser] = await Promise.all([app.page.waitForEvent("filechooser"), app.go("").then(() => app.press("Choose files"))]);
  await chooser.setFiles({ name: "locked.pdf", mimeType: "application/pdf", buffer: locked.bytes });
  t.check("a locked file is pointed out first", await app.sees(/needs a password before anything can be done/));
  t.check("and cannot be started on", await app.button(/^Fit under/).isDisabled());
  await app.press("Unlock");
  await app.page.getByLabel("Password", { exact: true }).fill("wrong-one");
  await app.press("Unlock it");
  t.check("a wrong password is said to be wrong", await app.sees(/password did not open/, 30_000));
  await app.page.getByLabel("Password", { exact: true }).fill("hunter2");
  await app.press("Unlock it");
  await app.finished();
  t.check("the right one gives back a file that opens freely", (await pagesIn((await app.save()).bytes)) === 6);
  await app.press("Fit it under a limit");
  t.check("and the job it was wanted for can go on", await app.button(/^Fit under/).isEnabled());
  await app.close();
};

const offers: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.choose(fixture("photo-small.jpg"));
  const list = app.page.getByRole("region", { name: /do something else/ });
  await list.waitFor({ timeout: 20_000 });
  const one = await list.innerText();
  t.check("a lone photo is offered a PDF and nothing that does not apply", /Photos to PDF/.test(one) && !/Join|Arrange|password|Word/.test(one), one);
  await app.give("Add more", [fixture("text.pdf"), fixture("many-pages.pdf")]);
  await app.page.getByRole("button", { name: /Join into one PDF/ }).waitFor({ timeout: 20_000 });
  const y = async (what: RegExp) => (await app.button(what).boundingBox())?.y ?? 0;
  t.check("the limit is still above the tools", (await y(/Change the limit/)) < (await y(/Join into one PDF/)));
  t.check("a pile cannot have its pages arranged", !(await list.innerText()).includes("Arrange"));
  await app.close();
};

/* -------------------------------------------------------- changing one's mind */

const mind: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.choose(fixture("photo.jpg"), fixture("text.pdf"));
  await app.press("Leave out photo.jpg");
  t.check("a file can be left out", (await app.page.locator("header").innerText()).includes("1 file"));
  await app.press("Undo");
  t.check("and put back", (await app.page.locator("header").innerText()).includes("2 files"));
  // Two different files with one name.
  const [chooser] = await Promise.all([app.page.waitForEvent("filechooser"), app.press("Add more")]);
  await chooser.setFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: readFileSync(fixture("photo-small.jpg")) });
  await app.known(3);
  await app.fit();
  const files = await app.saveMany(/^Save all 3$/, 3);
  t.check("two files with one name are saved as two files", new Set(files.map((f) => f.name.toLowerCase())).size === 3, files.map((f) => f.name).join(", "));
  await app.press("Start over");
  t.check("starting over goes back to the limit", await app.sees("Make my files fit under"));

  await app.go("files");
  t.check("everything from this visit is in Files", (await app.page.getByRole("button", { name: /^Look at/ }).count()) >= 4);
  await app.sound("files");
  await app.press("More for text.pdf");
  await app.press("Rename");
  await app.page.getByLabel("File name").fill("Mark sheet");
  await app.press("Save the name");
  t.check("a file can be renamed and keeps its type", await app.sees("Mark sheet.pdf"));
  await app.press("Choose Mark sheet.pdf");
  await app.press("Use this file");
  await app.press("Remove");
  t.check("and removed", !(await app.button("Choose Mark sheet.pdf").isVisible()));
  await app.press("Undo");
  t.check("and brought back", await app.button("Choose Mark sheet.pdf").isVisible());

  await app.go("");
  await app.page.goBack();
  await app.settle();
  t.check("the phone's back button goes to the last screen", await app.page.getByRole("heading", { name: "Files" }).isVisible());
  await app.close();
};

const otherWaysIn: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, DESKTOP);
  const photo = [...readFileSync(fixture("photo-small.jpg"))];
  const arrive = (how: "drop" | "paste") =>
    app.page.evaluate(
      ([kind, bytes]) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(bytes as number[])], `${kind as string}.jpg`, { type: "image/jpeg" }));
        const event = kind === "drop" ? new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }) : new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
        document.body.dispatchEvent(event);
      },
      [how, photo] as const,
    );
  await arrive("drop");
  t.check("a dropped file is picked up", await app.sees("drop.jpg"));
  await arrive("paste");
  t.check("a pasted one joins it", (await app.sees("paste.jpg")) && (await app.page.locator("header").innerText()).includes("2 files"));
  await app.close();
};

/* ------------------------------------------------------------- the app itself */

const shell: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  for (const [name, where] of [["Tools", "tools"], ["Files", "files"], ["Fit", "home"]] as const) {
    await app.page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: new RegExp(`^${name}`) }).filter({ visible: true }).click();
    await app.sound(where);
  }
  const reach = async (name: RegExp, where: string): Promise<void> => {
    const box = await app.button(name).boundingBox();
    t.check(`${where}: the main button is under a thumb`, box !== null && box.y > 844 * 0.6 && box.y + box.height <= 844, JSON.stringify(box));
  };
  await reach(/^Choose files/, "home");
  await app.choose(fixture("scan-300dpi.pdf"), fixture("text.pdf"));
  await app.settle();
  await reach(/^Fit under/, "review");
  await app.page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await app.settle();
  const bar = await app.page.evaluate(() => {
    const el = document.querySelector("[data-action-bar]");
    if (!el) return null;
    const cover = el.getBoundingClientRect();
    const under = [...document.querySelectorAll("main button, main a")].filter((b) => {
      const r = b.getBoundingClientRect();
      return !el.contains(b) && r.height > 0 && r.top < cover.bottom && r.bottom > cover.top;
    });
    return { gap: innerHeight - cover.bottom, under: under.map((b) => b.textContent) };
  });
  t.check("the bar sits on the bottom edge", bar !== null && Math.abs(bar.gap) < 1, JSON.stringify(bar));
  t.check("and nothing is stuck beneath it", bar !== null && bar.under.length === 0, JSON.stringify(bar));
  await app.press(/^Fit under/);
  t.check("while it works, nothing says it is done", !(await app.sees(/^Fits$|files fit/, 400)));
  // Looking elsewhere must not stop it.
  await app.press("Back");
  t.check("the first screen says what is going on", await app.sees(/Working on 2 files|2 files are here/));
  await app.press(/Working on 2 files|2 files are here/);
  await app.finished();
  t.check("and it finished while they were away", /2\s*files fit/.test(await app.text()), (await app.text()).slice(0, 100));
  await app.close();
};

const themes: Journey = async (browser, origin, t) => {
  const ground = (app: App) => app.page.evaluate(() => Number(/\d+/.exec(getComputedStyle(document.body).backgroundColor)?.[0]));
  for (const options of [PHONE, DESKTOP]) {
    const dark = await App.open(browser, origin, t, { ...options, colorScheme: "dark" });
    t.check("a dark device gets a dark page", (await ground(dark)) < 60);
    await dark.sound("dark, first screen");
    await dark.choose(fixture("photo.jpg"), fixture("corrupt.pdf"));
    await dark.fit();
    await dark.sound("dark, results");
    await dark.close();
  }
  const app = await App.open(browser, origin, t, { ...PHONE, colorScheme: "light" });
  t.check("a light one gets a light page", (await ground(app)) > 200);
  await app.press("Menu");
  await app.sound("the menu");
  await app.page.getByRole("radio", { name: "Dark" }).click();
  await app.page.reload();
  t.check("a chosen theme is remembered", (await ground(app)) < 60);
  await app.close();
};

const still: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, { ...PHONE, reducedMotion: "reduce" });
  await app.choose(fixture("scan-300dpi.pdf"));
  await app.fit();
  const moving = await app.page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
  t.check("nothing is left moving", moving === 0, `${moving}`);
  t.check("and the file is still under the limit", (await app.save()).bytes.length <= 200_000);
  await app.close();
};

const words: Journey = async (browser, origin, t) => {
  const app = await App.open(browser, origin, t, PHONE);
  await app.press("Menu");
  await app.page.getByRole("dialog", { name: "Menu" }).waitFor();
  for (const label of ["Privacy", "Terms"]) t.check(`${label} can be reached from the menu`, await app.page.getByRole("link", { name: label }).isVisible());
  for (const [path, heading] of [["/legal/privacy/", "Privacy"], ["/legal/terms/", "Terms of use"], ["/legal/refunds/", "Refunds and cancelling"]] as const) {
    await app.page.goto(origin + path);
    t.check(`${path} opens`, await app.page.getByRole("heading", { name: heading, level: 1 }).isVisible());
    if (path === "/legal/terms/") t.check("the terms lead to refunds", await app.page.getByRole("link", { name: "Refunds" }).first().isVisible());
    await app.sound(path);
  }
  await app.close();
};

export const JOURNEYS: Record<string, Journey> = {
  "42 files for an email, on a phone": pile(PHONE),
  "42 files for an email, on a desktop": pile(DESKTOP),
  "a scan under 200 KB, on a phone": scanTo200(PHONE),
  "a scan under 200 KB, on a desktop": scanTo200(DESKTOP),
  "a photo, a signature and a scan for one form, on a phone": application(PHONE),
  "a photo, a signature and a scan for one form, on a desktop": application(DESKTOP),
  "join, then fit, then fit again, on a phone": chain(PHONE),
  "join, then fit, then fit again, on a desktop": chain(DESKTOP),
  "pages turned into pictures as the last resort": rasterize,
  "a file that already fits": untouched,
  "files that cannot fit": refused,
  "rules typed in by hand": exactRules,
  "four files for an email": smallPile,
  "one ZIP instead of loose files": zip,
  "a document too big for any email": divided,
  "arranging pages": arrange,
  "taking pages out, and pages as photos": takeOut,
  "PDF to Word": word,
  "locking and unlocking": locks,
  "what is offered for which files": offers,
  "changing one's mind": mind,
  "dropping and pasting": otherWaysIn,
  "the phone screen": shell,
  "light and dark": themes,
  "without motion": still,
  "the pages of words": words,
};

/** Three at a time. `only` is part of a name. Returns how many checks failed. */
export async function runJourneys(origin: string, only = ""): Promise<number> {
  const waiting = Object.entries(JOURNEYS).filter(([name]) => name.toLowerCase().includes(only.toLowerCase()));
  if (!pileExists()) await buildPile();
  let failures = 0;
  const lane = async (): Promise<void> => {
    const browser = await launchBrowser();
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [name, journey] = next;
      const report = new Report(name);
      const started = Date.now();
      try {
        await journey(browser, origin, report);
      } catch (err) {
        report.check("it ran to the end", false, err instanceof Error ? err.message.replace(/\s+/g, " ") : String(err));
        for (const context of browser.contexts()) await context.close();
      }
      console.log(`\n${name} [${((Date.now() - started) / 1000).toFixed(0)}s]\n${report.lines.join("\n")}`);
      failures += report.failures;
    }
    await browser.close();
  };
  await Promise.all([lane(), lane(), lane()]);
  return failures;
}
