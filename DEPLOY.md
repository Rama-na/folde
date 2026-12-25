# Deploying ReadyPDF

There are two deployments, and the first does not need the second.

1. **The site.** A folder of files. The whole free product.
2. **The API.** Sign-in, plans, the sent log and links. Optional, in `api/`.

## 1. The site

It runs on Cloudflare Workers static assets, as the Worker `folde`, at
folde.ramana-jp.workers.dev. `wrangler.jsonc` says where the files are and has no code in it on
purpose. **Do not delete that file:** without it Wrangler assumes a Next.js server, installs an
adapter, and the deploy fails.

**`"name": "folde"` in it has to match the Worker on Cloudflare.** It is not the product name. Change
one without the other and a second Worker is deployed while the first keeps serving the old site.

**Fill in `lib/company.ts` first.** The legal pages have to say who operates the site, so a
build on Cloudflare stops while any of the four lines is empty.

| Setting (Workers & Pages → folde → Settings → Build) | Value |
|---|---|
| Build command | `npm run build:static` |
| Deploy command | `npx wrangler deploy` |
| `NODE_VERSION` | `22` |
| `NEXT_PUBLIC_SITE_URL` | the address people will use, when there is a domain |

With only that, the site has no accounts, no sending and no plans, and shows no sign of them.

A push to the branch the project watches deploys. Cloudflare keeps earlier deployments and can go
back to one from its dashboard.

**Check it on a phone, on mobile data.** Choose a real photo and a real scan, and see the number
turn green. Then switch to flight mode and open it again.

**A domain:** folde → Settings → Domains & Routes → Add. Then change `NEXT_PUBLIC_SITE_URL`. A
search turning up nothing is not clearance for the name: "ReadyPDF" is descriptive, which is the
kind that is hardest to protect. Check the trade mark register before paying for one. The name is
in `lib/brand.ts` only.

## 2. Sending from Gmail

This needs a Google client and nothing else. It can be switched on without the API.

1. In the Google Cloud console, make a project and switch on the **Gmail API**.
2. Set up the **consent screen**: External, with the name, support address, home page,
   `/legal/privacy/` and `/legal/terms/`. Add the scope `gmail.send`.
3. Make an **OAuth client**, type *Web application*. Authorised JavaScript origin: the site's
   address. If the API will be used, add the redirect address
   `<API address>/api/auth/callback/google`.
4. Add `NEXT_PUBLIC_GOOGLE_CLIENT_ID` to the site's build settings and build again.
5. Until Google verifies the app, only test users you name (100 at most) can use it, and they see a
   warning. Verification needs a domain you own, the privacy page, and a short video of the
   feature. It can take weeks. `gmail.send` is a *sensitive* scope and not a *restricted* one, so it does
   not need the paid security assessment.

**Try it with a real account before announcing it.** It has only been tested against a stand-in.
Send one small email, then one of about 5 MB, and look at them where they arrive.

## 3. The API

From `api/`, logged in with `npx wrangler login`:

```sh
npm install
npx wrangler d1 create readypdf          # put the id it prints in wrangler.jsonc
npx wrangler r2 bucket create readypdf-links
npm run migrate
npx wrangler secret put AUTH_SECRET      # a long random string: openssl rand -base64 32
npm run deploy
```

Use a bucket of its own. `snug-opennext-cache` holds build files from an early deploy attempt and
is not for documents. Add a lifecycle rule to `readypdf-links` that deletes anything older than 31
days: the API already deletes on time, and this is for the day it is broken.

In `wrangler.jsonc`, `SITE_URL` and `API_URL` must be the real addresses. **They have to share a
domain** (`readypdf.example` and `api.readypdf.example`, or two Workers under the same
`workers.dev` name), or browsers will not keep people signed in.

Each secret switches something on. Leave one out and that thing does not appear.

| Secrets | Switches on |
|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | sign in with Google (same client as above) |
| `RESEND_API_KEY`, `EMAIL_FROM` | sign in with a code by email. The sending domain has to be verified with Resend |
| `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_PRICE_SOLO`, `PADDLE_PRICE_TEAM` | plans |

Then add `NEXT_PUBLIC_API_URL` to the site's build settings and build again.

**Until plans are switched on, everybody who signs in gets Solo's allowance for nothing.** That is
for trying it out. Do not announce sign-in before paying works unless that is what you want.

## 4. Paddle

**Settle the provider first.** Paddle's published fee is 5% plus 50 US cents a payment, which is about
half of ₹99. It has separate terms for small prices, so ask. An Indian provider such as Razorpay takes a
few rupees instead, but then the tax on each sale is yours to handle. Another provider is one file,
`api/src/billing.ts`, and the payment window on the site.

Start in the sandbox. `PADDLE_ENVIRONMENT` in `api/wrangler.jsonc` is `sandbox` until you change it
to `production`.

1. Two products with monthly prices: Solo ₹99 and Team ₹499. **They must match `lib/plans.ts`**,
   which is what the site shows. Put their price ids in the two secrets.
2. A notification destination: `<API address>/v1/billing/events`, with every `subscription.*`
   event. Its secret is `PADDLE_WEBHOOK_SECRET`.
3. Checkout → default payment link: `<site address>/pay/`.
4. A client-side token, as `NEXT_PUBLIC_PADDLE_TOKEN` in the site's build settings.

Buy both plans in the sandbox, change between them, and cancel. **This has only been tested
against a stand-in:** Paddle could not be reached from where it was built, so the payment window
itself, and the addresses the content policy allows for it (`lib/services.ts`), have not been seen
working.

## Before any release

```sh
npm run test:all
(cd api && npm test)
npm run build:connected && npm run test:connected   # if anything in sections 2 to 4 is on
```

CI runs all of it on every push.

## As a container

`Dockerfile` builds the server version, for hosts that want one. It is the same product and needs
no settings. The image itself has never been built: there was no Docker daemon where it was
written. `npm run build:server` and the 26 journeys against it do pass.
