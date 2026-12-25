/**
 * Where this is published. Canonical links, the sitemap and social images need the full
 * address. Set NEXT_PUBLIC_SITE_URL at build time when there is a domain of its own.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://folde.ramana-jp.workers.dev").replace(/\/+$/, "");
