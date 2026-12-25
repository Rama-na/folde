/**
 * The parts that need other people's services, against stand-ins for them: sending
 * through Gmail, signing in, paying, and encrypted links. The page and the API are the
 * real ones. Google, Razorpay and the email sender are not, and only the owner's own
 * credentials can prove those.
 *
 * Run `npm run build:connected` and `npm run bundle` in api/ first.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Request } from "playwright-core";
import { Person, signedEvent, subscriptionEvent, world, type World } from "../api/test/fake";
import { launchBrowser } from "./browser";
import { App, DESKTOP, fixture, PHONE, PILE, Report } from "./drive";
import { fakeServices, type Services } from "./fake-services";
import { buildPile, pileExists } from "./make-pile";
import { serveStatic } from "./serve-static";

const SITE = "http://127.0.0.1:3331";
const API = "http://127.0.0.1:3492";
const pile = (from: number, to: number): string[] => readdirSync(PILE).sort().slice(from, to).map((name) => join(PILE, name));

interface Setting {
  browser: Browser;
  api: World;
  services: Services;
}

/** Everything sent to our own server while a page was open. */
interface Heard {
  requests: { method: string; path: string; body: Buffer | null }[];
}
const known = (heard: Heard) => (request: Request): boolean => {
  const url = new URL(request.url());
  if (url.origin === API) heard.requests.push({ method: request.method(), path: url.pathname, body: request.postDataBuffer() });
  return url.origin === API || ["accounts.google.com", "gmail.googleapis.com", "rzp.io"].includes(url.hostname);
};

async function signIn(app: App, { api }: Setting, email: string): Promise<void> {
  await app.page.getByLabel(/email address/).fill(email);
  await app.press("Email me a code");
  await app.page.getByLabel(/6 digits/).waitFor();
  await app.page.getByLabel(/6 digits/).fill(/\d{6}/.exec(api.mail.findLast((mail) => mail.to === email)?.subject ?? "")?.[0] ?? "");
  await app.press("Sign in");
}
async function pay(api: World, email: string, plan: "solo" | "team"): Promise<Response[]> {
  const [{ id }] = await api.sql('SELECT id FROM "user" WHERE email = ?', email);
  const event = signedEvent(subscriptionEvent(id as string, plan, { ref: `sub_${id as string}` }));
  const send = (): Promise<Response> => fetch(`${API}/v1/billing/events`, { method: "POST", headers: event.headers, body: event.body });
  return [await send(), await send()];
}
/** Somebody who has already signed up and paid. */
async function subscriber(api: World, email: string, plan: "solo" | "team" = "solo"): Promise<void> {
  await new Person(api).signIn(email);
  await pay(api, email, plan);
}
const subjects = (services: Services): string[] => services.delivered.map(({ message }) => /^Subject: (.*)\r$/m.exec(message)?.[1] ?? "");
/** The attachments of a message, as somebody receiving it would have them. */
function attachments(message: string): { name: string; bytes: Buffer }[] {
  const boundary = /boundary="([^"]+)"/.exec(message)?.[1] ?? "";
  return message.split(`--${boundary}`).slice(2, -1).map((part) => {
    const at = part.indexOf("\r\n\r\n");
    return { name: /filename="([^"]+)"/.exec(part)?.[1] ?? "", bytes: Buffer.from(part.slice(at + 4), "base64") };
  });
}

type Journey = (setting: Setting, t: Report) => Promise<void>;

