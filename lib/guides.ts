import { formatBytes, rawAttachmentBudget } from "./bytes";
import { MAIL_PRESETS, PORTALS, UPLOAD_PRESETS, kbMax, kbMin, type Portal, type Requirement } from "./presets";
import type { Tool } from "./tools";

/**
 * The pages people arrive at from a search: one for each form whose rules were checked,
 * and one for each job this does.
 *
 * Every figure comes from `presets.ts`, so a page can never disagree with the tool it
 * opens. No page exists for a form that could not be verified.
 */
export type Start =
  | { kind: "apply"; portal: string; action: string }
  | { kind: "limit"; mode: "upload" | "mail"; bytes: number; action: string }
  | { kind: "rule"; rule: Requirement; action: string }
  | { kind: "tool"; tool: Tool["id"]; action: string };

export interface Guide {
  slug: string;
  /** For the browser tab and search results. */
  title: string;
  heading: string;
  description: string;
  lead: string;
  /** The largest thing on the page and on its social image. */
  figure: string;
  start: Start;
  portal?: Portal;
  sections: readonly { heading: string; text?: readonly string[]; steps?: readonly string[] }[];
}

const limit = (kb: number): number => UPLOAD_PRESETS.find((preset) => preset.bytes === kbMax(kb))?.bytes ?? kbMax(kb);
const PDF_LIMIT = limit(200);
const PHOTO_RULE: Requirement = { format: "jpeg", minBytes: kbMin(20), maxBytes: limit(50) };
const MAIL = MAIL_PRESETS[0].bytes;

/**
 * What each form asks for beyond the figures. Anything given as the form's own rule was
 * read in its notice (docs/BUILD_STATE.md says which page). The rest is plain advice
 * about taking a picture and is worded as advice.
 */
