"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";
import type { Start } from "@/lib/guides";
import { useFit } from "@/lib/fit";
import { useSubject } from "@/lib/subject";
import { ANY, TOOLS } from "@/lib/tools";
import { useWorkspace } from "@/lib/workspace";

/** The tool this page is about, already set up. One press opens the files. */
export function GuideStart({ start }: { start: Start }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const { add, say } = useWorkspace();
  const { setGoal, setRule, choose, again, job } = useFit();
  const { begin } = useSubject();

  const to = (place: string): void => router.push(`/#/${place}`);
  const received = (files: readonly File[]): void => {
    if (files.length === 0) return;
    const ids = add(files);
    if (start.kind === "tool") {
      begin(start.tool, ids);
      to(`tool/${start.tool}`);
      return;
    }
    if (job.running) {
      say("Still working on the last ones. These are in Files.");
      to("files");
      return;
    }
    if (start.kind === "limit") {
      setRule(null);
      setGoal(start.mode === "mail" ? { mode: "mail", mail: start.bytes } : { mode: "upload", upload: start.bytes });
    }
    if (start.kind === "rule") {
      setGoal({ mode: "upload" });
      setRule(start.rule);
    }
    if (job.phase !== "idle") again();
    choose(ids);
    to("fit");
  };

  return (
    <>
      <button
        type="button"
        className="btn btn-go btn-big w-full"
        onClick={() => {
          if (start.kind === "apply") to(`apply/${start.portal}`);
          else input.current?.click();
        }}
      >
        {start.action}
      </button>
      {start.kind !== "apply" && (
        <input
          ref={input}
          type="file"
          hidden
          aria-hidden
          tabIndex={-1}
          accept={start.kind === "tool" ? TOOLS[start.tool].accept : ANY}
          multiple={start.kind !== "tool" || TOOLS[start.tool].many}
          onChange={(event) => received([...(event.target.files ?? [])])}
        />
      )}
    </>
  );
}
