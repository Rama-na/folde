import type { MetadataRoute } from "next";
import { GUIDES } from "@/lib/guides";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["/", "/guide/", ...GUIDES.map(({ slug }) => `/guide/${slug}/`), "/legal/privacy/", "/legal/terms/", "/legal/refunds/"];
  return pages.map((path) => ({ url: SITE_URL + path }));
}
