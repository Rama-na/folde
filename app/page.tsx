import type { Metadata } from "next";
import { App } from "@/components/app/App";
import { sharing } from "@/lib/sharing";

export const metadata: Metadata = sharing("/", "home");

export default function Page() {
  return <App />;
}
