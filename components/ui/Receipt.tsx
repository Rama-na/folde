import { Check as Tick, X } from "@phosphor-icons/react";
import type { Check } from "@/modules/prepare/types";

/** What was asked for, and what the finished file has. Read back from the file. */
export function Receipt({ checks }: { checks: readonly Check[] }) {
  if (checks.length === 0) return null;
  return (
    <table className="w-full border-collapse">
      <caption className="sr-only">Checked against the finished file</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Rule</th>
          <th scope="col">Asked for</th>
          <th scope="col">Measured</th>
        </tr>
      </thead>
      <tbody>
        {checks.map((check) => (
          <tr key={check.id} className="border-t border-line first:border-t-0">
            <th scope="row" className="py-3 pr-3 text-left font-semibold">
              {check.label}
              <span className="small block font-normal text-soft">{check.asked}</span>
            </th>
            <td className={`py-3 text-right font-semibold ${check.ok ? "text-pass" : "text-miss"}`}>
              <span className="inline-flex items-center gap-1.5">
                {check.got}
                {check.ok ? <Tick size={16} weight="bold" aria-label="passes" /> : <X size={16} weight="bold" aria-label="does not pass" />}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
