# Finish ReadyPDF

Take ReadyPDF from a strong engine with a thin product around it to something a stranger can rely on with a deadline in twenty minutes, and a business can pay for. That means fixing the defects below, redesigning the whole interface, and building every feature the repo currently only describes.

The product has one promise: **you name a limit, and every file you get back is measured to be inside it.** Two groups of people need it: applicants uploading documents, photos and signatures to Indian exam and government portals, mostly on mid-range Android phones; and people emailing a pile of documents through a mail server that bounces large messages.

## How to work

- Start from `claude/practical-allen-7r7bss`, which is ahead of `main`. Work on a new branch, `revamp/complete-product`.
- Read `CLAUDE.md`, `ARCHITECTURE.md` and `DESIGN.md` first. Their correctness and privacy rules hold unless this brief changes one by name. Where this brief changes a rule, update the document in the same commit.
- The engine in `modules/` is good and well tested. Extend it; don't rewrite it.
- Keep `docs/BUILD_STATE.md` current: what is done, what is next, decisions made and why. After any context compaction, reread this brief and that file before continuing.
- Work through the milestones in order, committing working increments. When you start a milestone, tell me in a sentence or two what you're about to do. Then keep going without waiting for me.
- Make ordinary product, design and library choices yourself and record them. Missing credentials are not a reason to stop: build against the interface, test with a local fake, and list what I must supply.
- Stop and ask only before deploying, pushing to `main`, spending money, creating external accounts, or deleting something you didn't create.
- While working, run the tests for what you changed. Run the full suite once at the end of each milestone. Don't rerun what already passed on unchanged code.

## Defects already confirmed

I had this branch built and driven in Chromium. Reproduce each one with a failing test, then fix it.

1. **A cancelled job is presented as a finished one.** Cancelling a 42-file run partway showed "Step 3 of 3 · Done, 20 files, 1 email to send", with no mention of the 22 missing files. `app/page.tsx` treats "not running, with some outcomes" as finished. Someone could send an incomplete application. Cancelling should return to the limit step with the files still loaded, or show an unmistakably partial result that names what is missing.
2. **A dead worker spins forever.** Neither job hook listens for the worker's `error` or `messageerror` events. When the worker crashes, the screen stays on "0 of 1 done". Say what happened, keep finished results, and offer to retry the rest with a fresh worker.
3. **Photos can come out sideways.** `imagesToPdf` ignores EXIF orientation: an 800x400 photo tagged orientation 6 becomes an unrotated 800x400 page.
4. **Form fields are lost.** Reordering a PDF with 2 form fields leaves 0; merging two such files leaves 0 of 4. Extracting and dividing use the same page copying. Keep the fields, or flatten them so the filled-in values stay visible, and tell the user which happened. Check bookmarks too.
5. **Photo compression gives up early.** The scale bottoms out at 20%, so a large photo stopped at 806x605 and was refused as "too small for most forms". The real floor, `MIN_LONG_EDGE_PX`, is 400.
6. **A portal can receive the wrong format.** A PNG already under the limit is returned as PNG, though these portals ask for JPEG.
7. **Untouched photos keep their EXIF data**, which can include GPS location. Strip metadata losslessly without re-encoding the image, and preserve the orientation. This is a deliberate exception to "emit the original bytes untouched": the pixels stay untouched.
8. **Non-JPEG images inside PDFs are skipped.** The 2.9 MB `flate-image.pdf` fixture gains nothing from the text-preserving rungs, so the only route left turns its pages into pictures. Handle the common safe cases (8-bit DeviceRGB and DeviceGray Flate images, respecting soft masks). Keep skipping anything whose colours can't be guaranteed.
9. **The home page loads about 459 KB of JavaScript**, because `analyse()` pulls the PDF library onto the main thread. Move analysis into a worker and load tools on demand. Aim for under 200 KB of first-load JS.
10. **The build fails without access to Google Fonts.** Bundle the fonts in the repo.
11. **Dependencies have known vulnerabilities**, including a critical advisory against the installed `next` and a high one against `sharp`. Upgrade, and remove the unused `pdf-lib`.
12. **The docs and copy contradict reality.** The landing page says the 42-file test runs on every change, but there is no CI. `DEPLOY.md` says the Worker is named `readypdf`; `wrangler.jsonc` says `folde`. `.env.example` still says Snug. The legal pages contain bracketed blanks and "Before this goes live" notices. The Dockerfile builds the static target and then copies standalone output.