const sending: Journey = async (setting, t) => {
  const { browser, services, api } = setting;
  const heard: Heard = { requests: [] };
  const app = await App.open(browser, SITE, t, { ...PHONE, serviceWorkers: "block" }, "/", known(heard));
  t.check("Google's script is not loaded until it is needed", (await app.page.locator('script[src*="google"]').count()) === 0);
  await app.choose(...pile(0, 42));
  await app.for("an email");
  await app.limit(5, "MB");
  await app.fit();
  await app.sound("the result with sending");
  const count = Number(/Send all (\d+)/.exec((await app.button(/^Send all/).textContent()) ?? "")?.[1]);
  t.check("three emails are ready", count === 3, String(count));
  await app.press(/^Send all/);
  t.check("sending needs an account, and saving does not", await app.sees(/needs an account and a paid plan, from ₹99 a month. Saving and sharing the files yourself is free/));
  await app.sound("signing in");
  await signIn(app, setting, "asha@example.com");
  t.check("then a plan, with what it costs", (await app.sees(/part of a paid plan/)) && (await app.sees("₹99")));
  await app.sound("the plans");

  const [tab] = await Promise.all([app.page.waitForEvent("popup"), app.press("Get Solo")]);
  await tab.waitForURL("https://rzp.io/**");
  t.check("paying opens beside the files and not over them", app.page.url().endsWith("#/send") && setting.api.razorpay.length > 0);
  t.check("the payment page cannot reach back into this one", await tab.evaluate(() => window.opener === null));
  t.check("and this one says where to pay and what happens next", await app.sees(/payment page is open in another tab/));
  const [first, second] = await pay(api, "asha@example.com", "solo");
  const results = [((await first.json()) as { result: string }).result, ((await second.json()) as { result: string }).result];
  t.check("the payment message delivered twice counts once", results.join() === "done,seen", results.join());
  await tab.close();
  t.check("the plan arrives by itself, with the files still there", await app.page.getByLabel("To", { exact: true }).waitFor({ timeout: 15_000 }).then(() => true, () => false));

  await app.sound("writing the email");
  await app.press("Check and send");
  t.check("it asks who it is for", await app.sees("Who is it going to?"));
  await app.page.getByLabel("To", { exact: true }).fill("rao@office, second@example.com");
  t.check("and catches an address that is not one", await app.sees(/rao@office is not an email address/));
  await app.page.getByLabel("To", { exact: true }).fill("rao@office.gov.in");
  await app.page.getByLabel("Subject").fill("टेंडर papers");
  await app.page.getByLabel(/Note for your sent log/).fill("Tender 14");
  await app.press("Check and send");
  const sheet = app.page.getByRole("dialog");
  const said = await sheet.innerText();
  t.check("everything is shown first: who, how many, which files, and Google", /rao@office\.gov\.in/.test(said) && /\(1 of 3\)[\s\S]*\(3 of 3\)/.test(said) && /to Google/.test(said));
  t.check("and nothing has been sent or asked for yet", services.attempts === 0 && services.asked.length === 0);
  await app.sound("the last look");

  services.consent.push("closed", "unticked", "given");
  await app.press("Send 3 emails");
  t.check("closing Google's window sends nothing", (await app.sees(/Google window was closed, so nothing was sent/)) && services.attempts === 0);
  await app.press("Send 3 emails");
  t.check("nor does leaving its box empty", (await app.sees(/did not get your permission/)) && services.attempts === 0);

  // The second one fails.
  services.gmail.push("slow", "cut", "accept");
  app.quiet = true;
  await app.press("Send 3 emails");
  t.check("only permission to send is asked for", services.asked.every((scope) => scope === "https://www.googleapis.com/auth/gmail.send"));
  t.check("it says how far each one is", await app.page.getByRole("progressbar").waitFor().then(() => true, () => false));
  await app.button("Send the other one").waitFor({ timeout: 60_000 });
  app.quiet = false;
  t.check("two arrived, and it says which did not", (await app.sees("1 email still to send")) && (await app.sees(/connection dropped before this email had gone/)) && services.delivered.length === 2);
  await app.sound("one of three failed");
  const before = services.attempts;
  await app.press("Send the other one");
  t.check("sending again finishes", await app.sees(/Sent to rao@office\.gov\.in/, 30_000));
  t.check("by sending only the one that had not gone", services.attempts === before + 1);
  await app.sound("all sent");
  t.check("each email arrived once", subjects(services).length === 3 && new Set(services.delivered.map(({ message }) => /This is email|boundary/.test(message) && attachments(message).map(({ name }) => name).join())).size === 3);
  const received = services.delivered.flatMap(({ message }) => attachments(message));
  t.check("with all 42 files, each one able to be opened", received.length === 42 && received.every(({ bytes }) => bytes.subarray(0, 5).toString() === "%PDF-" || bytes[0] === 0xff), String(received.length));
  t.check("none over 5 MB", services.delivered.every(({ message }) => message.length <= 5_000_000), services.delivered.map(({ message }) => message.length).join());

  const ours = heard.requests.filter(({ body }) => body && body.length > 0);
  t.check("our server never saw a file, a name or an address", ours.every(({ body }) => body!.length < 400 && !/rao@office|\.pdf|\.jpe?g|टेंडर/i.test(body!.toString())), ours.map(({ path, body }) => `${path} ${body?.length}`).join());
  await app.press("Back to the files");
  await app.press(/^Send all/);
  t.check("coming back does not offer to send them again", (await app.sees(/Sent to rao/)) && services.attempts === before + 1);

  await app.go("account");
  t.check("the sent log has it, by the note and not the address", (await app.sees("Tender 14")) && !(await app.text()).includes("rao@"));
  await app.sound("the account");
  const csv = await app.save("CSV");
  t.check("and it saves as a spreadsheet", csv.bytes.toString().includes("Tender 14") && csv.bytes.toString().trim().split("\r\n").length === 2);
  await app.close();
};