const PORTAL_NOTES: Record<string, Pick<Guide, "title" | "heading" | "description" | "lead" | "sections">> = {
  upsc: {
    title: "UPSC photo, signature and document size",
    heading: "UPSC photo, signature and document size",
    description: "The size, format and pixel rules for the UPSC Online application, with a tool that makes your files meet them on your own phone.",
    lead: "These are the rules for each upload on the UPSC Online form. You can prepare all the files here in one go.",
    sections: [
      {
        heading: "Three signatures, not one",
        text: [
          "UPSC wants your signature three times, one below the other with a clear gap, in black ink on plain white paper without lines. All three go in a single picture, the right way up. Its instructions say that a signature file outside the specification leads to rejection.",
          "That is why this picture is close to square when most forms want a wide strip. Photograph the whole block from directly above, near a window, with the shadow of the phone off the page.",
        ],
      },
      {
        heading: "The photo",
        steps: [
          "Your face fills about three quarters of the picture, from the front, with both ears showing.",
          "The background is plain white, with no shadow on it or on your face.",
          "No dark glasses, no uniform, and no signature across the photo.",
          "You also take a live photo in the form, and the two are compared. Use a recent picture that looks like you today.",
        ],
      },
      {
        heading: "File names",
        text: ["UPSC asks for the picture to be saved as photo and the signature as signature. Files prepared here for UPSC are given those names."],
      },
      {
        heading: "Certificates",
        text: ["Each one is a single PDF with a smallest size as well as a largest. A one page letter saved from a computer can be too small. When that happens the file is padded up to the minimum, and you are told that it was."],
      },
    ],
  },
  ssc: {
    title: "SSC CGL signature size and format",
    heading: "SSC signature size and format",
    description: "What the SSC application accepts for your signature, and a tool that fits it on your own phone without uploading it anywhere.",
    lead: "SSC takes your photo live, inside the application. The signature is the one picture you have to prepare, and it has a narrow size window.",
    sections: [
      {
        heading: "Hitting a narrow window",
        text: [
          "A phone photo of a signature is usually a hundred times over the largest size, and one squeezed hard by a general compressor can end up under the smallest. This aims for the most detail that fits and checks the finished file against both ends.",
          "Crop close to the ink. Empty paper around it uses up the size you are allowed and leaves the signature small and faint.",
        ],
      },
      {
        heading: "Getting ready for the live photo",
        text: ["Stand in front of a plain light wall with the light on your face and not behind you. Take off caps, masks and dark glasses, and look straight at the camera."],
      },
    ],
  },
  neet: {
    title: "NEET UG photo, signature and thumb impression size",
    heading: "NEET photo, signature and thumb impression size",
    description: "The upload rules for NEET (UG): photo, signature, finger and thumb impressions and certificates, with a tool that makes your files meet them.",
    lead: "NEET asks for more pictures than most forms, and each has its own limit. Add them here one by one and they come out ready to upload.",
    sections: [
      {
        heading: "The photo",
        text: ["The bulletin asks for your face to fill about 80% of the picture, without a mask, with your ears showing, against a white background. If a studio gave you a large file, add that one and not a screenshot of it, because the screenshot has already lost detail."],
      },
      {
        heading: "Fingers and thumbs",
        text: [
          "This is one picture with the impressions of both hands. Press each finger lightly on white paper and lift it straight up. Rolling or pressing hard fills in the lines.",
          "Let the ink dry, then photograph the whole sheet from directly above.",
        ],
      },
      {
        heading: "Check everything before you submit",
        text: ["The bulletin says that the photo, the signature and the impressions cannot be corrected later. Open each finished file here and look at it at full size before you use it."],
      },
      {
        heading: "Certificates",
        text: ["Certificates go in as PDFs, with a smallest size as well as a largest. If yours is a photo, add it anyway. It is turned into a PDF for you."],
      },
    ],
  },
  jee: {
    title: "JEE Main photo and signature size",
    heading: "JEE Main photo and signature size",
    description: "The upload rules for the JEE Main application: photo, signature and class 10 certificate, with a tool that makes your files meet them.",
    lead: "Three uploads, each with a smallest and a largest size. Here is what each one has to be.",
    sections: [
      {
        heading: "The photo",
        text: ["The bulletin asks for a colour photo with your face filling about 80% of it, ears showing and no mask, against a white background. The form also takes a live photo, so be ready in good light when you fill it in."],
      },
      {
        heading: "The signature",
        text: ["Hold the phone sideways so the signature fills the frame, then crop to it here. If the paper looks grey, turn on the clean-up while you crop. It lifts the paper to white and leaves the ink alone."],
      },
      {
        heading: "The certificate",
        text: ["Your class 10 certificate or marksheet goes in as one PDF. If you have photos of both sides, join them into one file first and then add the result here."],
      },
    ],
  },
  ibps: {
    title: "IBPS photo, signature, thumb and declaration size",
    heading: "IBPS photo, signature, thumb and declaration size",
    description: "Pixel sizes and size limits for the IBPS PO application, with a tool that crops and fits all of them on your own phone.",
    lead: "IBPS names a pixel size for every picture as well as a size window. The frame you line each one up in here is already the right shape.",
    sections: [
      {
        heading: "The handwritten declaration",
        text: [
          "Copy the sentence printed in the notice, in English, in your own handwriting, with black ink on white paper. The notice says it must not be in capital letters, and that a declaration written by somebody else makes the application invalid.",
          "Write it across the paper and not down it. The picture is twice as wide as it is tall, so a tall block of writing ends up too small to read.",
        ],
      },
      {
        heading: "The left thumb impression",
        text: ["Use black or blue ink on white paper, and crop close so the print fills the square. If you do not have a left thumb, the notice allows the right one, then the fingers in order from the forefinger. Write on the paper which finger and which hand it is."],
      },
      {
        heading: "The signature and the photo",
        steps: [
          "Sign in black ink. A signature in capital letters is not accepted.",
          "The photo is in colour against a light background, white if you can, looking straight at the camera.",
          "No cap or dark glasses. Religious headwear is allowed if it does not cover your face.",
          "You take a live photo in the form as well.",
        ],
      },
      {
        heading: "Documents",
        text: ["The notice asks for documents as A4 PDFs. If yours are photos, use Photos to PDF here with A4 pages."],
      },
    ],
  },
  rrb: {
    title: "RRB signature size and format",
    heading: "RRB signature size and format",
    description: "What the railway recruitment (RRB) application accepts for your signature, with a tool that fits it on your own phone.",
    lead: "The railway form takes your photo live. The signature is the picture you prepare, and its largest size is an unusual one.",
    sections: [
      {
        heading: "Running handwriting only",
        text: ["Sign in joined, running handwriting. A signature in block or separate letters is rejected. Use the signature you normally use, since you will be signing again later on."],
      },
      {
        heading: "About the size",
        text: ["The largest size is just under a round figure, so a file made for another form can be over by a hair. Here the finished file is measured before you save it."],
      },
    ],
  },
};

