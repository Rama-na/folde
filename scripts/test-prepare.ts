/**
 * The requirement engine: every published rule, met or honestly refused.
 *
 * What comes out is opened with sharp and pdf-lib, not with the code under test, and
 * measured again here.
 */
import { nameUnder } from "../lib/file-type";
import { cropFor, viewFor, wholeZoom } from "@/modules/prepare/frame";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { PDFDocument } from "@cantoo/pdf-lib";
import { PORTALS, kbMax, kbMin, type Requirement } from "../lib/presets";
import { checkAgainst, describeRequirement, meetRequirement, type Edit } from "../modules/prepare";
import { padJpeg, padPdf } from "../modules/prepare/pad";
import { nodeCodec } from "../modules/shrink/codec-node";
import { check, finish, section } from "./check";

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(join("tests/fixtures", name)));
const options = { codec: nodeCodec };

/** A signature photographed on grey, unevenly lit paper with a shadow at one side. */
async function signaturePhoto(width: number, height: number): Promise<Uint8Array> {
  const data = Buffer.alloc(width * height * 3);
  let seed = 7;
  const noise = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 14;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3;
      const light = 205 - 85 * (x / width) - 20 * (y / height);
      const stroke = Math.abs(y - height * (0.5 + 0.28 * Math.sin((x / width) * 19) * Math.cos((x / width) * 5)));
      const ink = x > width * 0.1 && x < width * 0.9 && stroke < height * 0.022;
      data[at] = ink ? light * 0.18 : light + noise();
      data[at + 1] = ink ? light * 0.2 : light + noise();
      data[at + 2] = ink ? light * 0.5 : light - 8 + noise();
    }
  }
  return new Uint8Array(await sharp(data, { raw: { width, height, channels: 3 } }).jpeg({ quality: 93 }).toBuffer());
}

async function measure(bytes: Uint8Array) {
  const head = Buffer.from(bytes.subarray(0, 5)).toString("latin1");
  if (head === "%PDF-") return { format: "pdf", pages: (await PDFDocument.load(bytes)).getPageCount(), width: 0, height: 0 };
  const { format, width = 0, height = 0 } = await sharp(bytes).metadata();
  // Decode every pixel too: a header can be right on a file that is broken.
  await sharp(bytes).raw().toBuffer();
  return { format, pages: 0, width, height };
}