const uncertain: Journey = async (setting, t) => {
  const { browser, services, api } = setting;
  await subscriber(api, "bela@example.com");
  const app = await App.open(browser, SITE, t, { ...DESKTOP, serviceWorkers: "block" }, "/", known({ requests: [] }));
  await app.go("account");
  await signIn(app, setting, "bela@example.com");
  await app.button("Sign out").waitFor();
  await app.go("");
  await app.choose(fixture("tiny.pdf"));
  await app.for("an email");
  await app.fit();
  await app.press("Send it");
  await app.page.getByLabel("To", { exact: true }).fill("rao@office.gov.in");
  services.gmail.push("vanish");
  // It stays quiet from here. Chromium 159 can lose its network process when a streamed
  // request dies like this, and in a test browser the sign-in cookie goes with it.
  app.quiet = true;
  await app.press("Check and send");
  await app.press("Send 1 email");
  t.check("with no answer, it says that it does not know", await app.sees(/may or may not have been sent/, 20_000));
  t.check("the browser did not send a second copy by itself", services.delivered.length === 1, String(services.delivered.length));
  t.check("and does not offer to send it again", (await app.button(/^(Send|Try again)/).count()) === 0);
  await app.sound("not certain");
  const attempts = services.attempts;
  await app.press("It is missing");
  await app.press("Try again");
  t.check("until somebody has looked and says it is missing", (await app.sees(/Sent to rao/, 20_000)) && services.attempts === attempts + 1);
  const file = attachments(services.delivered[1]?.message ?? "")[0];
  t.check("the file that arrives is the file, to the byte", file?.name === "tiny.pdf" && Buffer.compare(file.bytes, readFileSync(fixture("tiny.pdf"))) === 0);
  await app.close();
};

const unreachable: Journey = async ({ browser, services }, t) => {
  const app = await App.open(browser, SITE, t, { ...PHONE, serviceWorkers: "block" }, "/", (request) => ["accounts.google.com", "gmail.googleapis.com"].includes(new URL(request.url()).hostname) || request.url().startsWith(API));
  app.quiet = true;
  await app.page.route(`${API}/**`, (route) => route.abort());
  await app.choose(fixture("scan-300dpi.pdf"));
  await app.fit();
  t.check("with our server down, files are still fitted", (await app.save()).bytes.length <= 200_000);
  await app.press("Start over");
  await app.choose(fixture("tiny.pdf"));
  await app.for("an email");
  await app.fit();
  await app.press("Send it");
  await app.page.getByLabel("To", { exact: true }).fill("rao@office.gov.in");
  await app.press("Check and send");
  await app.press("Send 1 email");
  t.check("and email still goes, straight to Google", (await app.sees(/Sent to rao/, 20_000)) && services.delivered.length === 1);
  await app.go("account");
  t.check("the account says that only it has to wait", await app.sees(/Every tool still works/));
  await app.sound("an account that cannot be reached");
  await app.close();
};

