/**
 * An email is weighed before it is sent, reads back exactly, and never goes twice unless
 * a person has said that it did not go the first time.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MB } from "../lib/bytes";
import { MAIL_PRESETS } from "../lib/presets";
import { asGmailRequest, buildMessage, readAddresses, type Draft } from "../modules/mail/message";
import { readAnswer } from "../modules/mail/gmail";
import { fresh, outstanding, sendAll, settle, type Delivery, type Letter } from "../modules/mail/send";
import { planBatches } from "../modules/pack";
import { check, finish, section } from "./check";

const read = (name: string): Blob => new Blob([readFileSync(join(process.cwd(), "tests", "fixtures", name))]);

/** Enough of a mail reader to get the parts back out. */
function open(message: string): { head: string; parts: { head: string; body: Buffer }[] } {
  const at = message.indexOf("\r\n\r\n");
  const head = message.slice(0, at);
  const boundary = /boundary="([^"]+)"/.exec(head)?.[1] ?? "";
  const parts = message.slice(at).split(`--${boundary}`).slice(1, -1).map((part) => {
    const gap = part.indexOf("\r\n\r\n");
    return { head: part.slice(0, gap), body: Buffer.from(part.slice(gap), "base64") };
  });
  return { head, parts };
}

async function message(): Promise<void> {
  section("one email");
  const draft: Draft = {
    to: ["office@example.com"],
    subject: "दस्तावेज़ और आवेदन के लिए सभी प्रमाण पत्र (1 of 2)\r\nBcc: thief@example.com",
    text: "Dear sir,\nfiles attached. नमस्ते",
    files: [
      { name: "scan.pdf", file: read("scan-300dpi.pdf") },
      { name: "फोटो \"1\".jpg", file: read("photo-small.jpg") },
      { name: "empty.txt", file: new Blob([]) },
    ],
  };
  const built = await buildMessage(draft);
  const text = await built.text();
  const { head, parts } = open(text);
  check("every attachment comes out exactly as it went in", parts.length === 4 && Buffer.compare(parts[1].body, Buffer.from(await draft.files[0].file.arrayBuffer())) === 0 && Buffer.compare(parts[2].body, Buffer.from(await draft.files[1].file.arrayBuffer())) === 0 && parts[3].body.length === 0);
  check("so does the message", parts[0].body.toString() === "Dear sir,\r\nfiles attached. नमस्ते");
  const subject = [...head.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map(([, word]) => Buffer.from(word, "base64").toString()).join("");
  check("the subject survives in Hindi", subject.startsWith("दस्तावेज़ और आवेदन के लिए सभी प्रमाण पत्र (1 of 2)"), subject);
  check("a line break in the subject cannot add another recipient", !/^bcc:/im.test(head) && (head.match(/^To:/gm) ?? []).length === 1);
  check("a name in Hindi is kept", decodeURIComponent(/filename\*=UTF-8''(\S+)/.exec(parts[2].head)?.[1] ?? "") === 'फोटो "1".jpg');
  check("no line is longer than mail allows", text.split("\r\n").every((line) => line.length <= 998) && text.split("\r\n").filter((line) => /^[A-Za-z0-9+/=]{77,}$/.test(line)).length === 0);
  const json = JSON.parse(await (await asGmailRequest(built)).text()) as { raw: string };
  check("Gmail is given the same message", Buffer.from(json.raw, "base64url").toString("latin1") === Buffer.from(await built.arrayBuffer()).toString("latin1"));

  const { good, bad } = readAddresses("a@b.in, c@d.co.in;c@d.co.in <e@f.org> nobody at@home");
  check("addresses are read the way people type them", good.join() === "a@b.in,c@d.co.in,e@f.org" && bad.join() === "nobody,at@home", `${good.join()} / ${bad.join()}`);
}

async function weight(): Promise<void> {
  section("the weight");
  const cap = MAIL_PRESETS[0].bytes;
  // As full as the packer will ever make one, in a few large files and in many small ones.
  for (const [count, each] of [[1, 9e6], [3, 3e6], [40, 2e5]]) {
    const all = Array.from({ length: count }, (_, i) => ({ id: `${i}`, name: `document number ${i} for the application.pdf`, size: each }));
    let size = each;
    while (planBatches(all.map((item) => ({ ...item, size })), { cap }).batches.length !== 1) size = Math.floor(size * 0.995);
    const built = await buildMessage({ to: ["office@example.com"], subject: "Documents (1 of 3)", text: "Please find the documents attached.\n\nRegards", files: all.map(({ name }) => ({ name, file: new Blob([new Uint8Array(size)]) })) });
    check(`${count} ${count === 1 ? "file" : "files"} packed to the brim really weigh under the limit`, built.size <= cap && built.size > cap * 0.95, `${built.size} of ${cap}`);
  }
  const request = await asGmailRequest(new Blob([new Uint8Array(cap)]));
  check("and what goes to Gmail for one is under 7 MB", request.size < 7 * MB, `${request.size}`);
}

async function sending(): Promise<void> {
  section("several emails");
  const went: string[] = [];
  const answers: Delivery[] = [{ result: "sent" }, { result: "failed", reason: "The connection dropped." }, { result: "unknown" }, { result: "sent" }];
  const seen: string[] = [];
  const transport = (list: Delivery[]) => ({
    deliver: async (message: Blob, onProgress: (n: number) => void) => {
      went.push(await message.text());
      onProgress(0.5);
      return list.shift() ?? { result: "sent" as const };
    },
  });
  const build = async (index: number): Promise<Blob> => new Blob([`email ${index}`]);
  const run = (letters: readonly Letter[], list: Delivery[]) =>
    sendAll(letters, build, transport(list), (now) => seen.push(now.map(({ state }) => state[0]).join("")), new AbortController().signal);

  let letters = await run(fresh(4), answers);
  check("one failing does not stop the others", letters.map(({ state }) => state).join() === "sent,failed,unknown,sent", letters.map(({ state }) => state).join());
  check("progress is told as it happens", seen.length >= 12);
  went.length = 0;
  letters = await run(letters, []);
  check("trying again sends only the one that failed", went.join() === "email 2", went.join());
  check("the one nobody is sure about is left alone", letters[2].state === "unknown" && outstanding(letters).length === 0);
  went.length = 0;
  check("until somebody looks and finds it", outstanding(settle(letters, 3, true)).length === 0);
  letters = await run(settle(letters, 3, false), []);
  check("or does not, and it is sent once", went.join() === "email 3" && letters.every(({ state }) => state === "sent"));
  check("one that was sent cannot be marked unsent", settle(letters, 1, false)[0].state === "sent");

  went.length = 0;
  letters = await run(fresh(3), [{ result: "sent" }, { result: "failed", reason: "Permission ran out.", stop: true }]);
  check("when permission runs out the rest wait", letters.map(({ state }) => state).join() === "sent,failed,waiting" && went.length === 2);

  section("what an answer means");
  check("a server fault may have sent it", [500, 502, 503].every((status) => readAnswer(status, "").result === "unknown"));
  check("a refusal has not", [400, 401, 403, 413, 429].every((status) => readAnswer(status, "").result === "failed"));
}

async function main(): Promise<void> {
  await message();
  await weight();
  await sending();
  finish("mail");
}
void main();
