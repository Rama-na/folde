/**
 * Sending several emails without ever sending one twice by accident.
 *
 * Each email ends in one of three places. Sent. Not sent, which is safe to try again. Or
 * unknown: every byte went out and no answer came back, so it may have been delivered.
 * An unknown one is never sent again until a person has looked and said so.
 */
export type State = "waiting" | "sending" | "sent" | "failed" | "unknown";

export interface Letter {
  index: number;
  state: State;
  /** 0 to 1, from bytes that really left. */
  progress: number;
  /** Why it was not sent, in words for the person sending. */
  reason: string | null;
}

export type Delivery =
  | { result: "sent" }
  /** Definitely not sent. `stop` when the rest would fail for the same reason. */
  | { result: "failed"; reason: string; stop?: boolean }
  | { result: "unknown" };

export interface Transport {
  deliver(message: Blob, onProgress: (share: number) => void, signal: AbortSignal): Promise<Delivery>;
}

export const fresh = (count: number): Letter[] =>
  Array.from({ length: count }, (_, i) => ({ index: i + 1, state: "waiting", progress: 0, reason: null }));

/** What pressing Send would send now. Never includes one that was sent or might have been. */
export const outstanding = (letters: readonly Letter[]): Letter[] => letters.filter(({ state }) => state === "waiting" || state === "failed");

/** A person looked in their Sent folder. */
export function settle(letters: readonly Letter[], index: number, wasSent: boolean): Letter[] {
  return letters.map((letter) =>
    letter.index === index && letter.state === "unknown"
      ? { ...letter, state: wasSent ? "sent" : "failed", reason: wasSent ? null : "Not in your Sent folder.", progress: wasSent ? 1 : 0 }
      : letter,
  );
}

export async function sendAll(
  before: readonly Letter[],
  build: (index: number) => Promise<Blob>,
  transport: Transport,
  onChange: (letters: readonly Letter[]) => void,
  signal: AbortSignal,
): Promise<readonly Letter[]> {
  let letters = [...before];
  const set = (index: number, change: Partial<Letter>): void => {
    letters = letters.map((letter) => (letter.index === index ? { ...letter, ...change } : letter));
    onChange(letters);
  };
  for (const { index } of outstanding(before)) {
    if (signal.aborted) break;
    set(index, { state: "sending", progress: 0, reason: null });
    let delivery: Delivery;
    try {
      const message = await build(index);
      delivery = signal.aborted ? { result: "failed", reason: "Stopped before it was sent." } : await transport.deliver(message, (progress) => set(index, { progress }), signal);
    } catch {
      // Building it failed. A transport reports its own trouble and does not throw.
      delivery = { result: "failed", reason: "This email could not be put together. Its files may be too large for this device." };
    }
    if (delivery.result === "failed") {
      set(index, { state: "failed", progress: 0, reason: delivery.reason });
      if (delivery.stop) break;
    } else {
      set(index, { state: delivery.result, progress: 1, reason: null });
    }
  }
  return letters;
}