async function main(): Promise<void> {
  const photo = fixture("photo.jpg");
  const signature = await signaturePhoto(1800, 1200);
  const scan = fixture("scan-300dpi.pdf");

  section("telling the finished file from the one that was refused");
  check("the limit is in the name", nameUnder("marks.pdf", 200_000) === "marks-under-200KB.pdf");
  check("fitting it again does not pile them up", nameUnder("marks-under-200KB.pdf", 100_000) === "marks-under-100KB.pdf");
  check("no second dot, which some forms refuse", nameUnder("photo.jpg", 1_500_000) === "photo-under-1500KB.jpg" && nameUnder("a.pdf", 2_000_000) === "a-under-2MB.pdf");

  section("every published profile");
  await Promise.all(
    PORTALS.flatMap((portal) => portal.items).map(async (item) => {
      const rule = item.requirement;
      const source = rule.format === "pdf" ? scan : item.kind === "photo" || item.kind === "photo-id" ? photo : signature;
      // The UPSC sheet wants something near square, which is what three signatures are.
      const edit: Edit = item.id === "upsc-signature" ? { crop: { x: 1 / 6, y: 0, width: 2 / 3, height: 1 } } : {};
      const result = await meetRequirement(source, rule, edit, options);
      const real = await measure(result.bytes);
      const inside =
        result.bytes.length <= rule.maxBytes &&
        result.bytes.length >= (rule.minBytes ?? 0) &&
        real.format === rule.format &&
        (rule.pixels?.kind !== "exact" || (real.width === rule.pixels.width && real.height === rule.pixels.height)) &&
        (rule.pixels?.kind !== "range" ||
          (real.width >= (rule.pixels.minWidth ?? 0) &&
            real.width <= (rule.pixels.maxWidth ?? Infinity) &&
            real.height >= (rule.pixels.minHeight ?? 0) &&
            real.height <= (rule.pixels.maxHeight ?? Infinity)));
      check(
        `${item.id}: ${describeRequirement(rule)}`,
        result.ok && inside && result.size === result.bytes.length,
        `${result.bytes.length} bytes, ${real.format} ${real.width}x${real.height}. ${result.shortfall ?? ""}`,
      );
    }),
  );

  section("the window has two ends");
  {
    const rule: Requirement = { format: "jpeg", minBytes: kbMin(30), maxBytes: kbMax(49), pixels: { kind: "exact", width: 140, height: 60 } };
    const result = await meetRequirement(signature, rule, {}, options);
    check("a tiny picture is brought up to the minimum", result.ok && result.size >= 30 * 1024, `${result.size}`);
    check("and says that it was", result.notes.some((note) => /empty space/.test(note)), result.notes.join(" "));
    const before = await meetRequirement(signature, { ...rule, minBytes: undefined }, {}, options);
    const [a, b] = await Promise.all([before.bytes, result.bytes].map((x) => sharp(x).raw().toBuffer()));
    check("the picture itself is identical", a.equals(b));
    check("no dimensions were added", (await sharp(result.bytes).metadata()).width === 140);

    const text = fixture("text.pdf");
    const wanted = Math.ceil(text.length / 1024) + 40;
    const padded = await meetRequirement(text, { format: "pdf", minBytes: kbMin(wanted), maxBytes: kbMax(wanted + 200) }, {}, options);
    check("a PDF that is too small is brought up too", padded.ok, padded.shortfall ?? "");
    check("without changing a byte of the original", Buffer.from(padded.bytes.subarray(0, text.length)).equals(Buffer.from(text)));
    check(
      "and it still opens with every page",
      (await PDFDocument.load(padded.bytes)).getPageCount() === (await PDFDocument.load(text)).getPageCount(),
    );
    const jpeg = fixture("photo-small.jpg");
    const exactly = [1, 2, 3, 4, 5, 65_534, 65_535, 65_536, 65_540, 131_075].every((extra) => {
      const got = padJpeg(jpeg, jpeg.length + extra).length - (jpeg.length + extra);
      return got >= 0 && got < 4;
    });
    check("filler lands on the size asked for, whatever the gap", exactly);
    check("a PDF with no end marker is left alone", padPdf(new Uint8Array([1, 2, 3]), 100) === null);
  }

  section("nothing is enlarged, and nothing is changed for no reason");
  {
    const small = new Uint8Array(await sharp(fixture("photo-small.jpg")).resize(150, 150).jpeg().toBuffer());
    const rule: Requirement = { format: "jpeg", minBytes: kbMin(20), maxBytes: kbMax(50), pixels: { kind: "exact", width: 200, height: 230 } };
    const refused = await meetRequirement(small, rule, {}, options);
    check("a photo with too few pixels is refused in words", !refused.ok && /150 × 150|pixels/.test(refused.shortfall ?? ""), refused.shortfall ?? "");
    check("and what comes back was not enlarged", (await sharp(refused.bytes).metadata()).width! <= 150);

    const fine = new Uint8Array(await sharp(photo).resize(600, 450).jpeg({ quality: 80 }).toBuffer());
    const kept = await meetRequirement(fine, { format: "jpeg", minBytes: kbMin(5), maxBytes: kbMax(200) }, {}, options);
    check("a photo that already meets every rule is handed back untouched", kept.ok && Buffer.from(kept.bytes).equals(Buffer.from(fine)));
  }

  section("the parts a person chose");
  {
    const half = new Uint8Array(
      await sharp({ create: { width: 800, height: 400, channels: 3, background: "#d00000" } })
        .composite([{ input: { create: { width: 400, height: 400, channels: 3, background: "#0000d0" } }, left: 400, top: 0 }])
        .jpeg({ quality: 95 })
        .toBuffer(),
    );
    const rule: Requirement = { format: "jpeg", maxBytes: kbMax(200), pixels: { kind: "exact", width: 200, height: 200 } };
    const colour = async (edit: Edit): Promise<number[]> => {
      const { bytes } = await meetRequirement(half, rule, edit, options);
      return [...(await sharp(bytes).extract({ left: 90, top: 20, width: 4, height: 4 }).raw().toBuffer()).subarray(0, 3)];
    };
    const right = await colour({ crop: { x: 0.5, y: 0, width: 0.5, height: 1 } });
    check("the crop that was drawn is the crop that is used", right[2] > 180 && right[0] < 40, right.join());
    const turned = await colour({ turn: 90 });
    check("a quarter turn puts the left side on top", turned[0] > 180 && turned[2] < 40, turned.join());
    const both = await colour({ turn: 90, crop: { x: 0, y: 0.5, width: 1, height: 0.5 } });
    check("and the crop is made after the turn", both[2] > 180 && both[0] < 40, both.join());
  }

  section("writing that is not the shape the form wants");
  {
    // Ink at both ends and nothing between, on paper three times as wide as it is tall.
    const ink = { create: { width: 40, height: 200, channels: 3 as const, background: "#101010" } };
    const wide = new Uint8Array(
      await sharp({ create: { width: 1200, height: 400, channels: 3, background: "#ffffff" } })
        .composite([{ input: ink, left: 10, top: 100 }, { input: ink, left: 1150, top: 100 }])
        .jpeg({ quality: 95 })
        .toBuffer(),
    );
    const ends = async (bytes: Uint8Array): Promise<number> => {
      const { data, info } = await sharp(bytes).greyscale().raw().toBuffer({ resolveWithObject: true });
      const dark = (from: number, to: number): boolean => data.some((v, i) => v < 90 && i % info.width >= from && i % info.width < to);
      return Number(dark(0, info.width * 0.1)) + Number(dark(info.width * 0.9, info.width));
    };
    const ibps: Requirement = { format: "jpeg", minBytes: kbMin(10), maxBytes: kbMax(20), pixels: { kind: "exact", width: 140, height: 60 } };
    const trimmed = await meetRequirement(wide, ibps, {}, options);
    check("trimmed like a photo, both ends of it are lost", (await ends(trimmed.bytes)) === 0);
    const all = await meetRequirement(wide, ibps, { whole: true }, options);
    check("kept whole, both ends are there and every rule is still met", all.ok && (await ends(all.bytes)) === 2, all.shortfall ?? `${await ends(all.bytes)} ends`);
    check("and it says white was left round it", all.notes.some((note) => /nothing was cut off/.test(note)), all.notes.join(" "));
    const upsc: Requirement = { format: "jpeg", maxBytes: kbMax(100), pixels: { kind: "range", minWidth: 350, maxWidth: 500, minHeight: 350, maxHeight: 500 } };
    const square = await meetRequirement(wide, upsc, { whole: true }, options);
    check("a form with a range of sizes gets all of it too", square.ok && (await ends(square.bytes)) === 2, square.shortfall ?? "");
    const free = await meetRequirement(wide, { format: "jpeg", maxBytes: kbMax(5) }, { whole: true }, options);
    const shape = await sharp(free.bytes).metadata();
    check("and a form that names no shape gets its own shape back", Math.abs(shape.width! / shape.height! - 3) < 0.05, `${shape.width} x ${shape.height}`);

    const view = { zoom: wholeZoom({ width: 1200, height: 400 }, 140 / 60), x: 0.2, y: 0.9 };
    const crop = cropFor(view, { width: 1200, height: 400 }, 140 / 60);
    check("drawn as small as it goes, the frame holds all of it and is centred", crop.width >= 0.999 && crop.height > 1.2 && Math.abs(crop.y + (crop.height - 1) / 2) < 1e-9, JSON.stringify(crop));
    const back = viewFor(crop, { width: 1200, height: 400 }, 140 / 60);
    check("and opening it again shows the same thing", Math.abs(back.zoom - view.zoom) < 1e-9);
  }

  section("cleaning up a signature");
  {
    const rule: Requirement = { format: "jpeg", maxBytes: kbMax(100) };
    const plain = await sharp(signature).resize(600, 400).greyscale().raw().toBuffer();
    const { bytes, notes } = await meetRequirement(signature, rule, { clean: true }, options);
    const clean = await sharp(bytes).resize(600, 400).greyscale().raw().toBuffer();
    const share = (data: Buffer, test: (v: number) => boolean): number => data.filter(test).length / data.length;
    check("the paper is white, shadow and all", share(clean, (v) => v > 245) > 0.85, `${share(clean, (v) => v > 245)}`);
    check("it was not before", share(plain, (v) => v > 245) < 0.01);
    const ink = (data: Buffer, dark: number): number => share(data, (v) => v < dark);
    check("the ink is still there", ink(clean, 120) > ink(plain, 90) * 0.75, `${ink(clean, 120)} of ${ink(plain, 90)}`);
    check("and it says what was done", notes.some((note) => /paper/.test(note)));
  }

  section("between kinds of file");
  {
    const asPdf = await meetRequirement(photo, { format: "pdf", minBytes: kbMin(50), maxBytes: kbMax(300) }, {}, options);
    check("a photo of a certificate becomes a PDF that fits", asPdf.ok && (await measure(asPdf.bytes)).pages === 1, asPdf.shortfall ?? "");
    const many = await meetRequirement(fixture("many-pages.pdf"), { format: "jpeg", maxBytes: kbMax(200) }, {}, options);
    check("a long PDF is refused where a picture is wanted, and says how many pages", !many.ok && /pages/.test(many.shortfall ?? ""), many.shortfall ?? "");
    const png = await meetRequirement(fixture("signature.png"), { format: "same", maxBytes: kbMax(200) }, {}, options);
    check("a PNG comes out as a JPG", png.ok && png.kind === "jpeg");
    const junk = await meetRequirement(new Uint8Array([1, 2, 3, 4]), { format: "same", maxBytes: kbMax(200) }, {}, options);
    check("something else entirely gets a sentence", !junk.ok && Boolean(junk.shortfall));
  }

  section("the receipt reads the file, not the plan");
  {
    const rule: Requirement = { format: "jpeg", minBytes: kbMin(20), maxBytes: kbMax(50), pixels: { kind: "exact", width: 200, height: 230 } };
    const failed = checkAgainst(photo, rule).filter((line) => !line.ok).map((line) => line.id);
    check("the original photo fails on size and dimensions", failed.join() === "size,pixels", failed.join());
    const wrongKind = checkAgainst(scan, rule).filter((line) => !line.ok).map((line) => line.id);
    check("a PDF fails on format too", wrongKind.includes("format"), wrongKind.join());
  }

  finish("requirement");
}

void main();
