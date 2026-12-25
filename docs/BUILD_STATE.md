# Build state

Working log for `docs/BRIEF.md`. Reread both after any context compaction.

Branch: `revamp/complete-product`, cut from `claude/practical-allen-7r7bss` at 75d29ff.
**Never push to `claude/practical-allen-7r7bss` or `main`: Cloudflare Workers Builds deploys the former on push.**

## Now

Milestone 1.

## Done

(nothing yet)

## Decisions

| Decision | Why |
|---|---|

## Only the owner can supply

(collected as they come up)

## Environment notes

- Shell network: npm, GitHub, Google APIs reachable. Exam portals, Paddle, Cloudflare are not (403 from the proxy).
- `test:browser` needs `build:server`; `test:static` needs `build:static`. They overwrite each other's `.next`.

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
