# ReadyPDF: architecture

## The line that governs everything

**The free product cannot upload a document.** It is a folder of static files. There is no
server behind it that could receive one, and the browser is told to refuse any connection that
is not to the site itself. That is a property of the build, not a promise in a policy.

Paying for something must not quietly take that away, so there are two deployments.

```
  the site                               the API (api/)
  static files on Cloudflare             a Cloudflare Worker
  ┌──────────────────────────────┐       ┌─────────────────────────────┐
  │ every tool, on the device    │ ────▶ │ sign-in, plans, counts  D1  │
  │ works with no API at all     │       │ encrypted links         R2  │
  └──────────────┬───────────────┘       │ payment events ◀── Razorpay │
                 │                       └─────────────────────────────┘
                 │ an email and its files, from the device
                 ▼
              Gmail
```

Two things leave a device, each only when asked, and each says so first on the screen where it
happens:

1. **An email sent through Gmail.** It goes from the browser straight to Google. It does not
   pass through us.
2. **A link.** The file is encrypted on the device and the ciphertext is stored until it
   expires, 30 days at the most. The key is only in the link.

With nothing configured, which is the default, neither of these exists in the build: no menu
entry, no page, and no permission in the content policy. `lib/services.ts` is the one switch.

## The site

Next.js, exported to `out/`. React draws the screens and hashes in the address choose between
them (`lib/route.ts`), so moving around never loads a page and never loses a file.

| Where | What |
|---|---|
| `modules/` | everything that decides anything. No React |
| `workers/` | three of them: fitting, tools, and drawing previews |
| `lib/workspace.tsx` | this visit's documents, in memory. Closing the tab is what deletes them |
| `lib/fit.tsx`, `lib/subject.tsx`, `lib/outbox.tsx` | the job, the tool, and the emails in progress |
| `components/app/` | screens |
| `components/ui/` | the tape, the figure, the gauge, paper, sheets |

**Stopping ends the worker** instead of asking it to stop, because a worker inside a large
picture cannot hear a message until it has finished. If a worker dies, which on a phone means
memory ran out, what had finished is kept, the file it died on is named, and a new worker
carries on with the rest (`lib/worker-link.ts`).

### Fitting

`modules/shrink` climbs a ladder and stops at the first rung that fits: untouched, lossless,
smaller pictures, and last, pages drawn as pictures with a visible warning. Every candidate is
really made and really counted. `modules/pack` puts files into emails. `modules/split` divides a
PDF that cannot travel alone. README has the details.

`modules/prepare` handles forms with several rules at once: size, a minimum size, exact pixels
and format. It returns a receipt with one measured line for each rule.

### Forms and their rules

`PORTALS` in `lib/presets.ts` holds each rule with the notice it came from, the date it was read,
and whether the notice itself was opened or only quoted. The evidence is in
`docs/BUILD_STATE.md`. A rule without an official source does not go in.

### HEIC

Safari can open an iPhone photo and other browsers cannot. There, the screen says so and says
which setting on the phone avoids it. No decoder is shipped: every one available for a browser is
built on libheif and libde265, which are LGPL, and this project takes permissive licences only.

### Offline and sharing

The last step of the build (`scripts/finish-static.ts`) writes a service worker that knows the
exact list of files in the build. Only those are ever stored. Pages come from the network when
there is one, so a new version shows at once.

Installed on Android, the app appears in the share menu. Shared files wait in the service
worker's memory until the page takes them, and are never written down. If Android stops the
worker in the seconds between, the files are gone and the page asks for them again.

### The content policy

`_headers` covers every response, including workers. Each page also gets a stricter one with
fingerprints of its own inline scripts, because a static export cannot send a nonce.
`connect-src` is `'self'` plus whatever was configured. Paying adds nothing to it: that happens on
Razorpay's own page.

### What the device remembers

The theme and the last limit. Nothing else, and nothing from a document. `test:static` looks
through every kind of browser storage after a job to check.

## Sending through Gmail

`modules/mail`. The permission asked for is `gmail.send`, which can send and cannot read. It is
asked for at the moment of sending, separately from signing in, and lasts an hour in memory.

Four things were learned by trying, and the code depends on all of them:

- **The upload address cannot be used from a page.** Google's `/upload/` address answers without
  the header that lets a page read the answer. The ordinary address can be read, and takes
  the size needed.
