import { KB, KIB, MB } from "./bytes";

/**
 * Every size target in the product. Nothing else may hardcode a byte number.
 *
 * Two modes, because the arithmetic differs:
 *
 *  - `upload` — a form checks the file sitting on disk. The target is the target.
 *  - `mail`   — a server checks the encoded MIME message, which is ~37% larger than
 *               the files it carries. The stated cap is NOT the file budget; see
 *               `rawAttachmentBudget` in ./bytes.
 *
 * The upload figures are round numbers that forms commonly use, and no form is named
 * beside them. A figure tied to a named form lives in `PORTALS` below, with the official
 * notice it came from.
 */

export type PresetMode = "upload" | "mail";

export interface Preset {
  id: string;
  label: string;
  /** The stated limit. For `mail`, the cap on the message, not on the files. */
  bytes: number;
  mode: PresetMode;
  /** What a limit like this is usually for. */
  note: string;
}

export const UPLOAD_PRESETS: readonly Preset[] = [
  { id: "upload-20kb", label: "20 KB", bytes: 20 * KB, mode: "upload", note: "Signatures" },
  { id: "upload-50kb", label: "50 KB", bytes: 50 * KB, mode: "upload", note: "Passport photos" },
  { id: "upload-100kb", label: "100 KB", bytes: 100 * KB, mode: "upload", note: "Photos and signatures" },
  { id: "upload-150kb", label: "150 KB", bytes: 150 * KB, mode: "upload", note: "Photos on some state forms" },
  { id: "upload-200kb", label: "200 KB", bytes: 200 * KB, mode: "upload", note: "The most common document limit" },
  { id: "upload-300kb", label: "300 KB", bytes: 300 * KB, mode: "upload", note: "Certificates" },
  { id: "upload-500kb", label: "500 KB", bytes: 500 * KB, mode: "upload", note: "Certificates and mark sheets" },
  { id: "upload-1mb", label: "1 MB", bytes: 1 * MB, mode: "upload", note: "Longer documents" },
  { id: "upload-2mb", label: "2 MB", bytes: 2 * MB, mode: "upload", note: "Longer documents" },
  { id: "upload-5mb", label: "5 MB", bytes: 5 * MB, mode: "upload", note: "Large documents" },
];

export const MAIL_PRESETS: readonly Preset[] = [
  {
    id: "mail-5mb",
    label: "5 MB",
    bytes: 5 * MB,
    mode: "mail",
    note: "Strict corporate and government mail servers",
  },
  {
    id: "mail-10mb",
    label: "10 MB",
    bytes: 10 * MB,
    mode: "mail",
    note: "A common middle setting for company mail",
  },
  {
    id: "mail-20mb",
    label: "20 MB",
    bytes: 20 * MB,
    mode: "mail",
    note: "Outlook.com and many Exchange defaults",
  },
  {
    id: "mail-25mb",
    label: "25 MB",
    bytes: 25 * MB,
    mode: "mail",
    note: "Gmail, Yahoo Mail",
  },
];

export const ALL_PRESETS: readonly Preset[] = [
  ...UPLOAD_PRESETS,
  ...MAIL_PRESETS,
];

/**
 * The largest message sent through Gmail from here. Google does not publish a figure for
 * the address a browser can use, and people have reported refusals from about 11 MB. This
 * keeps clear of that. Bigger emails are saved and attached by hand.
 */
export const GMAIL_SEND_MAX = 7 * MB;

export function presetById(id: string): Preset | undefined {
  return ALL_PRESETS.find((p) => p.id === id);
}

/** A limit the user typed in, for a portal whose figure we do not carry. */
export function customPreset(bytes: number, mode: PresetMode): Preset {
  return {
    id: "custom",
    label: "Custom",
    bytes,
    mode,
    note: "The limit you entered",
  };
}

/**
 * What a form will accept, in full.
 *
 * Published rules say "20 KB to 50 KB" without saying which kilobyte. So a maximum is
 * always read as thousands and a minimum as 1024s: a file that satisfies the stricter
 * reading of both ends satisfies either.
 */
