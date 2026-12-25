"use client";

import { CaretRight } from "@phosphor-icons/react";
import { GROUPS, TOOLS } from "@/lib/tools";
import { useStarter } from "./starter";
import { TOOL_ICONS } from "./ToolIcons";

/** Pick what to do. The file picker opens straight away. */
export function Tools() {
  const { open } = useStarter();
  return (
    <main className="mx-auto max-w-[1360px] px-5 pt-3 pb-32 lg:px-10 lg:pt-10">
      <h1 className="display text-[2.5rem] lg:text-6xl">What needs doing?</h1>
      <div className="mt-7 grid gap-8 lg:mt-14 lg:grid-cols-3 lg:gap-16">
        {GROUPS.map((group) => (
          <section key={group.name} aria-labelledby={`group-${group.name}`}>
            <h2 id={`group-${group.name}`} className="label text-soft">
              {group.name}
            </h2>
            <ul className="rows mt-1">
              {group.tools.map((id) => {
                const Icon = TOOL_ICONS[id];
                return (
                  <li key={id}>
                    <button type="button" className="row-btn" onClick={() => open(id)}>
                      <Icon size={27} className="flex-none" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block text-lg leading-tight font-semibold">{TOOLS[id].label}</span>
                        <span className="small block text-soft">{TOOLS[id].detail}</span>
                      </span>
                      <CaretRight size={16} weight="bold" className="text-soft" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
