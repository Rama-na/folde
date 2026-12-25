/**
 * Every defect listed in docs/BRIEF.md that can be shown without a browser.
 *
 * Each of these failed against the code as it stood at 75d29ff. The ones that need
 * a browser (cancelling, a dead worker, the script budget) are in test-recovery.ts
 * and test-static.ts.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFString,
} from "@cantoo/pdf-lib";
import sharp from "sharp";
import { shrinkFile } from "../modules/shrink";
import { nodeCodec } from "../modules/shrink/codec-node";
import { splitToFit } from "../modules/split";
import { extractPages } from "../modules/tools/pages";
import { imagesToPdf } from "../modules/tools/images";
import { mergePdfs } from "../modules/tools/merge";
import { rebuildPdf } from "../modules/tools/pages";
import { check, finish, section } from "./check";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures", name)));
const has = (bytes: Uint8Array, text: string) => Buffer.from(bytes).includes(text, 0, "latin1");

/** Width by height, left half red, right half blue, tagged with an EXIF orientation. */
async function taggedPhoto(width: number, height: number, orientation: number): Promise<Uint8Array> {
  const half = await sharp({
    create: { width: Math.floor(width / 2), height, channels: 3, background: "#0000ff" },
  }).png().toBuffer();
  const out = await sharp({ create: { width, height, channels: 3, background: "#ff0000" } })
    .composite([{ input: half, left: Math.ceil(width / 2), top: 0 }])
    .withExif({ IFD0: { Make: "SecretPhoneMaker" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "12/1 58/1 0/1" } })
    .withMetadata({ orientation })
    .jpeg({ quality: 90 })
    .toBuffer();
  return new Uint8Array(out);
}

async function formPdf(prefix: string, pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const form = doc.getForm();
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([400, 400]);
    page.drawText(`${prefix} page ${i + 1}`, { x: 40, y: 340 });
    const field = form.createTextField(`field${i + 1}`);
    field.setText(`${prefix}-value-${i + 1}`);
    field.addToPage(page, { x: 40, y: 200, width: 200, height: 30 });
  }
  // A link from the first page to the last, which is how a deleted page used to be
  // carried along inside a file it was no longer supposed to be in.
  const [first, last] = [doc.getPage(0), doc.getPage(pages - 1)];
  first.node.addAnnot(doc.context.register(doc.context.obj({
    Type: "Annot", Subtype: "Link", Rect: [10, 10, 60, 30], Dest: [last.ref, "Fit"],
  })));
  // One bookmark per page, the way Word and LibreOffice write them.
  const { context } = doc;
  const outlines = context.obj({ Type: "Outlines", Count: pages });
  const outlinesRef = context.register(outlines);
  const refs = doc.getPages().map(() => context.nextRef());
  doc.getPages().forEach((page, i) => {
    const item = context.obj({
      Title: PDFString.of(`${prefix} bookmark ${i + 1}`),
      Parent: outlinesRef,
      Dest: [page.ref, "Fit"],
    });
    if (i > 0) item.set(PDFName.of("Prev"), refs[i - 1]);
    if (i < refs.length - 1) item.set(PDFName.of("Next"), refs[i + 1]);
    context.assign(refs[i], item);
  });
  outlines.set(PDFName.of("First"), refs[0]);
  outlines.set(PDFName.of("Last"), refs[refs.length - 1]);
  doc.catalog.set(PDFName.of("Outlines"), outlinesRef);
  return doc.save();
}

function fieldValues(doc: PDFDocument): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of doc.getForm().getFields()) {
    out[f.getName()] = "getText" in f ? ((f as { getText(): string | undefined }).getText() ?? "") : "";
  }
  return out;
}

/** Bookmark titles in order, and whether each lands on a page that is really there. */
function bookmarks(doc: PDFDocument): { title: string; page: number }[] {
  const root = doc.catalog.lookupMaybe(PDFName.of("Outlines"), PDFDict);
  const out: { title: string; page: number }[] = [];
  const walk = (dict?: PDFDict): void => {
    let item = dict?.lookupMaybe(PDFName.of("First"), PDFDict);
    while (item) {
      const title = item.lookup(PDFName.of("Title")) as PDFString;
      const dest = item.lookupMaybe(PDFName.of("Dest"), PDFArray);
      const target = dest?.get(0);
      out.push({
        title: title.decodeText(),
        page: doc.getPages().findIndex((p) => p.ref === target) + 1,
      });
      walk(item);
      item = item.lookupMaybe(PDFName.of("Next"), PDFDict);
    }
  };
  walk(root);
  return out;
}

const must = (r: { ok: boolean; bytes?: Uint8Array; reason?: string }): Uint8Array => {
  if (!r.ok || !r.bytes) throw new Error(r.reason ?? "refused");
  return r.bytes;
};