## Milestone 1: make it trustworthy

Fix everything above. Add GitHub Actions running typecheck, the Node suites, both builds and the browser suites, so the landing page's claim becomes true. Add an error boundary, a real 404 page, and security headers through Cloudflare's `_headers` file, with a CSP that still allows the workers.

## Milestone 2: finish the portal job

This is the biggest gap in the product. Portals don't only set a maximum. They set a **minimum and maximum size, pixel dimensions, and a format**, and a photo, a signature and a document each have their own rules. The app offers only five maximum sizes.

- **Requirement profiles.** Replace the flat upload presets with typed profiles: portal, item (photo, signature, document), min and max bytes, exact or min/max pixels, format, source URL, and the date verified. `lib/presets.ts` stays the only home for these numbers.
- **Verify every profile against the official notice or portal.** Coaching sites disagree with each other: UPSC's photo maximum appears as both 200 KB and 300 KB, and SSC now captures some photos live instead of accepting an upload. Leave out what you can't confirm officially. Show the source and date beside each profile, with a reminder to check the form. Cover the major national exams first: UPSC, SSC, RRB, IBPS, NTA (NEET and JEE).
- **Custom requirements.** Let people enter any min, max, dimensions and format. This must be as easy to reach as the profiles.
- **Hit the window, not just the ceiling.** Search for the best quality inside the range. If a JPEG is legitimately below the minimum at best quality, pad it with a JPEG comment segment and say so. Never fake sharpness by upscaling; if the source has fewer pixels than required, say that plainly.
- **Photo and signature preparation.** Crop with a locked aspect ratio, rotate, and preview at the exact output size, by touch, mouse and keyboard. For signatures, add an optional clean-up that whitens the paper and darkens the ink. Don't alter faces.
- **One application, several items.** Someone can prepare a photo, a signature and three documents, each against its own requirement, in one sitting.
- **A receipt per file.** Show each requirement beside the measured value, such as size, pixels and format, with a clear pass or fail.

## Milestone 3: make it one product instead of separate tools

- **Chaining.** Today, a merged PDF can only be saved. Any output should flow into another tool or straight into "fit a limit" without downloading and re-uploading.
- **Change your mind.** From the results, try another limit without choosing the files again. The only current option is "Start over", which discards everything. Add undo for removing files and pages.
- **See before you save.** Compare before and after at readable zoom, so people can judge whether small print survived. When text will be lost, show that here.
- **Fill the obvious gaps.** Merge PDFs and images together in one step. Convert HEIC in browsers that can't read it, using a permissively licensed decoder loaded only when needed; if none exists, keep the current explanation. Add paste from the clipboard and camera capture. Let people rename output files, and give duplicates distinct names.
- **PDF to Word**, on the device, as an honest text draft: paragraphs, headings and simple lists through `pdfjs-dist` and `docx`. Say before conversion that layout won't be preserved, and detect scans that contain no text.
- **Installable and offline.** Make it a PWA that works offline after one visit, and an Android share target. Nothing from a user's document may remain in browser storage; test that.
- **Being found.** Give each verified portal profile, and each core job, its own static page with the tool already set up and genuinely useful content. Add a sitemap, robots file, canonical URLs and social images. Don't generate thin pages for profiles you couldn't verify.

## Milestone 4: sending, accounts and billing

The free tool must keep working, with no account, when everything in this milestone is down or unconfigured.

