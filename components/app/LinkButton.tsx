"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { useAccount } from "@/lib/account";
import { services } from "@/lib/services";
import type { DeliverableFile } from "@/modules/deliver";

const LinkSheet = dynamic(() => import("./LinkSheet").then((m) => m.LinkSheet));

/** Offered only where there is somewhere to keep the encrypted copy. */
export function LinkButton(props: { files: readonly DeliverableFile[]; className?: string }) {
  return services.account ? <Offer {...props} /> : null;
}

function Offer({ files, className = "link min-h-[44px]" }: { files: readonly DeliverableFile[]; className?: string }) {
  const account = useAccount();
  const [open, setOpen] = useState(false);
  if (!account.offered.links) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        Send as a link
      </button>
      {open && <LinkSheet files={files} onClose={() => setOpen(false)} />}
    </>
  );
}