async function sideways(): Promise<void> {
  section("3. photographs keep the way up they were taken");
  const photo = await taggedPhoto(800, 400, 6);
  const doc = await PDFDocument.load(must(await imagesToPdf([{ name: "a.jpg", bytes: photo }], "image")));
  const { width, height } = doc.getPage(0).getSize();
  check("an 800x400 photo tagged orientation 6 becomes a 400x800 page", width === 400 && height === 800, `${width}x${height}`);
  const probe = await nodeCodec.probeSize(photo, "image/jpeg");
  check("the codec reports the size a person sees", probe.width === 400 && probe.height === 800, `${probe.width}x${probe.height}`);
}

async function forms(): Promise<void> {
  section("4. form fields and bookmarks survive having pages moved");
  const source = await formPdf("one");

  const reordered = await PDFDocument.load(must(await rebuildPdf(source, [{ from: 2 }, { from: 1 }])));
  const values = fieldValues(reordered);
  check("reordering keeps both fields and what was typed in them",
    values.field1 === "one-value-1" && values.field2 === "one-value-2", JSON.stringify(values));
  check("and both bookmarks, pointing at where the pages went",
    JSON.stringify(bookmarks(reordered)) ===
      JSON.stringify([{ title: "one bookmark 1", page: 2 }, { title: "one bookmark 2", page: 1 }]),
    JSON.stringify(bookmarks(reordered)));

  const merged = await PDFDocument.load(
    must(await mergePdfs([{ name: "one.pdf", bytes: source }, { name: "two.pdf", bytes: await formPdf("two") }])),
  );
  const all = Object.values(fieldValues(merged)).sort();
  check("merging two forms keeps all four, each with its own answer",
    JSON.stringify(all) === JSON.stringify(["one-value-1", "one-value-2", "two-value-1", "two-value-2"]), JSON.stringify(all));
  check("and all four bookmarks", bookmarks(merged).length === 4 && bookmarks(merged).every((b) => b.page > 0), JSON.stringify(bookmarks(merged)));

  const extracted = await rebuildPdf(source, [{ from: 1 }]);
  const kept = must(extracted);
  const one = await PDFDocument.load(kept);
  check("taking out a page keeps its field and drops the other",
    JSON.stringify(fieldValues(one)) === JSON.stringify({ field1: "one-value-1" }), JSON.stringify(fieldValues(one)));
  const raw = await PDFDocument.load(kept);
  const leaked = raw.context.enumerateIndirectObjects().some(([, o]) => {
    const value = o instanceof PDFDict ? o.get(PDFName.of("V")) : undefined;
    return value !== undefined && "decodeText" in value && (value as PDFString).decodeText() === "one-value-2";
  });
  check("and nothing of the page left behind is still in the file", !leaked && raw.getPageCount() === 1);
  check("the person is told what happened to the fields",
    extracted.ok && ((extracted as { notes?: string[] }).notes ?? []).some((n) => /field/i.test(n)));

  const viaRange = await PDFDocument.load(must(await extractPages(source, "2")));
  check("extracting by range does the same", fieldValues(viaRange).field2 === "one-value-2");

  const divided = await splitToFit(await formPdf("big", 6), 5_000, { codec: nodeCodec });
  const found: string[] = [];
  for (const piece of divided.pieces) {
    found.push(...Object.values(fieldValues(await PDFDocument.load(piece.bytes))));
  }
  check("dividing a form keeps every answer across the pieces", new Set(found).size === 6, `${found.length} of 6`);
}

