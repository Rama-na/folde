import { check, finish, section } from "../../scripts/check";
import { PLANS } from "../../lib/plans";
import { signed } from "../src/paddle";
import { Person, signedEvent, subscriptionEvent, world, type World } from "./fake";

const SITE = "http://127.0.0.1:3499";
const post = (at: World, event: { body: string; signature: string }): Promise<Response> =>
  fetch(`${at.api}/v1/billing/events`, { method: "POST", headers: { "Paddle-Signature": event.signature }, body: event.body });
const everything = async (at: World): Promise<string> => {
  const tables = await at.sql("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'");
  return JSON.stringify(await Promise.all(tables.map(async ({ name }) => [name, await at.sql(`SELECT * FROM "${name as string}"`)])));
};

async function signingIn(at: World): Promise<void> {
  section("signing in");
  const asha = new Person(at);
  check("nobody gets in without signing in", (await asha.json("GET", "/v1/me")).user === null);
  const id = await asha.signIn("asha@example.com");
  const me = await asha.json<{ plan: string; user: { email: string } }>("GET", "/v1/me");
  check("a code by email signs somebody in, on the free plan", id !== "" && me.user.email === "asha@example.com" && me.plan === "free");
  const guess = new Person(at);
  await guess.call("POST", "/api/auth/email-otp/send-verification-otp", { email: "asha@example.com", type: "sign-in" });
  const wrong = await guess.json("POST", "/api/auth/sign-in/email-otp", { email: "asha@example.com", otp: "000000" });
  check("a wrong code does not", wrong.status >= 400 && (await guess.json("GET", "/v1/me")).user === null);
  const code = /\d{6}/.exec(at.mail.at(-1)?.subject ?? "")?.[0] ?? "none";
  check("codes are not kept readable", !(await everything(at)).includes(code));

  const gita = new Person(at);
  const start = await gita.json<{ url: string }>("POST", "/api/auth/sign-in/social", { provider: "google", callbackURL: `${SITE}/signed-in/` });
  const asked = new URL(start.url);
  check("Google is asked who they are and not to send email", asked.hostname === "accounts.google.com" && /openid/.test(asked.searchParams.get("scope") ?? "") && !/gmail/.test(start.url), asked.searchParams.get("scope") ?? "");
  const back = await gita.call("GET", `/api/auth/callback/google?code=abc&state=${asked.searchParams.get("state")}`);
  const google = await gita.json<{ user: { name: string } }>("GET", "/v1/me");
  check("coming back from Google signs them in", back.status === 302 && back.headers.get("location") === `${SITE}/signed-in/` && google.user?.name === "Google Person", `${back.status} ${back.headers.get("location")}`);
  const kept = await everything(at);
  check("Google's tokens are not kept", !/GOOGLE-|eyJ/.test(kept));
  check("nor is a photo", (await at.sql('SELECT 1 FROM "user" WHERE image IS NOT NULL')).length === 0);
  const sessions = await at.sql("SELECT ipAddress, userAgent FROM session");
  check("nor addresses or devices", sessions.length >= 2 && sessions.every((row) => !row.ipAddress && !row.userAgent));

  const other = await asha.call("POST", "/v1/sends", { parts: 1, files: 1, bytes: 1 }, { origin: "https://evil.example" });
  check("another website cannot act as somebody signed in", other.status === 403);
  const cors = await asha.call("GET", "/v1/me", undefined, { origin: "https://evil.example" });
  check("or read what is theirs", cors.headers.get("access-control-allow-origin") !== "https://evil.example");
  await asha.call("POST", "/api/auth/sign-out", {});
  check("signing out signs out", (await asha.json("GET", "/v1/me")).user === null);
}

