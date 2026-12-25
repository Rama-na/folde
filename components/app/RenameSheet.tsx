"use client";

import { useState } from "react";
import { useWorkspace, type Doc } from "@/lib/workspace";
import { Sheet } from "@/components/ui/Sheet";

export function RenameSheet({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const { rename } = useWorkspace();
  const dot = doc.name.lastIndexOf(".");
  const [name, setName] = useState(dot > 0 ? doc.name.slice(0, dot) : doc.name);
  const ext = dot > 0 ? doc.name.slice(dot) : "";
  const save = (): void => {
    rename(doc.id, name);
    onClose();
  };
  return (
    <Sheet
      title="Rename"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-go btn-big w-full" disabled={!name.trim()} onClick={save}>
          Save the name
        </button>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) save();
        }}
      >
        <label htmlFor="name" className="label">
          File name
        </label>
        <div className="mt-2 flex items-center gap-2">
          <input id="name" className="field" autoFocus autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} onFocus={(event) => event.target.select()} />
          <span className="font-semibold text-soft">{ext}</span>
        </div>
      </form>
    </Sheet>
  );
}
