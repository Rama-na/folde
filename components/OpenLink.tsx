"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DownloadSimple, LockKeyOpen } from "@phosphor-icons/react";
import { BRAND } from "@/lib/brand";
import { formatBytes } from "@/lib/bytes";
import { inWords, linkFacts, openLink, readLink, type LinkFacts } from "@/lib/links";
import { downloadFile } from "@/modules/deliver";
import type { Opened } from "@/modules/links/seal";
import { Figure } from "@/components/ui/Figure";

/** The other end of a link: fetch the encrypted copy, and open it here. */
export function OpenLink() {
  const [link, setLink] = useState<{ id: string; key: string } | null>(null);
  const [facts, setFacts] = useState<LinkFacts | null>(null);
  const [share, setShare] = useState<number | null>(null);
  const [file, setFile] = useState<Opened | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);

  useEffect(() => {
    const look = (): void => {
      const found = readLink(location.hash);
      setFacts(null);
      setFile(null);
      setLink(found);
      setTrouble(found ? null : "Part of this link is missing. Ask for it again, or copy all of it.");
      if (found) linkFacts(found.id).then(setFacts, (error: unknown) => setTrouble(inWords(error)));
    };
    look();
    addEventListener("hashchange", look);
    return () => removeEventListener("hashchange", look);
  }, []);

  const get = async (): Promise<void> => {
    if (!link) return;
    setTrouble(null);
    setShare(0);
    try {
      const opened = await openLink(link.id, link.key, setShare);
      setFile(opened);
      downloadFile(opened);
    } catch (error) {
      setTrouble(inWords(error));
    } finally {
      setShare(null);
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-5">
      <header className="flex h-16 items-center">
        <Link href="/" className="wordmark -ml-1 inline-flex min-h-[44px] items-center rounded-control px-1">
          {BRAND.name}
        </Link>
      </header>
      <main className="flex flex-1 flex-col justify-center pb-24">
        <h1 className="title break-words">{file ? file.name : facts ? "Somebody sent you a file" : trouble ? "This link does not open" : "Looking for your file"}</h1>
        {facts && (
          <p className="mt-6">
            <Figure bytes={file ? file.file.size : facts.bytes} className="[--max:9rem]" />
          </p>
        )}
        {trouble ? (
          <p role="alert" className="mt-4 text-lg font-medium text-miss">
            {trouble}
          </p>
        ) : file ? (
          <p role="status" className="mt-6">
            Opened, and saved to your downloads. If it did not save, press the button.
          </p>
        ) : facts ? (
          <p className="mt-6 text-soft">
            It is encrypted, and this link holds the only key. It can be opened {facts.left === 1 ? "once more" : `${facts.left} more times`}, until{" "}
            {new Date(facts.expires).toLocaleString("en-IN", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}. Open it only if you were expecting it.
          </p>
        ) : (
          <div className="skeleton mt-6 h-28 rounded-control" />
        )}
        {share !== null && (
          <div role="progressbar" aria-label="Fetching" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="mt-6 h-12 overflow-hidden bg-sunk">
            <div className="ruled h-full" style={{ clipPath: `inset(0 ${(1 - share) * 100}% 0 0)` }} />
          </div>
        )}
        {facts &&
          (file ? (
            <button type="button" className="btn btn-save btn-big mt-8" onClick={() => downloadFile(file)}>
              <DownloadSimple size={22} weight="bold" aria-hidden />
              Save again
            </button>
          ) : (
            <button type="button" className="btn btn-go btn-big mt-8" disabled={share !== null} onClick={() => void get()}>
              <LockKeyOpen size={22} weight="bold" aria-hidden />
              {share !== null ? "Fetching" : trouble ? "Try again" : "Open and save"}
            </button>
          ))}
      </main>
    </div>
  );
}