async function paying(at: World): Promise<void> {
  section("paying");
  const ravi = new Person(at);
  const id = await ravi.signIn("ravi@example.com");
  const { url } = await ravi.json<{ url: string }>("POST", "/v1/billing/checkout", { plan: "solo" });
  const sale = at.paddle.at(-1);
  check("a checkout is made for the right plan and person", url.includes("_ptxn=txn_1") && JSON.stringify(sale?.body).includes("pri_solo") && JSON.stringify(sale?.body).includes(id));
  check("nothing changes until the money does", (await ravi.json<{ plan: string }>("GET", "/v1/me")).plan === "free");

  const event = signedEvent(subscriptionEvent(id, "solo", { id: "evt_a", at: Date.now() - 60_000 }));
  const [first, second] = [await (await post(at, event)).json(), await (await post(at, event)).json()] as { result: string }[];
  check("a payment event starts the plan", first.result === "done" && (await ravi.json<{ plan: string }>("GET", "/v1/me")).plan === "solo");
  check("the same event again changes nothing", second.result === "seen" && (await at.sql("SELECT * FROM billing_event WHERE id = 'evt_a'")).length === 1);
  const twin = signedEvent(subscriptionEvent(id, "solo", { id: "evt_b", at: Date.now() - 50_000 }));
  const both = (await Promise.all((await Promise.all([post(at, twin), post(at, twin), post(at, twin)])).map((r) => r.json()))) as { result: string }[];
  check("nor do three at the same moment", both.filter(({ result }) => result === "done").length === 1 && both.every(({ result }) => result), JSON.stringify(both));

  check("an unsigned event is refused", (await post(at, { ...event, signature: "" })).status === 401);
  check("so is one signed by somebody else", (await post(at, signedEvent(subscriptionEvent(id, "team"), { secret: "wrong" }))).status === 401);
  check("so is one that was changed on the way", (await post(at, { ...event, body: event.body.replace("pri_solo", "pri_team") })).status === 401);
  check("and an old one played back", (await post(at, signedEvent(subscriptionEvent(id, "team"), { at: Date.now() - 36e5 }))).status === 401);
  check("no secret means nothing is trusted", !(await signed("{}", signedEvent({}, { secret: "" }).signature, "", Date.now())));

  await post(at, signedEvent(subscriptionEvent(id, "team", { at: Date.now() - 86_400_000 })));
  check("an event that arrives late does not undo a newer one", (await ravi.json<{ plan: string }>("GET", "/v1/me")).plan === "solo");
  await post(at, signedEvent(subscriptionEvent(id, "team", { ref: "sub_old", status: "canceled" })));
  check("nor does the end of a different subscription", (await ravi.json<{ plan: string }>("GET", "/v1/me")).plan === "solo");
  check("an event for somebody who has gone is accepted and ignored", (await post(at, signedEvent(subscriptionEvent("nobody", "solo")))).status === 200);

  check("nobody can buy the same plan twice", (await ravi.json("POST", "/v1/billing/checkout", { plan: "solo" })).status === 409);
  const change = await ravi.json<{ changed: boolean }>("POST", "/v1/billing/checkout", { plan: "team" });
  check("another plan changes the subscription and does not add a second", change.changed && at.paddle.at(-1)?.method === "PATCH" && at.paddle.at(-1)?.path === "/subscriptions/sub_1");
  await post(at, signedEvent(subscriptionEvent(id, "solo", { status: "past_due" })));
  check("a failed card does not cut anybody off at once", (await ravi.json<{ plan: string }>("GET", "/v1/me")).plan === "solo");
  check("there is a way to cancel", (await ravi.json<{ url: string }>("POST", "/v1/billing/portal")).url.startsWith("https://customer-portal"));
  await post(at, signedEvent(subscriptionEvent(id, "solo", { status: "canceled", type: "canceled" })));
  check("cancelling ends the plan", (await ravi.json<{ plan: string }>("GET", "/v1/me")).plan === "free");
}

