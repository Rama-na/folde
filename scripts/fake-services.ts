/**
 * Stand-ins for Google and Paddle, on the real addresses.
 *
 * The browser is told that these hosts are this machine, so everything else is as it
 * would be: the content policy, the permission check before a cross-origin request, the
 * bytes on the wire and a connection that drops.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createSecureServer, type Http2ServerRequest, type Http2ServerResponse } from "node:http2";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Behaviour = "accept" | "refuse" | "vanish" | "cut" | "expired" | "slow";

export interface Services {
  args: string[];
  /** What Gmail does with each message, in order. After the last one it accepts. */
  gmail: Behaviour[];
  /** The messages Gmail accepted, or may have. */
  delivered: { message: string; certain: boolean; token: string }[];
  attempts: number;
  /** What the permission window does. */
  consent: ("given" | "unticked" | "closed")[];
  asked: string[];
  close(): void;
}

const GSI = `window.google = { accounts: { oauth2: { initTokenClient: (options) => ({
  requestAccessToken() {
    fetch("/__consent").catch(() => 0);
    const ask = new XMLHttpRequest();
    ask.open("GET", "https://gmail.googleapis.com/__consent?scope=" + encodeURIComponent(options.scope));
    ask.onload = () => {
      const answer = ask.responseText;
      if (answer === "closed") options.error_callback({ type: "popup_closed" });
      else options.callback({ access_token: "pass-" + answer + "-" + Date.now(), expires_in: 3599, scope: answer === "given" ? options.scope : "" });
    };
    ask.send();
  } }) } } };`.replace('fetch("/__consent").catch(() => 0);\n    ', "");

const PADDLE = `window.Paddle = { Environment: { set() {} }, Initialize: (options) => { window.__paid = () => options.eventCallback({ name: "checkout.completed" }); } };`;

export async function fakeServices(port: number): Promise<Services> {
  const dir = mkdtempSync(join(tmpdir(), "fake-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=fake", "-keyout", join(dir, "key"), "-out", join(dir, "cert")], { stdio: "ignore" });
  const options = { key: readFileSync(join(dir, "key")), cert: readFileSync(join(dir, "cert")) };
  rmSync(dir, { recursive: true });

  const state: Omit<Services, "close" | "args"> = { gmail: [], delivered: [], attempts: 0, consent: [], asked: [] };
  const open = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization,content-type" };
  const handle = async (request: Http2ServerRequest, response: Http2ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? "/", `https://${request.authority}`);
    const script = (body: string): void => void response.writeHead(200, { "Content-Type": "text/javascript" }).end(body);
    if (url.hostname === "accounts.google.com" && url.pathname === "/gsi/client") return script(GSI);
    if (url.hostname === "cdn.paddle.com") return script(PADDLE);
    if (url.hostname === "accounts.google.com" && url.pathname.startsWith("/o/oauth2")) {
      // Somebody pressing "Continue" in Google's window.
      const back = `${url.searchParams.get("redirect_uri")}?code=abc&state=${encodeURIComponent(url.searchParams.get("state") ?? "")}`;
      response.writeHead(302, { Location: back }).end();
      return;
    }
    if (url.hostname !== "gmail.googleapis.com") return void response.writeHead(404).end();
    if (request.method === "OPTIONS") return void response.writeHead(200, open).end();
    if (url.pathname === "/__consent") {
      state.asked.push(url.searchParams.get("scope") ?? "");
      return void response.writeHead(200, open).end(state.consent.shift() ?? "given");
    }
    // The page finding out whether it can send a stream.
    if (!request.headers.authorization) {
      request.resume();
      return void response.writeHead(401, open).end();
    }
    state.attempts += 1;
    const doing = state.gmail.shift() ?? "accept";
    const drop = (): void => request.stream.session?.destroy();
    const pieces: Buffer[] = [];
    let size = 0;
    for await (const piece of request) {
      pieces.push(piece as Buffer);
      size += (piece as Buffer).length;
      if (doing === "cut" && size > 200_000) return drop();
      if (doing === "slow") await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const token = (request.headers.authorization ?? "").replace("Bearer ", "");
    const message = Buffer.from((JSON.parse(Buffer.concat(pieces).toString()) as { raw: string }).raw, "base64url").toString("latin1");
    const answer = (status: number, body: object): void => void response.writeHead(status, { ...open, "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (doing === "refuse") return answer(400, { error: { code: 400, message: "Invalid To header" } });
    if (doing === "expired") return answer(401, { error: { code: 401 } });
    state.delivered.push({ message, certain: doing !== "vanish", token });
    // Taken, and then the line goes dead before the answer.
    if (doing === "vanish") return drop();
    answer(200, { id: "1", labelIds: ["SENT"] });
  };
  const server = createSecureServer(options, (request, response) => void handle(request, response).catch(() => request.stream.close()));
  const sessions = new Set<{ destroy(): void }>();
  server.on("session", (session) => {
    sessions.add(session);
    session.on("error", () => undefined);
    session.on("close", () => sessions.delete(session));
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const hosts = ["accounts.google.com", "gmail.googleapis.com", "cdn.paddle.com"];
  return Object.assign(state, {
    // No proxy, or the names would be looked up somewhere else and reach the real ones.
    args: ["--no-proxy-server", "--ignore-certificate-errors", `--host-resolver-rules=${hosts.map((host) => `MAP ${host}:443 127.0.0.1:${port}`).join(", ")}`],
    close: () => {
      for (const session of sessions) session.destroy();
      server.close();
    },
  });
}