async function gaveUp(): Promise<void> {
  section("5. a large photo is taken all the way to the real floor");
  // Noise is the worst case for JPEG, which is what makes the floor matter.
  const width = 4000, height = 3000;
  const noise = Buffer.alloc(width * height * 3);
  let seed = 7;
  for (let i = 0; i < noise.length; i++) noise[i] = (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16;
  const big = new Uint8Array(await sharp(noise, { raw: { width, height, channels: 3 } }).jpeg({ quality: 80 }).toBuffer());
  const target = 12_000;
  const result = await shrinkFile(big, target, { codec: nodeCodec });
  const { width: w = 0, height: h = 0 } = await sharp(result.bytes).metadata();
  check("it fits, because 400 pixels was always allowed", result.ok && result.size <= target, `${w}x${h}, ${result.size} bytes, ok=${result.ok}`);
  check("and does not go under the floor", Math.max(w, h) >= 400, `${w}x${h}`);
}

async function wrongFormat(): Promise<void> {
  section("6. a portal is given JPEG, whatever came in");
  const png = fixture("signature.png");
  const portal = await shrinkFile(png, 200_000, { codec: nodeCodec, jpegOnly: true } as never);
  check("a PNG already under the limit still comes back as JPEG",
    portal.ok && portal.bytes[0] === 0xff && portal.bytes[1] === 0xd8, `starts ${portal.bytes[0].toString(16)}`);
  check("and still inside the limit", portal.size <= 200_000 && portal.size === portal.bytes.length);
}

async function privacy(): Promise<void> {
  section("7. an untouched photo does not carry where it was taken");
  const photo = await taggedPhoto(800, 400, 6);
  check("(the test photo really has metadata to lose)", has(photo, "SecretPhoneMaker"));
  const out = await shrinkFile(photo, 5_000_000, { codec: nodeCodec });
  check("the maker, GPS and everything else identifying is gone", !has(out.bytes, "SecretPhoneMaker"));
  const meta = await sharp(out.bytes).metadata();
  check("the orientation is kept, so it still opens the right way up", meta.orientation === 6, String(meta.orientation));
  const before = await sharp(photo).raw().toBuffer();
  const after = await sharp(out.bytes).raw().toBuffer();
  check("and not one pixel changed", before.equals(after));
  const scan = (b: Uint8Array) => { const i = Buffer.from(b).lastIndexOf(Buffer.from([0xff, 0xda])); return Buffer.from(b).subarray(i); };
  check("because the picture data was copied, not re-encoded", scan(photo).equals(scan(out.bytes)));

  const pdf = await PDFDocument.load(must(await imagesToPdf([{ name: "a.jpg", bytes: photo }], "a4")));
  const inPdf = pdf.context.enumerateIndirectObjects().some(([, o]) => o instanceof PDFRawStream && has(o.getContents(), "SecretPhoneMaker"));
  check("nor does the same photo once it is inside a PDF", !inPdf);
}

async function flate(): Promise<void> {
  section("8. pictures stored as Flate are shrunk without turning pages into pictures");
  const source = fixture("flate-image.pdf");
  const result = await shrinkFile(source, 1_000_000, { codec: nodeCodec });
  check("the 2.9 MB fixture reaches 1 MB with its text intact",
    result.ok && result.textPreserved && result.rung === "downsample", `${result.size} bytes on rung ${result.rung}`);

  // Grey, with a soft mask, and one image whose colours cannot be guaranteed.
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 600]);
  const { context } = doc;
  const w = 900, h = 900;
  const { deflateSync } = await import("node:zlib");
  const grain = (n: number) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) b[i] = (Math.sin(i / 97) * 90 + 128 + ((i * 7919) % 23)) & 255; return b; };
  const image = (extra: Record<string, unknown>, bytes: Buffer) =>
    context.register(context.stream(deflateSync(bytes), {
      Type: "XObject", Subtype: "Image", Width: w, Height: h, BitsPerComponent: 8, Filter: "FlateDecode", ...extra,
    } as never));
  const mask = image({ ColorSpace: "DeviceGray" }, grain(w * h));
  const grey = image({ ColorSpace: "DeviceGray", SMask: mask }, grain(w * h));
  const odd = image({ ColorSpace: "DeviceRGB", Decode: [1, 0, 1, 0, 1, 0] }, grain(w * h * 3));
  const names = { grey: page.node.newXObject("G", grey), odd: page.node.newXObject("O", odd) };
  const both = await doc.save();
  const small = await shrinkFile(both, Math.round(both.length * 0.8), { codec: nodeCodec });
  const again = await PDFDocument.load(small.bytes);
  const xobjects = again.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  const read = (n: PDFName) => (xobjects.lookup(n) as PDFRawStream).dict;
  check("a grey image is re-encoded and keeps its soft mask",
    read(names.grey).get(PDFName.of("Filter"))?.toString() === "/DCTDecode" && read(names.grey).has(PDFName.of("SMask")),
    read(names.grey).toString().replace(/\s+/g, " "));
  check("an image with a /Decode array is left exactly alone",
    read(names.odd).get(PDFName.of("Filter"))?.toString() === "/FlateDecode" &&
      (read(names.odd).get(PDFName.of("Width")) as PDFNumber).asNumber() === w);
}

function housekeeping(): void {
  section("10-12. the build, the dependencies and the paperwork");
  const text = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "");
  check("no font is fetched from Google at build time", !/next\/font\/google/.test(text("app/layout.tsx")));
  const pkg = JSON.parse(text("package.json"));
  check("the unused upstream pdf-lib is gone", !pkg.dependencies["pdf-lib"]);
  check("nothing still says Snug", !/Snug/i.test(text(".env.example")));
  const worker = /"name":\s*"([^"]+)"/.exec(text("wrangler.jsonc"))?.[1] ?? "";
  check("DEPLOY.md names the Worker that wrangler.jsonc deploys to",
    text("DEPLOY.md").includes(`"name": "${worker}"`), worker);
  check("the Dockerfile builds the target it copies", /npm run build:server/.test(text("Dockerfile")));
  check("the landing's claim about running on every change is true", existsSync(".github/workflows/ci.yml"));
  for (const page of ["privacy", "terms", "refunds"]) {
    const src = text(`app/legal/${page}/page.tsx`);
    check(`${page} has no bracketed blanks or notes to self`, !/\[[a-z][a-z ]+\]/i.test(src.replace(/className="[^"]*"/g, "")) && !/before this goes live/i.test(src));
  }
}

async function main(): Promise<void> {
  const steps: Array<[string, () => Promise<void> | void]> = [
    ["sideways", sideways], ["forms", forms], ["gaveUp", gaveUp], ["wrongFormat", wrongFormat],
    ["privacy", privacy], ["flate", flate], ["housekeeping", housekeeping],
  ];
  for (const [name, step] of steps) {
    try { await step(); } catch (err) { check(`${name} ran to the end`, false, err instanceof Error ? err.message : String(err)); }
  }
  finish("regression");
}
void main();