export interface Requirement {
  maxBytes: number;
  minBytes?: number;
  /** `same` leaves a PDF a PDF, and turns any picture into a JPG. */
  format: "jpeg" | "pdf" | "same";
  pixels?: PixelRule;
}

export type PixelRule =
  | { kind: "exact"; width: number; height: number }
  | {
      kind: "range";
      minWidth?: number;
      minHeight?: number;
      maxWidth?: number;
      maxHeight?: number;
    };

export const kbMax = (n: number): number => n * KB;
export const kbMin = (n: number): number => n * KIB;

/** What the thing is, which decides how it is prepared. */
export type ItemKind = "photo" | "signature" | "thumb" | "handwriting" | "photo-id" | "certificate";

export interface Source {
  title: string;
  url: string;
  /**
   * `read`: the official document was opened and the clause read.
   * `quoted`: the official site refuses connections from outside India, so the clause
   * was read in a search engine's copy of that document.
   */
  evidence: "read" | "quoted";
}

/** Ink on paper. None of it may be cut off, and the paper may be made whiter. */
export const onPaper = (kind: ItemKind | undefined): boolean => kind === "signature" || kind === "thumb" || kind === "handwriting";

export interface Profile {
  id: string;
  kind: ItemKind;
  label: string;
  requirement: Requirement;
  /** Something the form asks for that no file check can see. */
  advice?: string;
  /** What the form says the file must be called, without its type. */
  saveAs?: string;
  source: Source;
}

export interface Portal {
  id: string;
  name: string;
  /** Which exam or notice these figures are from. */
  exam: string;
  /** Day the figures were checked. */
  verified: string;
  items: readonly Profile[];
  /** What not to look for here, and why. */
  note?: string;
}

const VERIFIED = "2026-12-25";

const UPSC_SHEET: Source = {
  title: "UPSC Online: instructions for photograph and signature",
  url: "https://upsconline.nic.in/",
  evidence: "read",
};
const UPSC_DOCS: Source = {
  title: "UPSC: instructions for uploading documents",
  url: "https://upsconline.nic.in/",
  evidence: "read",
};
const IBPS: Source = {
  title: "IBPS CRP PO/MT-XVI: detailed notification, 30 June 2026",
  url: "https://www.ibps.in/",
  evidence: "read",
};
const NEET: Source = {
  title: "NEET (UG) 2026: information bulletin, page 21",
  url: "https://neet.nta.nic.in/",
  evidence: "read",
};
const JEE: Source = {
  title: "JEE (Main) 2027: information bulletin, page 9",
  url: "https://jeemain.nta.nic.in/",
  evidence: "read",
};
const SSC: Source = {
  title: "SSC: notice of the Combined Graduate Level Examination 2026",
  url: "https://ssc.gov.in/",
  evidence: "quoted",
};
const RRB: Source = {
  title: "RRB: centralised employment notice 01/2026",
  url: "https://www.rrbcdg.gov.in/",
  evidence: "quoted",
};

const jpg = (min: number, max: number, pixels?: PixelRule): Requirement => ({
  format: "jpeg",
  minBytes: kbMin(min),
  maxBytes: kbMax(max),
  ...(pixels ? { pixels } : {}),
});
const pdf = (max: number, min?: number): Requirement => ({
  format: "pdf",
  maxBytes: kbMax(max),
  ...(min ? { minBytes: kbMin(min) } : {}),
});
const exact = (width: number, height: number): PixelRule => ({ kind: "exact", width, height });

/**
 * Forms whose rules were checked against the official notice. Nothing unverified goes
 * in: a wrong figure here is worse than none, because somebody will trust it on the
 * last day. How each one was checked is in docs/BUILD_STATE.md.
 */
