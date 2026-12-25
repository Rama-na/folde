import type { Metadata } from "next";
import { OpenLink } from "@/components/OpenLink";

export const metadata: Metadata = { title: "A file for you", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function Page() {
  return <OpenLink />;
}
