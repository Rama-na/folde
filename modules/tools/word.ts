import type { PdfDocument } from "@/modules/pdf/browser";
import { produced, refused, type ToolResult } from "./types";

/**
 * The words of a PDF, as a Word document.
 *
 * A PDF stores letters at positions, not paragraphs, so this is a draft for editing and
 * says so. Paragraphs, headings, bold, italics and page breaks come across. Tables,
 * columns, pictures and exact layout do not, and the note on every result says that too.
 *
 * A scan has no letters in it at all. That is found first and said plainly, because an
 * empty Word file is the worst possible answer.
 */

export type OpenPdf = (source: Uint8Array) => Promise<{ doc: PdfDocument; close(): Promise<void> }>;

export interface TextRun {
  text: string;
  bold: boolean;
  italic: boolean;
}

export interface TextBlock {
  /** 0 for body text, 1 and 2 for headings. */
  heading: 0 | 1 | 2;
  runs: TextRun[];
}

interface Piece {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
  bold: boolean;
  italic: boolean;
}

interface Line {
  y: number;
  left: number;
  right: number;
  size: number;
  runs: TextRun[];
}

export const DRAFT_NOTE =
  "This is a text draft. Words, headings and paragraphs come across. Tables, pictures and exact layout do not, so check it against the PDF.";

export async function pdfToWord(
  source: Uint8Array,
  openPdf: OpenPdf,
  onPage?: (page: number, of: number) => void,
): Promise<ToolResult> {
  let opened;
  try {
    opened = await openPdf(source);
  } catch (err) {
    return refused(
      (err as Error)?.name === "PasswordException"
        ? "This PDF is locked. Unlock it first, then turn it into Word."
        : "This PDF could not be opened. It may be damaged.",
    );
  }

  const pages: TextBlock[][] = [];
  try {
    const { doc } = opened;
    for (let n = 1; n <= doc.numPages; n++) {
      onPage?.(n, doc.numPages);
      pages.push(blocksFrom(await piecesOn(doc, n)));
    }
  } finally {
    await opened.close();
  }

  const empty = pages.flatMap((blocks, i) => (letters(blocks) < 3 ? [i + 1] : []));
  if (empty.length === pages.length) {
    return refused(
      "This PDF is a scan: a picture of the words, with no text in it to put into Word. " +
        "If you have the file it was printed from, use that one.",
    );
  }

  const bytes = await writeWord(pages, new Set(empty));
  const notes = [DRAFT_NOTE];
  if (empty.length > 0) {
    notes.push(
      `Page${empty.length === 1 ? "" : "s"} ${empty.slice(0, 12).join(", ")}${empty.length > 12 ? " and more" : ""} ` +
        `${empty.length === 1 ? "is a picture" : "are pictures"} with no text, and ${empty.length === 1 ? "is" : "are"} marked in the draft.`,
    );
  }
  return produced(bytes, notes);
}

const letters = (blocks: readonly TextBlock[]): number =>
  blocks.reduce((n, block) => n + block.runs.reduce((m, run) => m + run.text.trim().length, 0), 0);

async function piecesOn(doc: PdfDocument, n: number): Promise<Piece[]> {
  const page = await doc.getPage(n);
  const content = await page.getTextContent();
  const names = new Map<string, string>();
  const nameOf = (font: string): string => {
    if (!names.has(font)) {
      let name = "";
      try {
        // Only known once the page's fonts have been read, and only a hint even then.
        if (page.commonObjs.has(font)) name = (page.commonObjs.get(font) as { name?: string })?.name ?? "";
      } catch {
        name = "";
      }
      names.set(font, `${name} ${content.styles[font]?.fontFamily ?? ""}`);
    }
    return names.get(font) ?? "";
  };
  if (content.items.length > 0) await page.getOperatorList();
  const pieces = content.items.flatMap((item): Piece[] => {
    if (!("str" in item) || item.str === "") return [];
    const [a, b, , d, x, y] = item.transform as number[];
    const size = Math.hypot(b, d) || Math.hypot(a, b) || item.height;
    const font = nameOf(item.fontName);
    return [
      {
        text: item.str,
        x,
        y,
        width: item.width,
        size,
        bold: /bold|black|heavy|semibold/i.test(font),
        italic: /italic|oblique/i.test(font),
      },
    ];
  });
  page.cleanup();
  return pieces;
}