export const PORTALS: readonly Portal[] = [
  {
    id: "upsc",
    name: "UPSC",
    exam: "UPSC Online application",
    verified: VERIFIED,
    items: [
      { id: "upsc-photo", kind: "photo", label: "Photo", requirement: jpg(20, 200), saveAs: "photo", source: UPSC_SHEET },
      {
        id: "upsc-signature",
        kind: "signature",
        label: "Signature",
        requirement: jpg(20, 100, { kind: "range", minWidth: 350, maxWidth: 500, minHeight: 350, maxHeight: 500 }),
        saveAs: "signature",
        advice: "Sign three times on white paper, one below the other, and photograph all three together.",
        source: UPSC_SHEET,
      },
      { id: "upsc-photo-id", kind: "photo-id", label: "Photo ID", requirement: jpg(20, 200), source: UPSC_DOCS },
      { id: "upsc-certificate", kind: "certificate", label: "Certificate", requirement: pdf(300, 50), source: UPSC_DOCS },
    ],
  },
  {
    id: "ssc",
    name: "SSC",
    exam: "Combined Graduate Level 2026",
    verified: VERIFIED,
    items: [
      {
        id: "ssc-signature",
        kind: "signature",
        label: "Signature",
        requirement: jpg(10, 20),
        advice: "About 6 cm wide and 2 cm tall on paper.",
        source: SSC,
      },
    ],
    note: "SSC takes your photo live in the application, so there is no photo file to prepare.",
  },
  {
    id: "neet",
    name: "NEET",
    exam: "NEET (UG) 2026, NTA",
    verified: VERIFIED,
    items: [
      { id: "neet-photo", kind: "photo", label: "Photo", requirement: jpg(10, 200), source: NEET },
      { id: "neet-signature", kind: "signature", label: "Signature", requirement: jpg(10, 100), source: NEET },
      { id: "neet-thumb", kind: "thumb", label: "Finger and thumb impressions", requirement: jpg(10, 200), source: NEET },
      { id: "neet-certificate", kind: "certificate", label: "Certificate", requirement: pdf(300, 50), source: NEET },
    ],
  },
  {
    id: "jee",
    name: "JEE Main",
    exam: "JEE (Main) 2027, NTA",
    verified: VERIFIED,
    items: [
      { id: "jee-photo", kind: "photo", label: "Photo", requirement: jpg(10, 200), source: JEE },
      { id: "jee-signature", kind: "signature", label: "Signature", requirement: jpg(10, 100), source: JEE },
      { id: "jee-certificate", kind: "certificate", label: "Class 10 certificate", requirement: pdf(300, 50), source: JEE },
    ],
  },
  {
    id: "ibps",
    name: "IBPS",
    exam: "CRP PO/MT-XVI and SPL-XVI",
    verified: VERIFIED,
    items: [
      { id: "ibps-photo", kind: "photo", label: "Photo", requirement: jpg(20, 50, exact(200, 230)), source: IBPS },
      { id: "ibps-signature", kind: "signature", label: "Signature", requirement: jpg(10, 20, exact(140, 60)), source: IBPS },
      { id: "ibps-thumb", kind: "thumb", label: "Left thumb impression", requirement: jpg(20, 50, exact(240, 240)), source: IBPS },
      {
        id: "ibps-declaration",
        kind: "handwriting",
        label: "Handwritten declaration",
        requirement: jpg(50, 100, exact(800, 400)),
        source: IBPS,
      },
      { id: "ibps-document", kind: "certificate", label: "Document", requirement: pdf(500), source: IBPS },
    ],
  },
  {
    id: "rrb",
    name: "RRB",
    exam: "CEN 01/2026, Assistant Loco Pilot",
    verified: VERIFIED,
    items: [
      {
        id: "rrb-signature",
        kind: "signature",
        label: "Signature",
        requirement: jpg(30, 49, { kind: "range", minWidth: 140, minHeight: 60 }),
        advice: "Sign in running handwriting. Block letters are rejected.",
        source: RRB,
      },
    ],
    note: "RRB takes your photo live in the application, so there is no photo file to prepare.",
  },
];

export function portalById(id: string): Portal | undefined {
  return PORTALS.find((portal) => portal.id === id);
}

export function profileById(id: string): Profile | undefined {
  return PORTALS.flatMap((portal) => portal.items).find((item) => item.id === id);
}