- **Send through Gmail, directly from the browser.** This replaces the R2 staging plan in `ARCHITECTURE.md`. Use Google Identity Services to get a short-lived token with only the `gmail.send` scope, build the MIME message on the device, and upload it straight to the Gmail API. The documents then go to Google and never touch our servers. First prove with a small spike that the upload endpoint accepts browser requests at the sizes we need. If it doesn't, fall back to the documented design and record why.
- **The sending experience.** Take recipient, subject and message. Before anything moves, show exactly what will be sent, to whom, in how many emails, and that it goes through Google. Show progress per email. If email 2 of 3 fails, retry only what failed and never send a duplicate silently; when the outcome is unknown, say so. Ask for the Gmail permission at the first send, not at sign-in.
- **API Worker**, in `api/`, deployed separately from the static site: Better Auth on D1 with Google and email sign-in, account deletion, and data export. Store no filenames, document content or recipient addresses.
- **Sent log.** Date, parts, files, measured bytes and status, with CSV export. A recipient label is stored only if the user types one for that purpose.
- **Plans and billing.** Use the plans in `ARCHITECTURE.md`, kept in one config file, behind a provider interface with Paddle as the first implementation. Verify webhook signatures and make handling idempotent. Because sending happens on the device, the monthly allowance is a fair-use limit and not a security boundary; document that. Include team seats for the business plan.
- **Share links**, for files too large to email: encrypt on the device, store only ciphertext in a dedicated R2 bucket, and keep the key in the URL fragment so our server never receives it. Include expiry, revocation and a download limit. Say on screen that an encrypted copy is leaving the device. Enforce expiry in the Worker and delete on a schedule; don't assume an R2 lifecycle rule deletes within the hour.
- **Resend** is optional and comes last. Build it only if everything else is finished.
- Unconfigured features don't appear at all: no dead buttons, no "coming soon". Delete the roadmap component as its items ship.
- Update the privacy, terms and refund pages to match what the code now does. Read the company name, address, jurisdiction and support email from one config file, and make a production build fail while any are missing.

## The redesign

Redesign the whole experience: landing, working screens, results, tools, account and legal pages. You may replace the visual language in `DESIGN.md`, including palette, type and layout, and should rewrite that document to match. Make visuals look better, and make them feel designed for this product.

What is wrong now: everything is a white rounded box on pale grey at the same weight. Labels are as small as 11px. The desktop hero is lopsided, with empty space under a floating card, and "They never leave your device" collides with the "Choose files" button. The results screen is a number and a bare list. The Email tab is the default even though portals are the most urgent job. The unbuilt roadmap takes up as much attention as working features.

What it should feel like: calm, exact and quick. A nervous person should know within five seconds what this does, that their Aadhaar card stays on their phone, and what to tap. The emotional peak is the moment a file is proven to pass. Give that moment a distinctive visual idea that comes from measurement and proof, and carry it through the product.

Keep these:

- Files come first, and only relevant tools are offered. Never a wall of tool tiles.
- Fitting a limit stays the main action.
- Phone first at 390px, with the main action within thumb reach, and a desktop layout that earns its width.
- Green means measured, and nothing else. Progress shown is always real.
- WCAG 2.2 AA, full keyboard use, both themes, reduced motion, and 44px targets.
- Plain, short copy that says what happened and what to do next. Avoid slogans, generic gradients and decorative animation.

Get a rough version working end to end first. Then look at real screenshots of every state at 390, 768 and 1440px in both themes, including empty, working, partial, failed, refused and success, and fix whatever looks worst. When you think it's finished, have a fresh subagent critique the screenshots as a stressed first-time user on a phone. Act on what it finds, for two rounds at most.

Some browser tests locate elements by today's copy and class names. Update those selectors when the design changes, but never weaken what a test proves.

## Out of scope

A PDF text editor, legally binding e-signatures, annotation, OCR, native apps, translations, and AI features. No Ghostscript, MuPDF or other AGPL code. No analytics or trackers.

## Done means

- Every confirmed defect has a regression test that failed before the fix.
- These journeys pass in a real browser at 390px and on desktop, against the static build:
  - A photo, a signature and a scan are prepared for one portal, and each passes its size window, pixel size and format, checked by reopening the output.
  - 42 mixed files are packed under a 5 MB mail cap, with every message measured after encoding.
  - PDFs and photos are merged, fitted to a limit and saved without re-uploading.
  - A cancelled job and a crashed worker both recover without misleading anyone.
  - The free tool works offline, and with the API unreachable.
- Against local fakes: a multi-part send with one failure and a retry, sign-in, a subscription webhook delivered twice, and an encrypted share link that expires.
- A network test proves that no document bytes leave the device in any free journey.
- The full suite, typecheck and both builds pass, and no high or critical advisory remains in production dependencies. If one can't be fixed, explain why.
- `README`, `ARCHITECTURE`, `DESIGN`, `DEPLOY` and `CLAUDE.md` describe what exists.

Finish with a short report: what works, with evidence; anything incomplete or tested only against a fake; the decisions I should review; and an ordered list of what only I can do, such as credentials, Google verification, payment approval, company details, legal review and domain. Don't describe something as working unless you ran it.
