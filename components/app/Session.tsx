"use client";

import { FitProvider } from "@/lib/fit";
import { OutboxProvider } from "@/lib/outbox";
import { SubjectProvider } from "@/lib/subject";
import { WorkspaceProvider } from "@/lib/workspace";
import { useOffline } from "@/lib/offline";

/**
 * This visit: its files, and whatever is being done to them.
 *
 * Above every page, so somebody who stops to read the rules for a form, or the privacy
 * page, finds their files where they left them.
 */
export function Session({ children }: { children: React.ReactNode }) {
  useOffline();
  return (
    <WorkspaceProvider>
      <FitProvider>
        <OutboxProvider>
          <SubjectProvider>{children}</SubjectProvider>
        </OutboxProvider>
      </FitProvider>
    </WorkspaceProvider>
  );
}
