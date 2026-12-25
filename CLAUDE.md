# ReadyPDF — engineering rules

## What this is

ReadyPDF has one job: **you name a size limit, ReadyPDF guarantees the files land under it.**

Two shapes of the same job:

- **Portal uploads** — a government or institutional form that rejects anything over
  200 KB. One file, a hard cap, and a rejection with no useful error message. Photos
  count: the same forms want a passport photograph at 50-100 KB and a signature at 20.
- **Email attachments** — a pile of documents that has to reach someone whose mail
  system caps attachments at 5 MB.

There are tools alongside it: join, arrange, take out pages, photos and PDFs in both
directions, PDF to Word, passwords. The difference between this and a general PDF tools
site is structural rather than a matter of taste.

**The limit is the front door.** The first screen is the limit and a button for choosing
files. Once there are files, `modules/tools/offer.ts` returns only the tools that apply to
them, as a list under the limit. Six PDFs can be joined; one page cannot be split. If a
change would put a tool above the limit, or turn that list into a grid of tiles, it does
not belong here.

**Somebody who came for a tool finds it in one tap.** The Tools tab is one short grouped
list, and choosing from it opens the file picker straight away. It is a list of what works.
It never grows a "coming soon".

Still not here, and not by accident: a text editor, annotation, binding signatures, OCR.

Read `DESIGN.md` before changing a screen and `ARCHITECTURE.md` before adding a connection.

## Correctness rules

These are the product. Breaking one is a bug even if the UI looks fine.

- **Never compress a file that already meets the target.** Emit the original bytes
  untouched. Re-encoding a 40 KB file to hit a 200 KB cap destroys quality for nothing.
  One exception: where and when a photo was taken, and on what, is cut out of the file. The
  picture itself is copied byte for byte.
- **Never report an estimated output size.** Measure the real bytes of the real output
  and assert `≤ target` before showing a number. Estimates are how users discover at
  the portal that the file was never small enough.
- **Never fail silently.** If the target cannot be met even at the bottom rung, say so
  and show the closest achievable size. Guessing is worse than refusing.
- **Mail targets are budgeted after base64 inflation, not at the nominal cap.** Mail
  servers measure the encoded MIME message: a 5 MB cap is ~3.6 MB of actual files.
  Use `lib/bytes.ts`; never compare raw file sizes against a mail cap directly.
- **Never produce split-volume archives.** No `.zip.001` / `.zip.002`. Sequential split
  archives are a malware-delivery signature and get quarantined by Gmail's outbound
  filter and most corporate inbound filters. Every output ReadyPDF produces opens on its own.
- **Dividing a document is a delivery move, not a feature.** A PDF that cannot be sent
  even alone once the ladder has run out is divided by page into whole PDFs that each
  fit — automatically, measured, and only for mail. This is separate from the "take out
  some pages" tool, which a person drives on purpose; the automatic one has no
  page-picking UI and must not grow one, and it never runs for a portal upload, where a
  form asking for one document is not helped by three. See `modules/split`.
- **Every tool returns a measured result or a sentence.** Never a throw for something
  the user did, never a size that was not taken from the bytes being handed back, and
  never a file silently dropped from a merge — anything unusable is named. See
  `modules/tools/types.ts`.
- **Prefer loose attachments over ZIP.** Many government and enterprise mail systems
  block `.zip` outright. ZIP is opt-in, never the default.
- **Climb the compression ladder no further than needed.** Rasterizing a PDF destroys
  text selection and searchability; it is a last resort and requires an explicit,
  visible warning — never applied silently.
- **Dispatch on the file's bytes, not its name.** Phones and scanner apps routinely
  write a file whose extension does not match it. Use `detectType` in
  `lib/file-type.ts`; sending a photograph to the PDF parser tells its owner their
  file is damaged when it is perfectly fine.
- **A form's rule needs an official source.** `PORTALS` in `lib/presets.ts` carries the notice
  and the date it was read. No notice, no rule.
- **An email with no answer is neither sent nor failed.** It is *Not certain*, and it is never
  sent again until a person has looked. Never retry one automatically. See
  `modules/mail/gmail.ts` for how a browser can send one twice by itself.