async function sentLog(at: World): Promise<void> {
  section("the sent log, and a team");
  const meera = new Person(at);
  const id = await meera.signIn("meera@example.com");
  const refused = await meera.json<{ message: string }>("POST", "/v1/sends", { parts: 3, files: 9, bytes: 9e6 });
  check("sending needs a plan, and says so", refused.status === 402 && /paid plan/.test(refused.message));
  await post(at, signedEvent(subscriptionEvent(id, "team", { ref: "sub_m" })));
  const made = await meera.json<{ id: string }>("POST", "/v1/sends", { parts: 3, files: 9, bytes: 9_876_543, label: "=HYPERLINK(1), Rao", to: "secret@client.com", names: ["aadhaar.pdf"] });
  check("a send is noted", made.status === 201);
  await meera.call("PATCH", `/v1/sends/${made.id}`, { sent: 2, failed: 0, unknown: 1 });
  const list = await meera.json<{ sends: Record<string, unknown>[] }>("GET", "/v1/sends");
  check("with how many went and how many did not", list.sends[0].sent === 2 && list.sends[0].unknown === 1 && list.sends[0].bytes === 9_876_543);
  check("who it went to and what it was are not stored, even if given", !/secret@client|aadhaar/.test(await everything(at)));
  const impossible = await meera.call("PATCH", `/v1/sends/${made.id}`, { sent: 9, failed: 0, unknown: 0 });
  check("more cannot be sent than there were", impossible.status === 404);
  const csv = await (await meera.call("GET", "/v1/sends.csv")).text();
  check("it comes out as a spreadsheet that runs nothing", csv.split("\r\n").length === 3 && csv.includes(`"'=HYPERLINK(1), Rao"`), csv);

  const { url } = await meera.json<{ url: string }>("POST", "/v1/team/invites");
  const token = url.split("/").pop();
  check("invitations are not kept readable", !(await everything(at)).includes(token ?? "x"));
  const kiran = new Person(at);
  const kiranId = await kiran.signIn("kiran@example.com");
  check("somebody with the invitation joins", (await kiran.json("POST", "/v1/team/join", { token })).status === 200);
  const his = await kiran.json<{ plan: string; role: string; used: number }>("GET", "/v1/me");
  check("and is on the team's plan and allowance", his.plan === "team" && his.role === "member" && his.used === 3);
  check("an invitation works once", (await new Person(at).signIn("x1@example.com"), await (async () => { const p = new Person(at); await p.signIn("x2@example.com"); return (await p.json("POST", "/v1/team/join", { token })).status; })()) === 404);
  const tokens = await Promise.all(Array.from({ length: 5 }, async () => (await meera.json<{ url: string }>("POST", "/v1/team/invites")).url.split("/").pop()));
  const people = [];
  for (let i = 0; i < 5; i++) {
    const person = new Person(at);
    await person.signIn(`p${i}@example.com`);
    people.push(person);
  }
  const joined = await Promise.all(people.map((person, i) => person.json("POST", "/v1/team/join", { token: tokens[i] })));
  check(`five asking at once fill the ${PLANS.team.people} places and no more`, joined.filter(({ status }) => status === 200).length === PLANS.team.people - 2, joined.map(({ status }) => status).join());
  await kiran.call("POST", "/v1/sends", { parts: 1, files: 1, bytes: 1 });
  check("the owner sees what the team sent", (await meera.json<{ sends: unknown[] }>("GET", "/v1/sends")).sends.length === 2);
  check("the team does not see the owner's", (await kiran.json<{ sends: unknown[] }>("GET", "/v1/sends")).sends.length === 1);
  await at.sql("INSERT INTO send (id, user_id, payer_id, parts, files, bytes, sent, created_at) VALUES ('big', ?1, ?1, 500, 1, 1, 1996, ?2)", id, Date.now());
  const over = await kiran.json<{ message: string }>("POST", "/v1/sends", { parts: 2, files: 1, bytes: 1 });
  check("the allowance is shared, and explained when it is reached", over.status === 402 && /2001 emails this month/.test(over.message), over.message);
  check("the owner can remove somebody", (await meera.json("DELETE", `/v1/team/${kiranId}`)).status === 200 && (await kiran.json<{ plan: string }>("GET", "/v1/me")).plan === "free");
  check("nobody else can", (await people[0].json("DELETE", `/v1/team/${id}`)).status === 404);
}

async function linking(at: World): Promise<void> {
  section("encrypted links");
  const dev = new Person(at);
  const id = await dev.signIn("dev@example.com");
  const bytes = crypto.getRandomValues(new Uint8Array(50_000));
  const make = (body: object) => dev.json<{ id: string; message: string }>("POST", "/v1/links", body);
  check("they are part of a plan", (await make({ bytes: 1, days: 1, opens: 1 })).status === 402);
  await post(at, signedEvent(subscriptionEvent(id, "solo", { ref: "sub_d" })));
  const upload = async (body: { days: number; opens: number }): Promise<string> => {
    const { id: link } = await make({ bytes: bytes.length, ...body });
    await dev.call("PUT", `/v1/links/${link}/content`, undefined, { raw: bytes });
    return link;
  };
  const stranger = new Person(at);
  const link = await upload({ days: 1, opens: 2 });
  const facts = await stranger.json<{ bytes: number; left: number }>("GET", `/v1/links/${link}/public`);
  check("anybody with the link can see how large it is and no more", facts.bytes === bytes.length && facts.left === 2 && Object.keys(facts).sort().join() === "bytes,expires,left,status", Object.keys(facts).join());
  const got = new Uint8Array(await (await stranger.call("POST", `/v1/links/${link}/open`)).arrayBuffer());
  check("and collect exactly what was left there", Buffer.compare(got, bytes) === 0);
  await stranger.call("POST", `/v1/links/${link}/open`);
  check("after the last opening it is shut", (await stranger.call("POST", `/v1/links/${link}/open`)).status === 410);
  const race = await upload({ days: 1, opens: 1 });
  const both = await Promise.all([1, 2, 3, 4].map(() => stranger.call("POST", `/v1/links/${race}/open`)));
  check("four people at once cannot all be the last", both.filter(({ status }) => status === 200).length === 1);

  const soon = await upload({ days: 1, opens: 5 });
  await at.sql("UPDATE link SET expires_at = ? WHERE id = ?", Date.now() - 1, soon);
  const bucket = await at.mf.getR2Bucket("LINKS");
  check("one that has run out is refused while its file still exists", (await stranger.call("POST", `/v1/links/${soon}/open`)).status === 410 && (await bucket.head(soon)) !== null);
  const worker = await at.mf.getWorker();
  await worker.scheduled({ cron: "*/10 * * * *" });
  check("and the clean-up then deletes the file and the record", (await bucket.head(soon)) === null && (await at.sql("SELECT 1 FROM link WHERE id = ?", soon)).length === 0);
  check("along with the ones that were used up", (await bucket.head(link)) === null && (await bucket.head(race)) === null);

  const off = await upload({ days: 7, opens: 5 });
  check("somebody else cannot switch it off", (await (async () => { const p = new Person(at); await p.signIn("other@example.com"); return p.json("DELETE", `/v1/links/${off}`); })()).status === 404);
  await dev.call("DELETE", `/v1/links/${off}`);
  check("its owner can, at once", (await stranger.call("GET", `/v1/links/${off}/public`)).status === 410 && (await bucket.head(off)) === null);
  check("it cannot last longer or be larger than the plan allows", (await make({ bytes: 10, days: 30, opens: 1 })).status === 400 && (await make({ bytes: 1e9, days: 1, opens: 1 })).status === 413);
  const short = await make({ bytes: 500, days: 1, opens: 1 });
  check("a file of another size than promised is refused", (await dev.call("PUT", `/v1/links/${short.id}/content`, undefined, { raw: bytes })).status === 400);
  const many = await Promise.all(Array.from({ length: 14 }, () => make({ bytes: 10, days: 1, opens: 1 })));
  check("there is a most at one time", many.some(({ status }) => status === 409) && (await at.sql("SELECT COUNT(*) AS n FROM link WHERE user_id = ?", id))[0].n === PLANS.solo.links?.live, `${JSON.stringify(await at.sql("SELECT COUNT(*) AS n FROM link WHERE user_id = ?", id))}`);
}

