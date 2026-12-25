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

Milestone 2's engine, then the redesign (screens for milestones 2 and 3 are built once, in the new design).

## Done

**Milestone 1.** All twelve defects are fixed. Each has a test that was seen failing on the old code:
`test:regressions` (engine, paperwork) and `test:recovery` (cancel, dead worker, page weight, CSP, 404).
CI is in `.github/workflows/ci.yml`. Opening the page costs 194 KB of script, down from about 459 KB.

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
| `lib/company.ts` empty stops a Cloudflare build | The brief asks for it. **The next deploy fails until the owner fills it in** |
| Server build goes to `.next-server` | The two builds used to overwrite each other |
| Browser tests drive the page through one helper file | A redesign changes the helper and not what is proved |

## Only the owner can supply

- `lib/company.ts`: legal name, address, jurisdiction, support email.

## Environment notes

- Shell network: npm, GitHub and Google APIs are reachable. Paddle and Cloudflare are not. The exam portals were
  added to the owner's "Ram-aura" cloud environment with their approval, for reading the notices.
- `test:browser` needs `build:server`. `test:static` and `test:recovery` need `build:static`.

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
