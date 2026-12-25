import type { Metadata } from "next";
import { Returned } from "@/components/Returned";

export const metadata: Metadata = { title: "Signed in", robots: { index: false, follow: false } };

export default function Page() {
  return <Returned />;
}