const google: Journey = async ({ browser }, t) => {
  const app = await App.open(browser, SITE, t, { ...DESKTOP, serviceWorkers: "block" }, "/", known({ requests: [] }));
  await app.choose(fixture("tiny.pdf"));
  await app.go("account");
  await app.sound("signing in on a desktop");
  await app.press("Sign in with Google");
  t.check("signing in with Google happens in its own window", await app.sees("Google Person", 15_000));
  await app.go("files");
  t.check("and the files are still there after it", await app.page.getByRole("button", { name: "Choose tiny.pdf" }).isVisible());
  await app.go("account");
  await app.press("Delete my account");
  await app.page.getByLabel(/to confirm/).fill("google.person@example.com");
  await app.press("Delete everything");
  t.check("an account can be deleted from here", await app.sees(/everything in it is gone/));
  await app.close();
};

const cancelling: Journey = async (setting, t) => {
  const { browser, api } = setting;
  await subscriber(api, "farah@example.com");
  const app = await App.open(browser, SITE, t, { ...PHONE, serviceWorkers: "block" }, "/", known({ requests: [] }));
  await app.go("account");
  await signIn(app, setting, "farah@example.com");
  t.check("the account says when it renews", await app.sees(/Renews on/));
  await app.press("Change to Team");
  t.check("moving up says what it costs and what is lost", await app.sees(/You pay ₹499 today and a new month starts. Solo stops then, and its remaining days are not refunded/));
  await app.press("Cancel the plan");
  t.check("cancelling says what happens first", await app.sees(/No more payments will be taken/));
  await app.sound("about to cancel");
  await app.press("Cancel Solo");
  t.check("then it says until when it works", await app.sees(/It works until .* No more payments are due/));
  t.check("and the provider was told", api.razorpay.some(({ path, body }) => path.endsWith("/cancel") && body?.cancel_at_cycle_end === true));
  await app.sound("a cancelled plan");
  await app.close();
};

