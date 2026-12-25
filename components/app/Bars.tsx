"use client";

import { ArrowLeft, DotsThree, Files, Ruler, SquaresFour } from "@phosphor-icons/react";
import { BRAND } from "@/lib/brand";
import { useFit } from "@/lib/fit";
import { back, go, type Route } from "@/lib/route";
import { useWorkspace } from "@/lib/workspace";

const PLACES = [
  { to: "", screen: "home", label: "Fit", icon: Ruler },
  { to: "tools", screen: "tools", label: "Tools", icon: SquaresFour },
  { to: "files", screen: "files", label: "Files", icon: Files },
] as const;

/** The top of the three main screens. On a desktop it is also the way between them. */
export function TopBar({ route, onMenu }: { route: Route; onMenu: () => void }) {
  return (
    <header className="mx-auto flex h-16 w-full max-w-[1360px] items-center justify-between gap-6 px-5 lg:h-20 lg:px-10">
      <button type="button" className="wordmark -ml-1 min-h-[44px] rounded-control px-1" onClick={() => go("")}>
        {BRAND.name}
      </button>
      <nav aria-label="Main" className="hidden lg:block">
        <ul className="flex gap-1">
          {PLACES.map(({ to, screen, label }) => (
            <li key={screen}>
              <button
                type="button"
                aria-current={route.screen === screen ? "page" : undefined}
                className="btn btn-ghost aria-[current=page]:bg-sunk"
                onClick={() => go(to)}
              >
                {label}
                <Count screen={screen} />
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <button type="button" className="icon-btn -mr-2" aria-label="Menu" onClick={onMenu}>
        <DotsThree size={28} weight="bold" aria-hidden />
      </button>
    </header>
  );
}

/** The bottom of the three main screens on a phone, where a thumb already is. */
export function TabBar({ route }: { route: Route }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas pb-[var(--safe)] lg:hidden"
    >
      <ul className="mx-auto grid h-[var(--bar)] max-w-lg grid-cols-3">
        {PLACES.map(({ to, screen, label, icon: Icon }) => {
          const here = route.screen === screen;
          return (
            <li key={screen}>
              <button
                type="button"
                aria-current={here ? "page" : undefined}
                className={`grid size-full place-content-center justify-items-center gap-1 text-[13px] font-semibold transition-colors ${here ? "text-ink" : "text-soft"}`}
                onClick={() => go(to)}
              >
                <span className="relative">
                  <Icon size={25} weight={here ? "fill" : "regular"} aria-hidden />
                  <Count screen={screen} badge />
                </span>
                <span>
                  {label}
                  <Count screen={screen} spoken />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The badge is drawn before the label, so it is hidden from a screen reader and said after it. */
function Count({ screen, badge = false, spoken = false }: { screen: string; badge?: boolean; spoken?: boolean }) {
  const { docs } = useWorkspace();
  const { job } = useFit();
  const text =
    screen === "files" && docs.length > 0
      ? String(docs.length)
      : screen === "home" && job.running && job.progress
        ? `${job.progress.done}/${job.progress.total}`
        : null;
  if (!text) return null;
  if (badge) {
    return (
      <span
        aria-hidden
        className="absolute -top-1.5 left-[62%] grid h-[18px] min-w-[18px] place-items-center rounded-full border-2 border-canvas bg-ink px-1 text-[11px] leading-none font-bold text-canvas"
      >
        {text}
      </span>
    );
  }
  return (
    <span className={spoken ? "sr-only" : "text-soft"}>
      <span className="sr-only">, </span>
      {text}
      <span className="sr-only">{screen === "files" ? (docs.length === 1 ? " file" : " files") : " done"}</span>
    </span>
  );
}

/** The top of a job: what it is, and the way out. */
export function JobBar({
  title,
  onBack = back,
  children,
}: {
  title: string;
  onBack?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 bg-canvas">
      <div className="mx-auto flex h-16 w-full max-w-[1360px] items-center gap-1 px-2 lg:h-20 lg:px-8">
        <button type="button" className="icon-btn" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={22} weight="bold" aria-hidden />
        </button>
        <h1 className="title min-w-0 flex-1 truncate">{title}</h1>
        {children}
      </div>
    </header>
  );
}

/**
 * The one thing to press.
 *
 * On a phone it sits at the bottom of the screen, always, so it is never scrolled for
 * and always under a thumb. On a desktop it stays at the end of the column it belongs to.
 */
export function ActionBar({
  children,
  note,
  tabs = false,
}: {
  children: React.ReactNode;
  /** Said just above the button. */
  note?: React.ReactNode;
  /** True on the main screens, where the tabs are underneath. */
  tabs?: boolean;
}) {
  return (
    <div
      data-action-bar
      className={`fixed inset-x-0 z-20 bg-canvas px-5 pt-3 lg:static lg:z-auto lg:bg-transparent lg:p-0 ${
        tabs
          ? "bottom-[calc(var(--bar)+var(--safe))] pb-3"
          : "bottom-0 border-t border-line pb-[calc(12px+var(--safe))] lg:border-0"
      }`}
    >
      <div className="mx-auto max-w-lg lg:max-w-none">
        {note && <p className="small mb-2.5 text-center text-soft lg:text-left">{note}</p>}
        {children}
      </div>
    </div>
  );
}

/**
 * A job's two halves: the documents, and the decision.
 *
 * Side by side on a desktop, with the decision staying put while the documents scroll.
 * One column on a phone, in whichever order the job reads.
 */
export function JobLayout({
  children,
  side,
  sideFirst = false,
}: {
  children: React.ReactNode;
  side: React.ReactNode;
  sideFirst?: boolean;
}) {
  return (
    <main className="mx-auto grid w-full max-w-[1360px] gap-8 px-5 pt-2 pb-44 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-16 lg:px-10 lg:pt-6 lg:pb-20">
      <div className={`min-w-0 ${sideFirst ? "order-2 lg:order-1" : ""}`}>{children}</div>
      <aside className={`min-w-0 lg:sticky lg:top-26 lg:self-start ${sideFirst ? "order-1 lg:order-2" : ""}`}>{side}</aside>
    </main>
  );
}