/** Letters at positions, back into paragraphs. */
export function blocksFrom(pieces: readonly Piece[]): TextBlock[] {
  const lines = linesFrom(pieces);
  if (lines.length === 0) return [];
  const body = typicalSize(lines);
  const right = Math.max(...lines.map((line) => line.right));
  const left = Math.min(...lines.map((line) => line.left));

  const blocks: { block: TextBlock; last: Line }[] = [];
  for (const line of lines) {
    const heading = line.size > body * 1.6 ? 1 : line.size > body * 1.18 ? 2 : 0;
    const open = blocks[blocks.length - 1];
    // A line carries on the paragraph above it when it is the same kind of text, sits
    // close under it, and the line above ran most of the way across.
    const carriesOn =
      open !== undefined &&
      open.block.heading === heading &&
      open.last.y - line.y < line.size * 1.75 &&
      open.last.y > line.y &&
      Math.abs(open.last.size - line.size) < 0.6 &&
      open.last.right > left + (right - left) * 0.72 &&
      line.left < open.last.left + line.size * 1.2 &&
      !/^\s*([-•·*]|\(?\d{1,3}[.)])\s/.test(line.runs.map((run) => run.text).join(""));
    if (carriesOn) {
      append(open.block.runs, line.runs);
      open.last = line;
    } else {
      blocks.push({ block: { heading, runs: line.runs.map((run) => ({ ...run })) }, last: line });
    }
  }
  return blocks.map(({ block }) => block);
}

function linesFrom(pieces: readonly Piece[]): Line[] {
  const rows: Piece[][] = [];
  for (const piece of [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - piece.y) < Math.max(2, piece.size * 0.4)) row.push(piece);
    else rows.push([piece]);
  }
  return rows.flatMap((row): Line[] => {
    row.sort((a, b) => a.x - b.x);
    const runs: TextRun[] = [];
    let end: number | null = null;
    for (const piece of row) {
      const gap: number = end === null ? 0 : piece.x - end;
      const before = runs[runs.length - 1]?.text ?? "";
      const joined = /\s$/.test(before) || /^\s/.test(piece.text);
      const space = gap > piece.size * 2.5 ? "\t" : gap > piece.size * 0.15 && !joined ? " " : "";
      const last = runs[runs.length - 1];
      if (last && last.bold === piece.bold && last.italic === piece.italic) last.text += space + piece.text;
      else runs.push({ text: space + piece.text, bold: piece.bold, italic: piece.italic });
      end = piece.x + piece.width;
    }
    if (runs.every((run) => run.text.trim() === "")) return [];
    const solid = row.filter((piece) => piece.text.trim() !== "");
    return [
      {
        y: row[0].y,
        left: solid[0].x,
        right: Math.max(...solid.map((piece) => piece.x + piece.width)),
        size: Math.max(...solid.map((piece) => piece.size)),
        runs,
      },
    ];
  });
}

/** The size most of the letters are set in. */
function typicalSize(lines: readonly Line[]): number {
  const weight = new Map<number, number>();
  for (const line of lines) {
    const size = Math.round(line.size * 2) / 2;
    const length = line.runs.reduce((n, run) => n + run.text.length, 0);
    weight.set(size, (weight.get(size) ?? 0) + length);
  }
  return [...weight].sort((a, b) => b[1] - a[1])[0][0];
}

function append(runs: TextRun[], more: readonly TextRun[]): void {
  const last = runs[runs.length - 1];
  const next = more.map((run) => ({ ...run }));
  // A word broken across two lines is one word.
  if (last && /[a-z]-$/.test(last.text) && /^[a-z]/.test(next[0]?.text ?? "")) last.text = last.text.slice(0, -1);
  else if (last && !/\s$/.test(last.text)) last.text += " ";
  for (const run of next) {
    const end = runs[runs.length - 1];
    if (end && end.bold === run.bold && end.italic === run.italic) end.text += run.text;
    else runs.push(run);
  }
}

async function writeWord(pages: readonly TextBlock[][], empty: ReadonlySet<number>): Promise<Uint8Array> {
  const { Document, HeadingLevel, Packer, Paragraph, TextRun: Run } = await import("docx");
  const children = pages.flatMap((blocks, index) => {
    const first = index > 0;
    if (empty.has(index + 1)) {
      return [
        new Paragraph({
          pageBreakBefore: first,
          children: [new Run({ text: `[Page ${index + 1} is a picture with no text in it]`, italics: true })],
        }),
      ];
    }
    return blocks.map(
      (block, i) =>
        new Paragraph({
          pageBreakBefore: first && i === 0,
          spacing: { after: 120 },
          ...(block.heading === 1 ? { heading: HeadingLevel.HEADING_1 } : {}),
          ...(block.heading === 2 ? { heading: HeadingLevel.HEADING_2 } : {}),
          children: block.runs.map((run) => new Run({ text: printable(run.text), bold: run.bold, italics: run.italic })),
        }),
    );
  });
  const doc = new Document({ sections: [{ children }] });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}

/** Word refuses a file with control characters in it, and some PDFs are full of them. */
const printable = (text: string): string => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
