import { createServer, type Server } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";

/**
 * `out/`, served the way Cloudflare serves it: directory indexes, the 404 page for
 * anything unknown, and the rules in `_headers` applied. The last part is the reason
 * this exists. A content policy that breaks the workers has to break here, in a test,
 * rather than on the live site.
 */

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".wasm": "application/wasm",
};

interface Rule {
  pattern: RegExp;
  headers: [string, string][];
}

export function readHeaderRules(root: string): Rule[] {
  const file = join(root, "_headers");
  if (!existsSync(file)) return [];
  const rules: Rule[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      const source = line.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
      rules.push({ pattern: new RegExp(`^${source}$`), headers: [] });
      continue;
    }
    const at = line.indexOf(":");
    rules[rules.length - 1]?.headers.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
  }
  return rules;
}

export function serveStatic(port: number, root = join(process.cwd(), "out")): Promise<Server> {
  const rules = readHeaderRules(root);
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    let file = join(root, normalize(path));
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    let status = 200;
    if (!file.startsWith(root) || !existsSync(file) || path === "/_headers") {
      status = 404;
      file = join(root, "404.html");
    }
    // Later rules win, and a rule for one path adds to the rule for every path.
    const headers = new Map<string, string>();
    for (const rule of rules) {
      if (rule.pattern.test(path)) for (const [name, value] of rule.headers) headers.set(name, value);
    }
    response.writeHead(status, {
      "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
      ...Object.fromEntries(headers),
    });
    response.end(existsSync(file) ? readFileSync(file) : "Not found");
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
