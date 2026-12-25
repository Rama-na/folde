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
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_SOLO`, `RAZORPAY_PLAN_TEAM` | plans |

Then add `NEXT_PUBLIC_API_URL` to the site's build settings and build again.

**Until plans are switched on, everybody who signs in gets Solo's allowance for nothing.** That is
for trying it out. Do not announce sign-in before paying works unless that is what you want.

## 4. Razorpay

You are the seller here, not Razorpay. GST on each sale, and an invoice for anybody who asks, are
yours to deal with, so talk to an accountant before the first live payment. The site says that ₹99 and
₹499 include any tax.

Start in test mode. A key made in test mode takes test payments; there is no other switch.

1. In the dashboard: Subscriptions → Plans. Make two, both monthly: Solo ₹99 and Team ₹499. **They
   must match `lib/plans.ts`**, which is what the site shows. A plan cannot be edited later, only
   replaced by a new one.
2. **Ask Razorpay to switch on UPI for Subscriptions.** Their documentation calls it "early access".
   Without it people can only pay by card. Subscriptions → Settings shows what is on.
3. Account & Settings → API Keys: make a key.
4. Webhooks → add `<API address>/v1/billing/events`, with a secret you make up and every
   `subscription.*` event. Give it an alert email address: Razorpay switches a webhook off after a
   day of failures, and then nobody's plan starts.
5. Set the five secrets, deploy the API, then set `NEXT_PUBLIC_PAYMENTS=1` in the site's build
   settings and build again.

Then, in test mode: buy Solo, move up to Team, and check in the dashboard that the Solo subscription
was cancelled. Cancel Team and check that it says when it stops. Test cards are in Razorpay's
documentation, and "Charge this now" in the dashboard plays the next month.

Going live means live keys, a live webhook and two live plans, because none of them carry over.

**This has only been tested against a stand-in** written from Razorpay's documentation. No real
payment has been made, in test mode or otherwise.

A refund is made by hand in the dashboard. If you also cancel the subscription there, the person
keeps the plan until the end of the month they had paid for.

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
