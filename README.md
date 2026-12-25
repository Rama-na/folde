# ReadyPDF

**You name a limit, and every file you get back is measured to be inside it.**

For two groups of people:

- **Somebody filling in a form** that refuses anything over 200 KB, or wants a photo of exactly
  200 × 230 pixels between 20 and 50 KB, and does not say what was wrong. The rules of UPSC, SSC,
  NEET, JEE Main, IBPS and RRB are built in, each with the notice it came from.
- **Somebody emailing a pile of documents** to a mail system that stops at 5 MB.

Everything happens in the browser. There is no account and nothing is uploaded. It works with
no connection once it has been opened, and it can be installed.

Alongside that: join, arrange, turn, remove and take out pages, photos to PDF and back, PDF to a
Word draft, and passwords on and off. Those are a list one tap away. The limit is the front door.

Optional, and absent unless configured: sending the finished emails from your own Gmail, a log of
what was sent, encrypted links, and paid plans.

## The two things that make it work

**A "5 MB limit" is not 5 MB of files.** Mail servers measure the encoded message, which is about
37% larger than what is attached. A 5 MB limit holds about 3.5 MB of files. Tools that aim for the
number on the sign make a "4.7 MB" email that weighs 6.4 MB and bounces. `lib/bytes.ts` counts
what the server counts.

**Split archives do not arrive.** `.zip.001` and `.zip.002` look like malware to a mail filter,
and many government systems refuse `.zip` altogether. Every file made here opens on its own.

## What it takes

PDFs, JPEGs and PNGs — detected from the bytes, not the extension, because phones and
scanner apps routinely write a file whose name does not match it. Images come back as
JPEG (what portals specify) with their name changed to match, never upscaled, and
never shrunk below a pixel floor — a photo that hits 50 KB and is rejected for being
under 200x230 has solved nothing.

HEIC works in Safari, so it works on an iPhone. Other browsers cannot open it, and there
the screen says which phone setting avoids it. Every decoder that could be shipped is LGPL.

## How the shrinking works

A ladder, climbed no further than the target requires:

| Rung | What it does | Cost |
|---|---|---|
| `passthrough` | Already under target — original bytes, untouched | none |
| `lossless` | Object streams, dead objects, metadata | nothing visible |
| `downsample` | Re-encodes embedded JPEGs; text and vectors untouched | some image detail |
| `rasterize` | Renders pages to images | selectable text, permanently |

A search along a single effort curve finds the gentlest setting that still fits.
**Every candidate is really encoded and really measured** — the ladder never reports
a size it has not verified, and when it cannot reach a target it says so in a
sentence rather than returning something too big.

Rung 2 does the real work: a 300 DPI scan reaches the 200 KB portal limit at 96%
smaller with its text still selectable. Images in filters other than JPEG are skipped
rather than risked — a `/Decode` array or a CMYK JPEG would come back inverted, and a
larger file beats a negative of someone's Aadhaar card.

### When the ladder runs out

Some documents do not fit in one message however hard you compress them — a long
scanned statement, a property deed. For email, and only for email, such a PDF is
divided by page into whole PDFs that each fit, each measured, each opening on its
own (`modules/split`). The names say which pages they hold.

There is no page-picking interface and there must not be one. Choosing ranges is a
PDF tool; this is the last rung of a delivery ladder, and it runs on its own or not
at all. A portal form asking for one document is never handed three — there it
refuses honestly instead.

## Layout

```
app/            pages: the app, one guide per form, legal pages, and the pages for links and paying
components/     screens and parts. They decide nothing
modules/
  shrink/       the ladder, and the search for the gentlest setting that fits
  prepare/      several rules at once: size, minimum size, pixels, format. Returns a receipt
  pack/         putting files into emails
  split/        dividing a PDF that cannot travel alone
  tools/        join, arrange, take out, convert, lock
  pdf/          shared PDF work: copying pages safely, signatures, pictures
  mail/         writing an email and sending it through Gmail
  links/        encrypting a file for a link
  deliver/      saving, ZIP, the phone's share menu
lib/            limits, form rules, the brand name, and the state behind the screens
workers/        the three background workers
api/            the optional server: sign-in, plans, the sent log, links
scripts/        tests and build steps
```

`lib/presets.ts` is the only place a size limit or a form's rule is written down.
[ARCHITECTURE.md](ARCHITECTURE.md) says how it fits together and [DESIGN.md](DESIGN.md) why it
looks the way it does.

## Running it

```sh
npm install
npm run dev
```

Deploying is in [DEPLOY.md](DEPLOY.md). The free product is a folder of files and needs no
settings except who operates it.

## Tests

`tsx` scripts. No jest, no vitest.

```sh
npm test                 # the engine: sizes, packing, pictures, PDFs, tools, email, encryption
npm run build:static
npm run test:static      # 26 journeys in Chromium against the static build
npm run test:recovery    # cancelling, a worker dying, the content policy, page weight
npm run test:offline     # no connection, and sharing in from another app
npm run build:server
npm run test:browser     # the same 26 journeys against the server build
npm run test:all         # everything above

(cd api && npm install && npm test)   # the server, in a local Cloudflare
npm run build:connected
npm run test:connected   # sending, signing in, links and teams, against stand-ins for Google and Razorpay
```

The browser tests are not extra. The Node suite says nothing about the browser's picture
encoder, the workers or pdf.js, and all three have had bugs that Node called fine.

The case that started the project is one of the journeys: 42 mixed files, 40 MB, on a phone. It
comes out at 10.4 MB in three emails.

### What a search costs

Both searches are bounded. The last rung has a budget of page drawings (`MAX_PAGE_RENDERS`), and
the one before it a budget of megapixels (`MAX_REENCODE_MEGAPIXELS`). The next guess is worked
out from sizes already measured, which takes two tries on a long scan where halving took six.

## Licensing note

This project uses permissively licensed libraries only: `@cantoo/pdf-lib` (MIT),
`pdfjs-dist` (Apache-2.0), `fflate` (MIT), `docx` (MIT), `sharp` (Apache-2.0, tests only) and
`@phosphor-icons/react` (MIT) on the site, and `hono` (MIT) and `better-auth` (MIT) in the API.
The typeface is Archivo, under the SIL Open Font Licence.

**`pdf-lib` itself has not shipped since May 2022.** Everything here depended on it,
which is a four-year-dormant library holding up the part of the product that opens
people's documents. `@cantoo/pdf-lib` is the actively maintained fork, same API, same
MIT licence, and it brings three things this codebase actually wants: AES-256
encryption and decryption (so a PDF can be locked or unlocked), recovery of PDFs with
a truncated trailer instead of failing hard, and `extractContents()` for pulling
text, images and approximate vector graphics out of a page. The swap was one line per
import and the whole suite passed unchanged.

**Ghostscript and MuPDF are AGPL.** Both compress PDFs very well and both are
tempting. Shipping either as browser WASM is distribution, and running either
server-side as a service triggers AGPL source obligations. Do not add either, in any
form, without a decision to buy a commercial licence from Artifex.

## PDF to Word

It makes a draft of the text, with headings, paragraphs and simple lists, and says so before it
starts. It does not copy the layout. Nothing with a permissive licence does that in a browser, and
LibreOffice as a download is 78 MB. A scan has no text in it, and the tool says that too instead
of handing back an empty file.

## Not here

A text editor for PDFs, annotation, legally binding signatures, reading text out of scans,
native apps, other languages, and anything with a tracker in it.