const team: Journey = async (setting, t) => {
  const { browser, api } = setting;
  await subscriber(api, "dev@example.com", "team");
  const owner = await App.open(browser, SITE, t, { ...DESKTOP, serviceWorkers: "block" }, "/", known({ requests: [] }));
  await owner.go("account");
  await signIn(owner, setting, "dev@example.com");
  await owner.press("Invite somebody");
  const invitation = await owner.page.getByText(/#\/join\//).innerText();
  await owner.sound("inviting somebody");
  const member = await App.open(browser, SITE, t, { ...PHONE, serviceWorkers: "block" }, invitation.slice(SITE.length), known({ requests: [] }));
  await member.sound("an invitation");
  await signIn(member, setting, "esha@example.com");
  await member.press("Join as esha@example.com");
  t.check("somebody invited shares the plan", (await member.sees("You share this with your team.")) && (await member.sees(/of 2,000/)));
  await member.sound("a member's account");
  await member.close();
  await owner.page.reload();
  t.check("and the owner sees them", await owner.sees("esha@example.com"));
  await owner.press("Remove esha@example.com");
  t.check("and can remove them", await owner.sees(/1 of 5 places/));
  await owner.close();
};

const link: Journey = async (setting, t) => {
  const { browser, api } = setting;
  await subscriber(api, "chitra@example.com");
  const heard: Heard = { requests: [] };
  const app = await App.open(browser, SITE, t, { ...PHONE, serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] }, "/", known(heard));
  await app.go("account");
  await signIn(app, setting, "chitra@example.com");
  await app.button("Sign out").waitFor();
  await app.go("files");
  await app.give("Add files", [fixture("scan-300dpi.pdf")]);
  await app.press("Choose scan-300dpi.pdf");
  await app.press("Use this file");
  await app.press("Send as a link");
  t.check("it says that an encrypted copy will leave the device", await app.sees(/encrypted copy will leave this device/));
  await app.sound("making a link");
  heard.requests.length = 0;
  await app.page.getByRole("radio", { name: "Once" }).click();
  await app.press(/^Encrypt and upload/);
  await app.button("Copy the link").waitFor({ timeout: 30_000 });
  await app.sound("a link");
  const address = await app.page.getByText(/\/s\/#/).innerText();
  await app.press("Copy the link");
  t.check("the link is copied whole", (await app.page.evaluate(() => navigator.clipboard.readText())) === address);
  const [id, key] = address.split("#")[1].split(".");
  const bucket = await api.mf.getR2Bucket("LINKS");
  const kept = Buffer.from(await (await bucket.get(id))!.arrayBuffer());
  t.check("what our server holds cannot be read", !kept.includes("%PDF") && !kept.includes("scan-300dpi"));
  t.check("and it was never told the key or the name", heard.requests.every(({ path, body }) => !path.includes(key) && !(body && (body.includes(key) || body.includes("scan-300dpi")))));

  const theirs = await App.open(browser, SITE, t, { ...PHONE, serviceWorkers: "block" }, `/s/#${id}.${key}`, known(heard));
  t.check("somebody else sees how large it is and when it ends", await theirs.sees(/this link holds the only key/));
  await theirs.sound("a link that was received");
  const file = await theirs.save("Open and save");
  t.check("and gets exactly the file, with its name", file.name === "scan-300dpi.pdf" && Buffer.compare(file.bytes, readFileSync(fixture("scan-300dpi.pdf"))) === 0);
  theirs.quiet = true;
  await theirs.page.reload();
  t.check("after it has been opened once it is over", await theirs.sees(/has run out or was switched off/));
  await theirs.sound("a link that has run out");
  await theirs.close();

  await api.sql("UPDATE link SET opens = 0, max_opens = 5 WHERE id = ?", id);
  await app.page.keyboard.press("Escape");
  await app.page.keyboard.press("Escape");
  await app.go("account");
  await app.press(/^Switch off the link/);
  t.check("and it can be switched off", (await app.sees(/No links are open/)) && (await bucket.head(id)) === null);
  await app.close();
};

async function main(): Promise<void> {
  const root = join(process.cwd(), "out-connected");
  if (!existsSync(join(root, "index.html"))) throw new Error("No connected build. Run npm run build:connected first.");
  if (!pileExists()) await buildPile();
  const only = (process.argv[2] ?? "").toLowerCase();
  const site = await serveStatic(3331, root);
  const api = await world({ port: 3492, site: SITE });
  const journeys: Record<string, Journey> = {
    "three emails, one of which fails": sending,
    "an email with no answer": uncertain,
    "our server is down": unreachable,
    "signing in with Google": google,
    "an encrypted link": link,
    "a team": team,
    "changing and cancelling": cancelling,
  };
  let failures = 0;
  // Each with a browser and a Google of its own, so they can all run at once.
  const run = async ([name, journey]: [string, Journey], i: number): Promise<void> => {
    const services = await fakeServices(3493 + i);
    const browser = await launchBrowser(services.args);
    const report = new Report(name);
    const started = Date.now();
    try {
      await journey({ browser, api, services }, report);
    } catch (error) {
      report.check("it ran to the end", false, String(error).replace(/\s+/g, " "));
    }
    console.log(`\n${name} [${Math.round((Date.now() - started) / 1000)}s]\n${report.lines.join("\n")}`);
    failures += report.failures;
    await browser.close();
    services.close();
  };
  await Promise.all(Object.entries(journeys).filter(([name]) => name.toLowerCase().includes(only)).map(run));
  if (api.strangers.length > 0) {
    failures += 1;
    console.log(`  FAIL the API called ${api.strangers.join(", ")}`);
  }
  await api.close();
  site.close();
  console.log(failures === 0 ? "\nAll connected checks passed.\n" : `\n${failures} connected check(s) FAILED.\n`);
  process.exit(failures === 0 ? 0 : 1);
}
void main();