const PORTAL_SLUGS: Record<string, string> = {
  upsc: "upsc-photo-signature-size",
  ssc: "ssc-signature-size",
  neet: "neet-photo-signature-size",
  jee: "jee-main-photo-signature-size",
  ibps: "ibps-photo-signature-size",
  rrb: "rrb-signature-size",
};

const portalGuides = PORTALS.flatMap((portal): Guide[] => {
  const notes = PORTAL_NOTES[portal.id];
  const slug = PORTAL_SLUGS[portal.id];
  if (!notes || !slug) return [];
  const action = portal.items.length === 1 ? `Prepare the ${portal.items[0].label.toLowerCase()}` : "Prepare these files";
  return [{ ...notes, slug, figure: portal.name, portal, start: { kind: "apply", portal: portal.id, action } }];
});

const jobGuides: readonly Guide[] = [
  {
    slug: "pdf-under-200-kb",
    title: `Make a PDF smaller than ${formatBytes(PDF_LIMIT)}`,
    heading: `Make a PDF smaller than ${formatBytes(PDF_LIMIT)}`,
    description: `Bring a scanned PDF under ${formatBytes(PDF_LIMIT)}, or any limit you name, on your own device. The finished file is measured before you save it.`,
    lead: "Name the limit your form gives and the file comes back under it, or you are told that it cannot and how close it got.",
    figure: formatBytes(PDF_LIMIT),
    start: { kind: "limit", mode: "upload", bytes: PDF_LIMIT, action: "Choose a PDF" },
    sections: [
      {
        heading: "Why a scan is so large",
        text: [
          "A scanning app stores each page as a photograph, often at a printer's resolution and in full colour. One page can be two megabytes. A PDF saved from a word processor holds letters and not pictures of letters, so it is usually under the limit already.",
          "So the way to make a scan small is to make those photographs smaller. This does it a step at a time and stops at the first one that fits, which leaves the page as sharp as the limit allows.",
        ],
      },
      {
        heading: "If it still will not fit",
        steps: [
          "Take out the pages the form did not ask for. A blank back page costs as much as a full one.",
          "Scan again in black and white. Most scanning apps have a setting called document or text.",
          "If the form takes several files, send the parts separately.",
        ],
      },
      {
        heading: "What happens to the words",
        text: ["The text in your PDF stays text, so it can still be searched and copied. Only when nothing else reaches the limit are pages turned into pictures, and you are told before you save."],
      },
    ],
  },
  {
    slug: "photo-under-50-kb",
    title: `Make a photo smaller than ${formatBytes(PHOTO_RULE.maxBytes)}`,
    heading: `Make a photo smaller than ${formatBytes(PHOTO_RULE.maxBytes)}`,
    description: `Fit a photo or signature between a smallest and a largest size, as a JPG, at exact pixels if you need them. Nothing is uploaded.`,
    lead: "Most forms want a JPG inside a size window, and many give the pixels as well. Set all of it once and use it for every photo.",
    figure: formatBytes(PHOTO_RULE.maxBytes),
    start: { kind: "rule", rule: PHOTO_RULE, action: "Choose a photo" },
    sections: [
      {
        heading: "Size, pixels and centimetres",
        text: [
          "The size in KB is how much room the file takes. The size in pixels is how many dots the picture has. A form can ask for either or both, and a file can pass one and fail the other.",
          "When a form gives centimetres, it nearly always gives pixels next to it. Use the pixels. Centimetres only mean something once a picture is printed.",
        ],
      },
      {
        heading: "Too small is refused too",
        text: ["Squeezing a photo far below the largest size makes it blotchy, and some forms refuse anything under a smallest size. This aims for the largest file that fits, so the photo stays as clear as the form allows. It never enlarges a photo, because that adds size without adding detail."],
      },
      {
        heading: "iPhone photos",
        text: ["iPhones save photos as HEIC, which most forms refuse. On an iPhone or a Mac they are turned into JPG here. Other browsers cannot open HEIC, so set the phone to save JPG: Settings, Camera, Formats, Most Compatible."],
      },
    ],
  },
  {
    slug: "send-files-over-email-limit",
    title: `Send files over the ${formatBytes(MAIL)} email limit`,
    heading: `Send files over the ${formatBytes(MAIL)} email limit`,
    description: "Fit a pile of documents into as few emails as possible, each one weighed the way a mail server weighs it.",
    lead: "Add everything at once. The files are made smaller where they need to be and sorted into the fewest emails that will all be delivered.",
    figure: formatBytes(MAIL),
    start: { kind: "limit", mode: "mail", bytes: MAIL, action: "Choose files" },
    sections: [
      {
        heading: "Why an attachment under the limit still bounces",
        text: [
          `Email was made for text, so attachments are rewritten as text on the way out, and that makes them about a third heavier. The limit applies to the heavier version. A ${formatBytes(MAIL)} limit has room for about ${formatBytes(rawAttachmentBudget(MAIL, 1))} of files.`,
          "This does that sum for you, counts the headers as well, and shows what each email will weigh when it is sent.",
        ],
      },
      {
        heading: "Separate files or a ZIP",
        text: [
          "Separate files are the safer choice. Many offices and government departments block ZIP files, often without telling either of you. Use one only when the person receiving it has asked.",
          "Never split a file into numbered pieces such as .001 and .002. Mail filters treat those as a sign of malware. When one document is too big for any email, it is divided by page here into PDFs that each open by themselves.",
        ],
      },
    ],
  },
  {
    slug: "join-pdf-and-photos",
    title: "Join PDFs and photos into one PDF",
    heading: "Join PDFs and photos into one PDF",
    description: "Put PDFs and photos in order and make one PDF of them, on your own device, then fit it under a size limit without choosing it again.",
    lead: "Marksheets in one app, an ID card in the camera roll, a letter as a PDF. Put them in order and they become one document.",
    figure: "3 to 1",
    start: { kind: "tool", tool: "merge", action: "Choose the files" },
    sections: [
      {
        heading: "How it works",
        steps: [
          "Choose PDFs and photos together, in any order.",
          "Drag them into the order you want. On a phone, hold one and slide it. The arrows do the same job.",
          "Join them. Each photo becomes a page of its own, and each PDF keeps all of its pages.",
        ],
      },
      {
        heading: "When the result is too big",
        text: ["Joining adds the sizes together, so the result is often over the limit of the form it was for. Press “Fit it under a limit” on the finished file and carry on from there. There is nothing to choose again."],
      },
      {
        heading: "Files that cannot be joined",
        text: ["A PDF with a password has to be unlocked first. A damaged file is left out, and the finished page names it, so a document is never missing without you knowing."],
      },
    ],
  },
  {
    slug: "photos-to-pdf",
    title: "Turn photos into a PDF",
    heading: "Turn photos into a PDF",
    description: "Make one PDF from photos of a document, one photo to a page, without uploading them.",
    lead: "For a form that takes only PDF when all you have is photographs of the paper.",
    figure: "JPG to PDF",
    start: { kind: "tool", tool: "from-images", action: "Choose photos" },
    sections: [
      {
        heading: "Better photos of paper",
        steps: [
          "Lay the page flat near a window and hold the phone level above it.",
          "Fill the frame with the page. Desk around the edges costs size and tells nobody anything.",
          "Tap the text to focus, and check that you can read the smallest line before moving on.",
        ],
      },
      {
        heading: "Page size",
        text: ["Pages can be A4 with a margin, which prints properly, or exactly the shape of each photo, which wastes no space on a screen."],
      },
      {
        heading: "Before you upload it",
        text: [
          "Photos from a phone are large, so ten of them make a PDF of thirty megabytes or more. Press “Fit it under a limit” on the finished PDF and give the figure from your form.",
          "Check the order too. Photos chosen from a gallery do not always arrive in the order they were taken, and you can move them before the PDF is made.",
        ],
      },
    ],
  },
  {
    slug: "arrange-pdf-pages",
    title: "Reorder, turn or remove PDF pages",
    heading: "Reorder, turn or remove PDF pages",
    description: "See every page of a PDF, move them, turn the sideways ones and remove what is not needed. Works on a phone, and nothing is uploaded.",
    lead: "Every page is drawn so you can see what you are moving, and nothing changes in the original.",
    figure: "1, 3, 2",
    start: { kind: "tool", tool: "organise", action: "Choose a PDF" },
    sections: [
      {
        heading: "On a phone",
        text: ["Hold a page and slide it to a new place. Or tap it, and use the buttons that appear to move it one step, turn it, or remove it. Removing can be undone."],
      },
      {
        heading: "When you only need a few pages",
        text: ["Keep some pages is quicker for a long document. Type the pages you want, such as 2-4, 9, and they are read back to you before anything is made."],
      },
      {
        heading: "What stays and what goes",
        text: [
          "Words stay as words, and pictures keep their quality, because pages are moved whole and never redrawn. Bookmarks and a clickable contents list are left behind, since they would point at the wrong pages.",
          "You get a new file. The one you started with is not changed, so there is always a way back.",
        ],
      },
    ],
  },
  {
    slug: "pdf-to-word",
    title: "PDF to Word, without uploading it",
    heading: "PDF to Word, without uploading it",
    description: "Get the text of a PDF as a Word draft you can edit. It is made on your own device, and a scan is called a scan.",
    lead: "You get the words, in paragraphs, with headings where the size of the type shows them. It is a draft to edit, not a copy of the layout.",
    figure: "PDF to Word",
    start: { kind: "tool", tool: "to-word", action: "Choose a PDF" },
    sections: [
      {
        heading: "What comes across, and what does not",
        text: [
          "A PDF stores letters at positions on a page. It has no idea what a paragraph or a table is, so those have to be worked out from the gaps. Paragraphs, headings and page breaks come across well.",
          "Tables arrive as lines of text. Pictures, columns, stamps and signatures are left behind. If the layout matters more than the words, ask whoever made the document for the original.",
        ],
      },
      {
        heading: "If it says the PDF is a scan",
        text: ["Then the pages are photographs and there are no letters in the file to take. Reading them needs text recognition, which this does not do. You are told that, and not handed an empty document."],
      },
    ],
  },
  {
    slug: "pdf-password",
    title: "Add or remove a PDF password",
    heading: "Add or remove a PDF password",
    description: "Lock a PDF with a password, or make an unlocked copy of one you can already open, on your own device.",
    lead: "Lock a document before you send it, or unlock one so that a form will take it.",
    figure: "Locked",
    start: { kind: "tool", tool: "protect", action: "Choose a PDF to lock" },
    sections: [
      {
        heading: "Locking",
        text: [
          "The file is encrypted with AES-256, and nobody can open it without the password. That includes you and us: the password is never stored or sent, so there is nothing to recover it from.",
          "Send the password some other way than the file. In the same email, it protects nothing.",
        ],
      },
      {
        heading: "Unlocking",
        text: [
          "Bank statements, e-Aadhaar and payslips usually arrive locked, and most forms refuse them that way. Open Remove a password under Tools, type the password you were given, and save a copy without one.",
          "The email a statement came with normally says what the password is made of. For e-Aadhaar it is the first four letters of your name in capitals, then your year of birth. This does not guess or break passwords.",
        ],
      },
    ],
  },
];

export const GUIDES: readonly Guide[] = [...portalGuides, ...jobGuides];
export const PORTAL_GUIDES: readonly Guide[] = portalGuides;
export const JOB_GUIDES: readonly Guide[] = jobGuides;
export const guideBySlug = (slug: string): Guide | undefined => GUIDES.find((guide) => guide.slug === slug);
