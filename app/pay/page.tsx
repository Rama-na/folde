import type { Metadata } from "next";
import { Pay } from "@/components/Pay";

export const metadata: Metadata = { title: "Payment", robots: { index: false, follow: false } };

export default function Page() {
  return <Pay />;
}
