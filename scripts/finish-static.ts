/**
 * The last step of the static build: what the browser is allowed to do, and what it keeps
 * so the app opens with no connection.
 *
 * The product's promise is that documents do not leave the device. `connect-src` is
 * that promise written where a browser enforces it. If some future change, or some
 * future dependency, tried to send a file somewhere, the request would be refused.
 *
 * Two layers. `_headers` applies to every response, including the worker scripts,
 * which take their policy from their own response and not from the page. Then each
 * page gets the exact fingerprints of its own inline scripts, because Next writes
 * the page's data as inline script and a header cannot know what it says.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { allowedConnections, services } from "../lib/services";

const OUT = join(process.cwd(), process.env.OUT_DIR ?? "out");

// A page for something this build is not connected to does not exist.
if (!services.account) for (const page of ["s", "signed-in"]) rmSync(join(OUT, page), { recursive: true, force: true });
if (!services.payments) rmSync(join(OUT, "pay"), { recursive: true, force: true });

/** `paying` is only true for the page that opens the payment window. */
const policy = (inline: string, paying: boolean): string => {
  const { connect, script, frame, style } = allowedConnections(paying);
  return [
    "default-src 'none'",
    `script-src ${["'self'", ...script, inline].join(" ")}`,
    "worker-src 'self'",
    `connect-src ${["'self'", ...connect].join(" ")}`,
    "img-src 'self' blob: data:",
    `style-src ${["'self' 'unsafe-inline'", ...style].join(" ")}`,
    "font-src 'self'",
    "media-src 'self' blob:",
    "manifest-src 'self'",
    `frame-src ${frame.join(" ") || "'none'"}`,
    "form-action 'self'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join("; ");
};

const headers = `# Written by scripts/finish-static.ts. Change it there.
/*
  Content-Security-Policy: ${policy("'unsafe-inline' 'wasm-unsafe-eval'", true)}; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(self), usb=(), browsing-topics=()
  Cross-Origin-Opener-Policy: same-origin-allow-popups
  Strict-Transport-Security: max-age=31536000
/_next/static/*
  Cache-Control: public, max-age=31536000, immutable
`;
const longest = Math.max(...headers.split("\n").map((line) => line.length));
if (longest > 2000) throw new Error(`A line in _headers is ${longest} characters. Cloudflare allows 2000.`);
writeFileSync(join(OUT, "_headers"), headers);

function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return pages(path);
    return entry.name.endsWith(".html") ? [path] : [];
  });
}

let count = 0;
for (const file of existsSync(OUT) ? pages(OUT) : []) {
  const html = readFileSync(file, "utf8");
  const hashes = new Set<string>();
  for (const [, attributes, body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/\ssrc=/.test(attributes) || !body) continue;
    hashes.add(`'sha256-${createHash("sha256").update(body).digest("base64")}'`);
  }
  const content = policy(["'wasm-unsafe-eval'", ...hashes].join(" "), file.startsWith(join(OUT, "pay")));
  const tag = `<meta http-equiv="Content-Security-Policy" content="${content}"/>`;
  if (!html.includes("<head>")) throw new Error(`${file} has no <head> to put the policy in`);
  writeFileSync(file, html.replace("<head>", `<head>${tag}`));
  count += 1;
}
console.log(`  headers written, and ${count} pages given their own script policy`);

/*
 * Everything the app needs to run, and nothing that only a search engine or a chat
 * preview asks for. The version is the content, so an unchanged build changes nothing.
 */
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}
const skip = /^\/(social\/|_headers|_redirects|sitemap\.xml|robots\.txt|sw\.js)|polyfills-|_ssgManifest|_buildManifest/;
const kept = files(OUT)
  .map((path) => ({ path, url: path.slice(OUT.length).split(sep).join("/") }))
  .filter(({ url }) => !skip.test(url))
  .sort((a, b) => (a.url < b.url ? -1 : 1));
const version = createHash("sha256");
for (const { path, url } of kept) version.update(url).update(readFileSync(path));
// Encoded the way a browser asks for them. A folder called "[slug]" is "%5Bslug%5D" to it.
const urls = kept.map(({ url }) => encodeURI(url.replace(/(^|\/)index\.html$/, "$1")));
writeFileSync(
  join(OUT, "sw.js"),
  readFileSync(join("scripts", "sw.template.js"), "utf8")
    .replace("__VERSION__", version.digest("hex").slice(0, 16))
    .replace("__FILES__", JSON.stringify(urls)),
);
const weight = kept.reduce((n, { path }) => n + gzipSync(readFileSync(path)).length, 0);
console.log(`  offline worker written: ${kept.length} files, ${Math.round(weight / 1000)} KB compressed`);
