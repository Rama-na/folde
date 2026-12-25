/**
 * What joins the tools together: names, mixed files, the frame a photo is lined up in,
 * and the words of a PDF as a Word file. Each output is opened again and counted.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { unzipSync } from "fflate";
import { parseRanges, spansOf } from "../modules/tools/ranges";
import { distinctNames, freeName, renamed, zipFiles } from "../modules/deliver";
import { aspectFor, cropFor, maxZoom, moved, turnedShape, viewFor } from "../modules/prepare/frame";
import { mergePdfs } from "../modules/tools";
import { offeredTools } from "../modules/tools/offer";
import { pdfToWord, type OpenPdf } from "../modules/tools/word";
import { check, finish, section } from "./check";

const read = (name: string): Uint8Array => new Uint8Array(readFileSync(join(process.cwd(), "tests", "fixtures", name)));

/** pdf.js as Node runs it. Only text is read, so nothing has to be drawn. */
const openPdf: OpenPdf = async (source) => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: source.slice(), verbosity: 0 });
  return { doc: await task.promise, close: () => task.destroy() };
};
const wordsIn = (docx: Uint8Array): string => new TextDecoder().decode(unzipSync(docx)["word/document.xml"]);
const plain = (xml: string): string => xml.replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");

async function names(): Promise<void> {
  section("names");
  const named = distinctNames([{ name: "scan.pdf" }, { name: "Scan.pdf" }, { name: "scan.pdf" }]).map((f) => f.name);
  check("files with one name come out with different ones", new Set(named.map((n) => n.toLowerCase())).size === 3 && named[0] === "scan.pdf", named.join(", "));
  check("even when the new name is taken too", !["a.pdf", "a (2).pdf"].includes(freeName("a.pdf", new Set(["a.pdf", "a (2).pdf"]))));
  check("a typed name keeps the type", renamed("scan.pdf", "Mark sheet") === "Mark sheet.pdf" && renamed("scan.pdf", "Mark sheet.pdf") === "Mark sheet.pdf", renamed("scan.pdf", "Mark sheet.pdf"));
  const unsafe = renamed("scan.pdf", "../a/b:c*?");
  check("and nothing a file system refuses", !/[\\/:*?"<>|]/.test(unsafe), unsafe);
  const zip = unzipSync(new Uint8Array(await (await zipFiles([
    { name: "a.txt", file: new Blob(["one"]) },
    { name: "a.txt", file: new Blob(["two"]) },
  ])).arrayBuffer()));
  check("a ZIP never loses a file to a shared name", Object.keys(zip).length === 2, Object.keys(zip).join(", "));
  check("chosen pages and typed ranges agree", spansOf([7, 1, 2, 3]) === "1-3, 7" && parseRanges(spansOf([2, 3, 9, 11, 12]), 20).join() === "2,3,9,11,12");
}

async function mixed(): Promise<void> {
  section("joining PDFs and photos");
  const files = [
    { name: "text.pdf", bytes: read("text.pdf") },
    { name: "photo.jpg", bytes: read("photo-small.jpg") },
    { name: "signature.png", bytes: read("signature.png") },
    { name: "broken.pdf", bytes: read("corrupt.pdf") },
  ];
  const result = await mergePdfs(files);
  check("they join", result.ok, result.ok ? "" : result.reason);
  if (!result.ok) return;
  const pages = (await PDFDocument.load(result.bytes)).getPageCount();
  check("with every page of the PDF and one for each photo", pages === 8, `${pages}`);
  check("and the one that could not be read is named", result.skipped?.length === 1 && result.skipped[0].name === "broken.pdf", JSON.stringify(result.skipped));
  const ids = offeredTools([
    { id: "1", name: "a.pdf", size: 1, kind: "pdf", pages: 3 },
    { id: "2", name: "b.jpg", size: 1, kind: "jpeg" },
  ]).map((offer) => offer.id);
  check("joining is offered for a PDF and a photo together", ids.includes("merge"), ids.join());
  const alone = offeredTools([{ id: "1", name: "a.pdf", size: 1, kind: "pdf", pages: 3 }]).map((offer) => offer.id);
  check("Word is offered for one PDF, joining is not", alone.includes("to-word") && !alone.includes("merge"), alone.join());
}

function frames(): void {
  section("lining a photo up");
  const picture = { width: 4000, height: 3000 };
  const aspect = aspectFor({ kind: "exact", width: 200, height: 230 }) ?? 0;
  const whole = cropFor({ zoom: 1, x: 0.5, y: 0.5 }, picture, aspect);
  const shape = (whole.width * picture.width) / (whole.height * picture.height);
  check("the frame is the shape the form wants", Math.abs(shape - 200 / 230) < 1e-9, `${shape}`);
  check("and as large as the photo allows", whole.height === 1);
  let view = { zoom: 2, x: 0.5, y: 0.5 };
  for (let i = 0; i < 50; i++) view = moved(view, 0.3, 0.3, picture, aspect);
  const corner = cropFor(view, picture, aspect);
  check("it cannot be dragged off the photo", corner.x >= -1e-9 && corner.y >= -1e-9 && corner.x + corner.width <= 1 + 1e-9, JSON.stringify(corner));
  const again = cropFor(viewFor(corner, picture, aspect), picture, aspect);
  check("a saved crop opens where it was left", Math.abs(again.x - corner.x) < 1e-6 && Math.abs(again.width - corner.width) < 1e-6);
  const closest = cropFor({ zoom: maxZoom(picture, aspect, { kind: "exact", width: 200, height: 230 }), x: 0.5, y: 0.5 }, picture, aspect);
  check("and never zooms past the pixels the form needs", closest.width * picture.width >= 199.9, `${closest.width * picture.width}`);
  check("a turned photo swaps its sides", turnedShape(picture, 90).width === 3000);
}

async function word(): Promise<void> {
  section("PDF to Word");
  const doc = await PDFDocument.create();
  const [regular, bold] = [await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold)];
  const page = doc.addPage([595, 842]);
  page.drawText("Letter of appointment", { x: 60, y: 760, size: 24, font: bold });
  const lines = [
    "This is the first paragraph and it runs across the whole width of the page here",
    "so the second line belongs to it, even though a PDF stores them separately.",
  ];
  lines.forEach((text, i) => page.drawText(text, { x: 60, y: 700 - i * 16, size: 12, font: regular }));
  page.drawText("A second paragraph.", { x: 60, y: 640, size: 12, font: regular });
  doc.addPage([595, 842]).drawText("On the second page.", { x: 60, y: 760, size: 12, font: regular });
  doc.addPage([595, 842]);
  const result = await pdfToWord(await doc.save(), openPdf);
  check("a draft comes out", result.ok, result.ok ? "" : result.reason);
  if (result.ok) {
    const xml = wordsIn(result.bytes);
    const paragraphs = plain(xml).split("\n").filter(Boolean);
    check("lines are put back into paragraphs", paragraphs.some((p) => p.includes("page here so the second line")), paragraphs.slice(0, 4).join(" | "));
    check("paragraphs stay apart", paragraphs.includes("A second paragraph."));
    check("a heading is a heading", /Heading1/.test(xml));
    check("a new page starts a new page", /pageBreakBefore/.test(xml));
    check("an empty page is marked, not dropped", /Page 3 is a picture/.test(xml) && result.notes?.some((note) => note.includes("Page 3")) === true);
    check("and it is called a draft", result.notes?.[0].includes("draft") === true);
  }
  const scan = await pdfToWord(read("scan-300dpi.pdf"), openPdf);
  check("a scan is refused as a scan", !scan.ok && /scan/.test(scan.reason), scan.ok ? "made a file" : scan.reason);
  const broken = await pdfToWord(read("corrupt.pdf"), openPdf);
  check("a damaged file is refused as damaged", !broken.ok && /damaged/.test(broken.reason), broken.ok ? "made a file" : broken.reason);
}

async function main(): Promise<void> {
  await names();
  await mixed();
  frames();
  await word();
  finish("chain");
}
void main();
