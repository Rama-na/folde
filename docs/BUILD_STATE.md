# Build state

Working log for `docs/BRIEF.md` and `docs/BRIEF-REDESIGN.md`. Reread all three after any context compaction.

Branch: `revamp/complete-product`, cut from `claude/practical-allen-7r7bss` at 75d29ff.
**Never push to `claude/practical-allen-7r7bss` or `main`: Cloudflare Workers Builds deploys the former on push.**

## How the two briefs fit together

The redesign brief is newer and replaces the redesign section of the first. It also comes forward: the new
design is built before more screens are added, so nothing is designed twice. Where they pull apart:

- **Recent documents** are this visit's documents, held in memory. Nothing from a document goes into browser
  storage. The device remembers the theme and the last limit, and nothing else.
- **Finding a tool:** fitting a limit leads. A short grouped list sits one tap away, and picking a tool opens
  the file picker straight away.
- **PDF editing** means pages: reorder, rotate, remove, extract, merge. There is no text editor.

## Now

Everything in the four milestones is built, and both critique rounds have been acted on. What is left is the list
only the owner can supply, below.

## Done

**Milestone 1.** All twelve defects are fixed. Each has a test that was seen failing on the old code:
`test:regressions` (engine, paperwork) and `test:recovery` (cancel, dead worker, page weight, CSP, 404).
CI is in `.github/workflows/ci.yml`.

**Milestone 2.** Form rules with sources, several rules at once, photo and signature preparation, receipts.

**Milestone 3.** Results feed other tools, changing one's mind, undo, compare, joining photos with PDFs, PDF to
Word, offline, installing, sharing in, a page for each form.

**Milestone 4.** Sending through Gmail, the API, the sent log, plans, teams, encrypted links, legal pages. All of it
against stand-ins for Google, Razorpay and Resend. Not built: Resend as a way to send documents, which the brief
calls optional and last.

**Redesign.** Every screen. DESIGN.md is new. Two rounds of outside critique, from phone screenshots, acted on.

## Decisions

| Decision | Why |
|---|---|
| Cancelling ends the worker instead of messaging it | A worker inside a large picture cannot hear a message until it has finished |
| Cancel keeps nothing; a crash keeps what finished | Cancel means "forget it". After a crash the finished files are real and the rest are named |
| `assemble` edits in place when every page is kept | Keeps forms, bookmarks, attachments and tags without having to copy them |
| Making a signed PDF smaller retires its signature and says so | It is invalid either way. Leaving it makes readers show an alarm |
| Photo details (place, time, make) are cut out of untouched photos | The pixels are copied byte for byte. This is the one exception to "hand back the original bytes" |
| Pictures with unusual colour handling are left alone | Re-encoding them can hand back a negative. The page is drawn instead, with the warning |
| CSP: `_headers` for the site, a per-page meta tag with hashes for scripts | A static export cannot send a nonce |
| `lib/company.ts` empty stops a Cloudflare build | The brief asks for it. Filled in by the owner on 25 December |
| Server build goes to `.next-server` | The two builds used to overwrite each other |
| Browser tests drive the page through one helper file | A redesign changes the helper and not what is proved |
| No HEIC decoder | Every browser one is libheif and libde265, which are LGPL. Safari opens HEIC by itself. Elsewhere the screen says which phone setting avoids it |
| Shared files wait in the service worker's memory | Writing them down would put documents in browser storage. If Android stops the worker first, the page asks again |
| Gmail gets each email straight from the browser | ARCHITECTURE.md used to plan a stop in R2. This way we never hold a document |
| Emails are streamed to Gmail | Chrome repeats a whole request when a reused connection drops, and the recipient gets two. A stream cannot be repeated |
| An email with no answer is "Not certain" | Calling it failed invites a second copy. Calling it sent may be untrue |
| 7 MB for each email sent through Gmail | The ordinary address accepts more, but the ceiling has not been measured with a real account |
| Email allowance is fair use, not a lock | Sending runs on the person's device. Links are enforced by the server |
| Free accounts get Solo's allowance while billing is off | So the owner can use sending before selling it. **Do not announce sign-in before plans are on** |
| Prices: Solo ₹99, Team ₹499 a month | The owner confirmed that their known customer pays 99 rupees, not dollars. ₹499 for five people is my proposal. Change `lib/plans.ts` and the Razorpay plans together |
| Razorpay and not Paddle | The owner chose it. Paddle's fixed fee is about half of ₹99. The cost is that tax on each sale is the owner's to handle |
| Moving up a plan is a new subscription at full price that day; moving down waits for the end | Razorpay cannot change a plan paid by UPI. The screen says so before the press |
| Subscriptions run for 60 months | Razorpay wants a number of payments. The terms say five years |
| Sign-in codes: 12 a minute for each network address | Phone networks put many people behind one. A code allows five guesses |
| A file made to fit a form is called `name-under-200KB.pdf` | The refused one is in the same folder, and picking it again is a second rejection. A file that already fitted keeps its name, as does one whose name the form sets, and so do email attachments |
| Writing is kept whole, with white round it | Trimming a signature to a form's shape cut its ends off |
| Saving is the big button when sending costs money | A paid step where the free one usually is feels like a trap |
| The price is on the screen before the sign-in | Finding out after making an account feels like a trick |

