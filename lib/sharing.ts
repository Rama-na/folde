import type { Metadata } from "next";
import { BRAND } from "./brand";

/** The address search engines should use, and the picture a link shows in a chat. */
export function sharing(path: string, image: string): Pick<Metadata, "alternates" | "openGraph" | "twitter"> {
  const picture = { url: `/social/${image}.png`, width: 1200, height: 630 };
  return {
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: BRAND.name, locale: "en_IN", url: path, images: [picture] },
    twitter: { card: "summary_large_image", images: [picture] },
  };
}