- **Images always come out as JPEG, and their name changes to match.** Portals
  specify JPEG. A converted file that kept `.png` gets rejected at the upload form.
- **Never upscale an image, and never cross the pixel floor.** A form that caps a
  photo at 50 KB usually also rejects anything under 200x230, so a file that hits the
  byte target and is too small to accept has solved nothing. See `MIN_LONG_EDGE_PX`.
- **One bad file must not cost the rest.** The worker catches per file and carries on;
  a fault in file 3 silently truncating the other 39 is the same class of bug as a
  missed limit.

## Privacy

- Everything runs on the device. Documents leave it in two cases, each chosen by the person:
  an email sent through their own Gmail, which goes from the browser straight to Google, and a
  link, which is encrypted on the device first and whose key we never receive.
- **Never upload document contents without the UI saying so, in that moment.** Not in a
  privacy policy: on the screen, before it happens.
- The API never receives a file name, a recipient, a subject or readable content. There is no
  column for them, and none may be added.
- What a build is not configured for does not exist in it: no control, no page, and no
  permission in the content policy (`lib/services.ts`). The free tool must work with the API
  down.
- No analytics, trackers or error-reporting services.
- No account is needed for anything that runs on the device.

## Architecture

- TypeScript strict. No `any` in `modules/`.
- Business logic lives in `modules/`, never in components. Components are
  presentational; if a component computes a size, that belongs in a module.
- Heavy processing goes in a Web Worker (`workers/`). The main thread must stay
  responsive with 40+ files queued.
- `lib/presets.ts` is the single source of truth for every size target. Do not hardcode
  a byte number anywhere else.
- `api/` is a separate deployment with its own packages. The site may not import from it, and
  has to build without its packages installed.
- The main thread must not import `@/modules/tools` or `@/modules/prepare/index.ts`. They pull
  the PDF library into the first load, and `test:recovery` measures that.
- `lib/brand.ts` holds the product name. Do not type "ReadyPDF" into copy.
- Licensing: this project uses **permissively licensed** libraries only
  (`@cantoo/pdf-lib` MIT, `pdfjs-dist` Apache-2.0, `fflate` MIT, `docx` MIT, `sharp` Apache-2.0).
  LGPL is not permissive, which is why there is no HEIC decoder.
  Ghostscript and MuPDF are AGPL — do not add either, in any form including WASM,
  without an explicit decision from the owner to buy a commercial licence from
  Artifex. MPL-2.0 (LibreOffice and its WASM builds) is file-level copyleft rather
  than AGPL and would be acceptable in principle — but see the note in README about
  why it is not acceptable in a browser.
- **Use `@cantoo/pdf-lib`, never `pdf-lib`.** Upstream has not shipped since May 2022.
  The fork is API-compatible and adds encryption, truncated-file recovery and
  `extractContents()`.

## Testing

- Tests are `tsx` scripts under `scripts/test-*.ts`, wired to npm scripts. Do not
  introduce jest or vitest — this matches the sibling Thinnai repo.
- Every operation in `modules/shrink`, `modules/pack`, `modules/split` and
  `modules/tools` has a test. The tool tests are about not losing things: they reload
  the output and count what is really in it, because a merge that drops a document
  produces a plausible file that is wrong.
- The shrink tests run the committed fixture corpus in `tests/fixtures/` against every
  preset, and assert the target was met or honestly refused.
- Browser journeys are in `scripts/journeys.ts` and drive the page through `scripts/drive.ts`. A
  redesign changes the driver, not what is proved.
- Sending, signing in, links and paying are tested against stand-ins (`scripts/fake-services.ts`,
  `api/test/fake.ts`). Say so when reporting on them.

## Quality

- No placeholder buttons. No demo-only functionality. No hardcoded sample documents.
- Handle large files, mobile browsers, cancellation, and failure — a phone running out
  of memory on file 38 of 42 is a normal case, not an edge case.
- **Every visible control is at least 44px tall.** Enforced by the pile scenario in
  `test:browser`, because it found 43 that were not.
- Nothing is persisted except the theme and the last limit. A job in flight arms a `beforeunload` warning; that is the
  whole mitigation, and it is deliberate — browser storage on a shared or family
  device is the wrong place for someone's Aadhaar.
- Always show a real file size before download.
