"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { DeliverableFile } from "@/modules/deliver";
import type { Draft } from "@/modules/mail/message";
import { fresh, sendAll, settle, type Letter, type Transport } from "@/modules/mail/send";
import { ApiError, currentAccount, api, refresh } from "./account";
import { useLeaveWarning } from "./use-leave-warning";

/**
 * The emails being sent.
 *
 * Above the screens, so that looking at something else does not stop them, and so that
 * coming back can never offer to send again what has already gone.
 */
export interface Parcel {
  /** Says whether two parcels are the same one. */
  key: string;
  /** The files in each email, in order. */
  parts: readonly (readonly DeliverableFile[])[];
  limit: number;
  /** How much each email weighs as sent. */
  weights: readonly number[];
}
export interface Words {
  to: readonly string[];
  subject: string;
  text: string;
  /** For their own sent log. The only words about a send that are ever kept. */
  label: string;
}

interface Outbox {
  parcel: Parcel | null;
  letters: readonly Letter[];
  words: Words | null;
  sending: boolean;
  /** Whether this is in the sent log. Null when there is no account to have one. */
  noted: boolean | null;
  /** The same files again keep what has already happened to them. */
  prepare(parcel: Parcel): void;
  /** On purpose. All of them become unsent, and the words can be changed. */
  startAgain(): void;
  /** Throws an ApiError when the plan does not cover it, before anything is sent. */
  send(words: Words, transport: Transport): Promise<void>;
  settle(index: number, wasSent: boolean): void;
  stop(): void;
}

const Context = createContext<Outbox | null>(null);

export function useOutbox(): Outbox {
  const outbox = useContext(Context);
  if (!outbox) throw new Error("useOutbox needs an OutboxProvider above it");
  return outbox;
}

/** Exactly what one email will say and carry. The preview and the send both use this. */
export function draftFor(parcel: Parcel, words: Words, index: number): Draft {
  const files = parcel.parts[index - 1] ?? [];
  const of = parcel.parts.length;
  if (of === 1) return { to: words.to, subject: words.subject, text: words.text, files };
  const list = files.map(({ name }) => `  ${name}`).join("\n");
  return {
    to: words.to,
    subject: `${words.subject} (${index} of ${of})`,
    text: `${words.text}\n\nThis is email ${index} of ${of}. In this one:\n${list}`,
    files,
  };
}

export function OutboxProvider({ children }: { children: React.ReactNode }) {
  const [parcel, setParcel] = useState<Parcel | null>(null);
  const [letters, setLetters] = useState<readonly Letter[]>([]);
  const [words, setWords] = useState<Words | null>(null);
  const [sending, setSending] = useState(false);
  const latest = useRef(letters);
  const [noted, setNoted] = useState<boolean | null>(null);
  const record = useRef<string | null>(null);
  const busy = useRef(false);
  const abort = useRef<AbortController | null>(null);
  useLeaveWarning(sending);

  const show = useCallback((next: readonly Letter[]) => {
    latest.current = next;
    setLetters(next);
  }, []);

  const reset = useCallback(
    (next: Parcel) => {
      record.current = null;
      setNoted(null);
      show(fresh(next.parts.length));
    },
    [show],
  );

  const prepare = useCallback(
    (next: Parcel) => {
      if (busy.current || next.key === parcel?.key) return;
      setParcel(next);
      setWords(null);
      reset(next);
    },
    [parcel, reset],
  );

  /** Tell the log how it went. The log is a convenience: losing it never stops a send. */
  const note = useCallback(async () => {
    if (!record.current) return;
    const count = (state: Letter["state"]): number => latest.current.filter((letter) => letter.state === state).length;
    try {
      await api("PATCH", `/v1/sends/${record.current}`, { sent: count("sent"), failed: count("failed"), unknown: count("unknown") });
      void refresh();
    } catch {
      setNoted(false);
    }
  }, []);

  const send = useCallback(
    async (next: Words, transport: Transport) => {
      // Two presses in a row must not start two runs.
      if (busy.current || !parcel) return;
      busy.current = true;
      setSending(true);
      setWords(next);
      abort.current = new AbortController();
      try {
        if (!record.current && currentAccount().state === "in") {
          const files = parcel.parts.flat();
          try {
            const made = await api<{ id: string }>("POST", "/v1/sends", {
              parts: parcel.parts.length,
              files: files.length,
              bytes: files.reduce((n, { file }) => n + file.size, 0),
              ...(next.label.trim() ? { label: next.label } : {}),
            });
            record.current = made.id;
            setNoted(true);
          } catch (error) {
            // Not covered by the plan. Anything else is our trouble and not theirs.
            if (error instanceof ApiError && error.status === 402) throw error;
            setNoted(false);
          }
        }
        const { buildMessage } = await import("@/modules/mail/message");
        await sendAll(latest.current, (index) => buildMessage(draftFor(parcel, next, index)), transport, show, abort.current.signal);
      } finally {
        busy.current = false;
        setSending(false);
        void note();
      }
    },
    [note, parcel, show],
  );

  const outbox = useMemo<Outbox>(
    () => ({
      parcel,
      letters,
      words,
      sending,
      prepare,
      send,
      noted,
      startAgain: () => {
        if (!busy.current && parcel) reset(parcel);
      },
      settle: (index, wasSent) => {
        show(settle(latest.current, index, wasSent));
        void note();
      },
      stop: () => abort.current?.abort(),
    }),
    [parcel, letters, words, sending, noted, prepare, reset, send, note, show],
  );
  return <Context.Provider value={outbox}>{children}</Context.Provider>;
}
