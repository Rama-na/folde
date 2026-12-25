import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/brand";

export const dynamic = "force-static";

/*
 * A route and not Next's own `manifest.ts`, which would link it from every page. The link
 * is added by lib/offline.ts once the service worker is there to catch shared files.
 */
export function GET(): Response {
  const manifest: MetadataRoute.Manifest = {
    id: "/",
    name: BRAND.name,
    short_name: BRAND.name,
    description: BRAND.tagline,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f1f2ef",
    theme_color: "#f1f2ef",
    categories: ["productivity", "utilities"],
    icons: [
      { src: "/icons/192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Join files", url: "/#/tool/merge" },
      { name: "All tools", url: "/#/tools" },
    ],
    share_target: {
      action: "/share/",
      method: "POST",
      enctype: "multipart/form-data",
      params: { files: [{ name: "files", accept: ["application/pdf", ".pdf", "image/*"] }] },
    } as unknown as MetadataRoute.Manifest["share_target"],
  };
  return new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json" } });
}