- **Chrome can send an email twice.** If a reused connection drops before the answer, it
  repeats the whole request without telling the page. We proved it against a local server: two
  emails arrived and the page saw one success. A streamed body cannot be repeated, so the
  message is streamed wherever the browser can.
- **An answer can be lost after the email has gone.** That email is marked *Not certain*. It is
  never sent again until somebody has looked in their Sent folder and said it is missing.
- Every message has a fixed `Message-ID`, so a repeat that somehow happens can be recognised.

Each message is kept to 7 MB. Google's real ceiling for this address is higher, but it has not
been measured with a real account (`GMAIL_SEND_MAX`).

Sending through a mail service of our own was considered and left out. It would mean documents
passing through us, and strangers' documents arriving from an address nobody knows.

## The API

`api/`, a Worker with Hono, Better Auth on D1, and R2. It is deployed on its own.

| Route | For |
|---|---|
| `GET /v1/config` | what is switched on |
| `/api/auth/*` | Google sign-in, or a code by email. No passwords |
| `GET /v1/me`, `DELETE /v1/me`, `GET /v1/export` | the account, deleting it, and a copy of all of it |
| `/v1/sends`, `/v1/sends.csv` | the sent log |
| `/v1/billing/checkout`, `/cancel`, `/events` | Razorpay |
| `/v1/team/*` | inviting, joining, leaving |
| `/v1/links/*` | encrypted links |

**What is stored** is in `api/migrations/0001_start.sql`, and the comments there matter. The sent
log has counts, sizes, times and a note the person typed. It has **no column** for a recipient, a
subject or a file name. Better Auth's own tables have columns for tokens, addresses and devices;
`api/src/auth.ts` keeps those empty. Network addresses are held for an hour, to slow somebody
guessing codes.

**Counting comes first.** The browser asks for a send before it sends, and the count is taken
then. A person who edits the page can send without being counted, because the email goes from
their browser to their own Gmail. The monthly allowance is therefore a fair-use number, not a
lock, and nothing depends on it being one. Links are different: the server enforces every limit
on those.

**Billing** goes through an interface (`api/src/billing.ts`) with Razorpay behind it, so another
provider is one file. People pay on Razorpay's own page in a tab of its own, so no payment script
runs here. An event is checked against its signature, acted on once however many times it arrives,
and ignored if something newer has already been heard.

- A person has one subscription. Moving up makes a new one, because Razorpay cannot change a plan
  that is paid by UPI, and the old one is stopped when the new one is paid for. Paying in two tabs
  ends the same way: whichever was made last is kept. If the old one cannot be stopped, the event is refused so that it comes again.
- Cancelling is our own button, because Razorpay has no page for it. The end is written down by us,
  since Razorpay says nothing more until that day. It is checked against the clock each time.
- A failed payment does not cut anybody off while Razorpay is still retrying. Cancelling or pausing
  in a UPI app keeps the plan to the end of what was paid for.

If billing is not configured, a free account gets Solo's allowance, so that an owner can use sending
before selling it.

**Links.** `modules/links/seal.ts` encrypts in pieces with AES-256-GCM, with the name inside. The
key is after the `#`, which browsers do not send. Opening counts before the bytes are handed
over, so "once" means once. A job every ten minutes deletes what has expired or been used up.
Anybody with the link can open the file, and the screen says so.

## Prices

Free: everything on the device, for ever, with no account. Solo: ₹99 a month, 200 emails. Team:
₹499 a month, 2,000 emails, five people. `lib/plans.ts` has all of it. The rule: charge
for what costs something to run, and never put a lock on something that runs on the
customer's own device.

## Logging

`lib/log.ts`, used by the API. A line may hold sizes, counts, durations, outcomes and opaque ids.
It may not hold a file name, an email address or any content. Cloudflare's automatic request logs
are switched off for the API because they include addresses.

There is no analytics and no error reporting service.

## Tests

| Command | Proves | Against |
|---|---|---|
| `npm test` | the engine, the arithmetic, the message format, encryption | real files |
| `test:static`, `test:browser` | 26 journeys, phone and desktop | both builds, in Chromium |
| `test:recovery` | cancelling, a worker dying, the policy, page weight | the static build |
| `test:offline` | no connection, and sharing in | the static build |
| `test:connected` | sending, signing in, links, teams, the API being down | the real API code, with **stand-ins** for Google and Razorpay |
| `npm test` in `api/` | every route, webhooks, limits, expiry | the real API bundle, in Miniflare |