async function leaving(at: World): Promise<void> {
  section("leaving");
  const nila = new Person(at);
  const id = await nila.signIn("nila@example.com");
  await post(at, signedEvent(subscriptionEvent(id, "solo", { ref: "sub_n" })));
  await nila.json("POST", "/v1/sends", { parts: 1, files: 1, bytes: 1, label: "Nila's label" });
  const { id: link } = await nila.json<{ id: string }>("POST", "/v1/links", { bytes: 3, days: 1, opens: 1 });
  await nila.call("PUT", `/v1/links/${link}/content`, undefined, { raw: new Uint8Array(3) });
  const data = await (await nila.call("GET", "/v1/export")).text();
  check("everything kept about somebody can be taken away", ["nila@example.com", "Nila's label", "sub_n", link].every((text) => data.includes(text)));
  check("deleting has to be meant", (await nila.json("DELETE", "/v1/me", { confirm: "yes" })).status === 400);
  at.paddleDown = true;
  const blocked = await nila.json("DELETE", "/v1/me", { confirm: "nila@example.com" });
  check("if the subscription cannot be cancelled nothing is deleted", blocked.status === 500 && (await nila.json("GET", "/v1/me")).user !== null);
  at.paddleDown = false;
  const gone = await nila.json("DELETE", "/v1/me", { confirm: "nila@example.com" });
  check("then it is cancelled and all of it goes", gone.status === 200 && at.paddle.at(-1)?.path === "/subscriptions/sub_n/cancel");
  const left = await everything(at);
  check("no trace is left in any table", !left.includes("nila") && !left.includes(id) && !left.includes("Nila"), left.match(/.{40}nila.{20}/i)?.[0]);
  check("or in the bucket", (await (await at.mf.getR2Bucket("LINKS")).head(link)) === null);
  check("and they are signed out", (await nila.json("GET", "/v1/me")).user === null);
}

async function bare(): Promise<void> {
  const at = await world({ port: 3491, site: SITE, bare: true });
  const config = await new Person(at).json("GET", "/v1/config");
  const events = await new Person(at).call("POST", "/v1/billing/events", {});
  const link = await new Person(at).call("GET", "/v1/links/abc/public");
  await at.close();
  section("with nothing set up");
  check("it says that nothing is on offer", ["google", "email", "billing", "links"].every((name) => config[name] === false));
  check("and offers nothing", events.status === 404 && link.status === 404);
}

async function main(): Promise<void> {
  const at = await world({ port: 3490, site: SITE });
  for (const step of [signingIn, paying, sentLog, linking, leaving]) {
    try {
      await step(at);
    } catch (error) {
      check(`${step.name} ran to the end`, false, String(error));
    }
  }
  check("it spoke to nobody it was not meant to", at.strangers.length === 0, at.strangers.join(", "));
  await at.close();
  await bare();
  finish("API");
}
void main();