## Only the owner can supply

In order. DEPLOY.md has the steps.

1. Read the legal pages, now that they name BLANCHIC. The address has no door number, street or PIN code; Razorpay may ask for the full one.
2. The SSC and RRB notices opened once, against the table below. They could only be read as quoted by a search engine.
3. A legal read of `app/legal/`.
4. A domain, after a trade mark check.
5. A Google client, then verification for `gmail.send`. The slowest step.
6. D1, R2 and the API's secrets. A Resend key for sign-in codes.
7. A Razorpay account with Subscriptions, UPI switched on for them, two plans and a webhook. An accountant's word on GST.
8. One real email sent through Gmail, and one purchase, move up and cancellation in Razorpay's test mode.

## Environment notes

- Shell network: npm, GitHub and Google APIs are reachable. Cloudflare is not. `razorpay.com` was added to the same environment, for its documentation. The exam portals were
  added to the owner's "Ram-aura" cloud environment with their approval, for reading the notices.
- `test:browser` needs `build:server`. `test:static`, `test:recovery` and `test:offline` need `build:static`.
  `test:connected` needs `build:connected` and `npm run bundle` in `api/`.

## Portal rules, as read on 2026-12-25

`document` = I opened the official PDF and read the clause. `excerpt` = the official PDF's text via a search
restricted to the official domain; the site refuses connections from here (ssc.gov.in, rrbcdg.gov.in reset the
connection). The owner should open those two once.

| Portal | Item | Rule | Source | Evidence |
|---|---|---|---|---|
| UPSC | photo | JPG 20-200 KB | upsconline.nic.in instruction-photo-signature-upload-upsc.pdf p2, 4 (PDF dated 2026-02-04); CAPF 08/2026 notice p15 | document |
| UPSC | signature | JPG 20-100 KB, 350-500 px, three signatures one below the other | same, p5 | document |
| UPSC | photo ID | JPG 20-200 KB | Instructions for uploading documents (2025-07-31) p1 | document |
| UPSC | certificates | PDF 50-300 KB | same | document |
| UPSC | (conflict) | Geo-Scientist 01/2026 notice p34 says up to 300 KB for photo and signature; it was written 2025-09-03, before the current sheet. 20-200 / 20-100 satisfies both. | | document |
| IBPS PO/MT-XVI, SPL-XVI | photo | JPG 200x230 preferred, 20-50 KB (plus a live photo) | Detailed notification 2026-06-30 p39 | document |
| IBPS | signature | JPG 140x60 preferred, 10-20 KB | p40 | document |
| IBPS | left thumb | JPG 240x240, 20-50 KB | p40 | document |
| IBPS | declaration | JPG 800x400, 50-100 KB | p41 | document |
| IBPS | documents | PDF up to 500 KB | p41 | document |
| NTA NEET UG 2026 | photo | JPG 10-200 KB | bulletin p21 (2026-02-08) | document |
| NTA NEET | signature | JPG 10-100 KB | p21 | document |
| NTA NEET | finger and thumb impressions | JPG 10-200 KB | p21 | document |
| NTA NEET | certificates | PDF 50-300 KB | p21 | document |
| NTA JEE Main 2027 | photo | JPG 10-200 KB (plus live photo) | bulletin p9 (2026-10-24) | document |
| NTA JEE | signature | JPG 10-100 KB | p9 | document |
| NTA JEE | class 10 certificate | PDF 50-300 KB | p9 | document |
| SSC (CGL 2026) | signature | JPEG 10-20 KB, about 6.0 x 2.0 cm | Notice_of_adv_cgl_2026.pdf (2026-05-21) | excerpt |
| SSC | photo | captured live in the form; nothing to upload | notice_16092026.pdf | excerpt |
| RRB (CEN 01/2026 ALP) | signature | JPG 30-49 KB, min 140x60 px, running handwriting | 012026ALP-CEN.pdf | excerpt |
| RRB | photo | captured live | same | excerpt |
| RRB | SC/ST certificate | left out: only a 2025 FAQ gives a figure (400 KB) | | not confirmed |
