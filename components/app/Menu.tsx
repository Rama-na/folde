"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CaretRight } from "@phosphor-icons/react";
import { useTheme, type Theme } from "@/lib/theme";
import { go } from "@/lib/route";
import { services } from "@/lib/services";
import { canInstall, install, onInstallable } from "@/lib/install";
import { Sheet } from "@/components/ui/Sheet";

const THEMES: readonly (readonly [Theme, string])[] = [
  ["system", "Same as device"],
  ["light", "Light"],
  ["dark", "Dark"],
];

const PAGES = [
  ["/guide/", "Every form and its rules"],
  ["/legal/privacy/", "Privacy"],
  ["/legal/terms/", "Terms"],
  ["/legal/refunds/", "Refunds"],
] as const;

export function Menu({ onClose }: { onClose: () => void }) {
  const [theme, setTheme] = useTheme();
  const [installable, setInstallable] = useState(canInstall);
  useEffect(() => onInstallable(setInstallable), []);
  return (
    <Sheet title="Menu" onClose={onClose}>
      <h3 className="label">Appearance</h3>
      <div role="radiogroup" aria-label="Appearance" className="choices mt-2">
        {THEMES.map(([value, label]) => (
          <button key={value} type="button" role="radio" aria-checked={theme === value} className="choice" onClick={() => setTheme(value)}>
            {label}
          </button>
        ))}
      </div>

      <div className="mt-7 rounded-control bg-sunk p-4">
        <h3 className="font-semibold">Your files stay on this device</h3>
        <p className="small mt-1 text-soft">
          Everything is done by your own browser. {services.gmail || services.account ? "Nothing leaves unless you choose to send an email or make a link, and both show you exactly what will go first." : "Nothing is uploaded, and there is no account to make."}{" "}
          Closing the tab clears it all. This device remembers only your theme and your last limit.
        </p>
      </div>

      {installable && (
        <button type="button" className="btn btn-plain mt-4 w-full" onClick={() => void install()}>
          Add to your home screen
        </button>
      )}

      <ul className="rows mt-5">
        {services.account && (
          <li>
            <button
              type="button"
              className="row-btn font-semibold"
              onClick={() => {
                onClose();
                go("account");
              }}
            >
              <span className="flex-1">Account and sent log</span>
              <CaretRight size={16} weight="bold" className="text-soft" aria-hidden />
            </button>
          </li>
        )}
        {/* Nothing to refund where nothing is sold. The terms still lead to it. */}
        {PAGES.filter(([href]) => services.payments || href !== "/legal/refunds/").map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="row-btn font-semibold">
              <span className="flex-1">{label}</span>
              <CaretRight size={16} weight="bold" className="text-soft" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
