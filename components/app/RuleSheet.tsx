"use client";

import { useState } from "react";
import { formatBytes, formatMinimum, KB, MB } from "@/lib/bytes";
import { useFit } from "@/lib/fit";
import { kbMin, type PixelRule, type Requirement } from "@/lib/presets";
import { Sheet } from "@/components/ui/Sheet";

/**
 * Rules for a form that is not on the list, typed the way the form states them.
 *
 * Only the largest size is needed. The rest is there because the same form usually says
 * "between 20 and 50 KB, 200 by 230 pixels" and a tool that hears half of that is no use.
 */
export function RuleSheet({ onClose }: { onClose: () => void }) {
  const { goal, setGoal, rule, setRule } = useFit();
  const mail = goal.mode === "mail";
  const start = mail ? goal.mail : (rule?.maxBytes ?? goal.upload);
  const [figure, from] = formatBytes(start).split(" ");
  const [max, setMax] = useState(figure);
  const [unit, setUnit] = useState<"KB" | "MB">(from === "MB" ? "MB" : "KB");
  const [min, setMin] = useState(rule?.minBytes ? formatMinimum(rule.minBytes).replace(" KB", "") : "");
  const exact = rule?.pixels?.kind === "exact" ? rule.pixels : null;
  const [wide, setWide] = useState(exact ? String(exact.width) : "");
  const [tall, setTall] = useState(exact ? String(exact.height) : "");
  const [format, setFormat] = useState<Requirement["format"]>(rule?.format ?? "same");

  const maxBytes = Math.round(number(max) * (unit === "MB" ? MB : KB));
  const minBytes = min.trim() ? kbMin(number(min)) : 0;
  const problem =
    !(maxBytes >= 5 * KB)
      ? "Type the largest size the form allows, 5 KB or more."
      : maxBytes > 500 * MB
        ? "That is larger than this can work with. Try 500 MB or less."
        : minBytes >= maxBytes
          ? "The smallest size has to be below the largest."
          : Boolean(wide.trim()) !== Boolean(tall.trim())
            ? "Fill in both the width and the height, or neither."
            : wide && !(number(wide) >= 20 && number(tall) >= 20 && number(wide) <= 6_000 && number(tall) <= 6_000)
              ? "Width and height are in pixels, between 20 and 6000."
              : null;

  const use = (): void => {
    if (problem) return;
    if (mail) setGoal({ mail: maxBytes });
    else if (!minBytes && !wide && format === "same") setGoal({ upload: maxBytes });
    else {
      const pixels: PixelRule | undefined = wide
        ? { kind: "exact", width: Math.round(number(wide)), height: Math.round(number(tall)) }
        : undefined;
      setRule({ maxBytes, format, ...(minBytes ? { minBytes } : {}), ...(pixels ? { pixels } : {}) });
    }
    onClose();
  };

  return (
    <Sheet
      title={mail ? "Email limit" : "Exact rules"}
      onClose={onClose}
      footer={
        <>
          <p role="alert" className="small min-h-[1.4em] pb-2 font-medium text-miss">
            {problem}
          </p>
          <button type="button" className="btn btn-go btn-big w-full" disabled={Boolean(problem)} onClick={use}>
            Use {mail ? "this limit" : "these rules"}
          </button>
        </>
      }
    >
      <form
        className="grid gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          use();
        }}
      >
        <div>
          <label htmlFor="max" className="label">
            Largest size
          </label>
          <div className="mt-2 flex gap-3">
            <input
              id="max"
              className="field flex-1 text-xl font-bold"
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              value={max}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setMax(event.target.value)}
            />
            <div role="radiogroup" aria-label="Unit" className="choices flex-none">
              {(["KB", "MB"] as const).map((option) => (
                <button key={option} type="button" role="radio" aria-checked={unit === option} className="choice !min-h-[52px]" onClick={() => setUnit(option)}>
                  {option}
                </button>
              ))}
            </div>
          </div>
        </div>

        {!mail && (
          <>
            <div>
              <label htmlFor="min" className="label">
                Smallest size in KB <span className="font-normal text-soft">if the form has one</span>
              </label>
              <input id="min" className="field mt-2" inputMode="decimal" autoComplete="off" placeholder="None" value={min} onChange={(event) => setMin(event.target.value)} />
            </div>
            <fieldset>
              <legend className="label">
                Photo size in pixels <span className="font-normal text-soft">if the form has one</span>
              </legend>
              <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <input aria-label="Width in pixels" className="field" inputMode="numeric" autoComplete="off" placeholder="Width" value={wide} onChange={(event) => setWide(event.target.value)} />
                <span aria-hidden className="text-soft">×</span>
                <input aria-label="Height in pixels" className="field" inputMode="numeric" autoComplete="off" placeholder="Height" value={tall} onChange={(event) => setTall(event.target.value)} />
              </div>
            </fieldset>
            <fieldset>
              <legend className="label">Format</legend>
              <div role="radiogroup" aria-label="Format" className="choices mt-2">
                {(
                  [
                    ["same", "Any"],
                    ["jpeg", "JPG"],
                    ["pdf", "PDF"],
                  ] as const
                ).map(([value, label]) => (
                  <button key={value} type="button" role="radio" aria-checked={format === value} className="choice" onClick={() => setFormat(value)}>
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}
        <button type="submit" className="sr-only" tabIndex={-1}>
          Use
        </button>
      </form>
    </Sheet>
  );
}

const number = (text: string): number => {
  const value = Number.parseFloat(text.replace(",", ".").trim());
  return Number.isFinite(value) ? value : 0;
};
