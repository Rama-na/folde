import { Page } from "@/components/Page";

/**
 * Plain, and not hidden: somebody deciding whether to trust this with their Aadhaar can
 * find out what happens to it in two presses.
 */
export default function LegalLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <Page>{children}</Page>;
}
