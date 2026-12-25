"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFit } from "@/lib/fit";
import { takeShared } from "@/lib/offline";
import { portalById } from "@/lib/presets";
import { go, useRoute } from "@/lib/route";
import { ANY, TOOLS, type Tool } from "@/lib/tools";
import { services } from "@/lib/services";
import { useSubject } from "@/lib/subject";
import { useWorkspace } from "@/lib/workspace";
import { NoticeBar } from "@/components/ui/Notice";
import { TabBar, TopBar } from "./Bars";
import { Home } from "./Home";
import { StarterContext, type Starter } from "./starter";
import { Tools } from "./Tools";

const Fit = dynamic(() => import("./Fit").then((m) => m.Fit));
const Apply = dynamic(() => import("./Apply").then((m) => m.Apply));
const FilesScreen = dynamic(() => import("./FilesScreen").then((m) => m.FilesScreen));
const ToolScreen = dynamic(() => import("./ToolScreen").then((m) => m.ToolScreen));
const Send = dynamic(() => import("./Send").then((m) => m.Send));
const Account = dynamic(() => import("./Account").then((m) => m.Account));
const Join = dynamic(() => import("./Account").then((m) => m.Join));
const Menu = dynamic(() => import("./Menu").then((m) => m.Menu));

export function App() {
  const route = useRoute();
  const { add, say } = useWorkspace();
  const fit = useFit();
  const [menu, setMenu] = useState(false);
  const [dropping, setDropping] = useState(false);
  const { subject, begin, change } = useSubject();
  const input = useRef<HTMLInputElement>(null);
  const after = useRef<(ids: string[]) => void>(() => undefined);

  const { choose, include, again, fill, slots } = fit;
  const busy = fit.job.running;
  const over = fit.job.phase !== "idle" && !busy;

  const toFit = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      if (busy) {
        say("Still working on the last ones. These are in Files.");
        return;
      }
      if (over) again();
      choose(ids);
      go("fit");
    },
    [again, busy, choose, over, say],
  );

  const toTool = useCallback((tool: Tool["id"], ids: readonly string[]) => {
    begin(tool, ids);
    go(`tool/${tool}`);
  }, [begin]);

  const starter = useMemo<Starter>(() => {
    const pick: Starter["pick"] = ({ accept, many, camera = false }, then) => {
      const el = input.current;
      if (!el) return;
      el.accept = accept;
      el.multiple = many;
      if (camera) el.setAttribute("capture", "environment");
      else el.removeAttribute("capture");
      el.value = "";
      after.current = then;
      el.click();
    };
    return {
      pick,
      pickToFit: () => pick({ accept: ANY, many: true }, toFit),
      photograph: () => pick({ accept: "image/*", many: false, camera: true }, toFit),
      open: (tool, ids) =>
        ids ? toTool(tool, ids) : pick(TOOLS[tool], (picked) => picked.length > 0 && toTool(tool, picked)),
    };
  }, [toFit, toTool]);

  /** Files dropped or pasted go wherever somebody is looking. */
  const receive = useCallback(
    (files: readonly File[], slot?: string) => {
      if (files.length === 0) return;
      const ids = add(files);
      if (route.screen === "files") return;
      if (route.screen === "tool") {
        const { many } = TOOLS[subject.tool];
        change(subject.tool, many ? [...subject.ids, ...ids] : ids.slice(0, 1));
        return;
      }
      if (route.screen === "apply") {
        const items = portalById(route.id)?.items ?? [];
        const target = slot ?? items.find((item) => !slots.has(item.id))?.id;
        if (target) fill(target, ids[0]);
        return;
      }
      if (route.screen === "fit" && fit.job.phase === "idle") include(ids);
      else toFit(ids);
    },
    [add, fill, fit.job.phase, include, route, slots, subject, change, toFit],
  );

  useEffect(() => {
    let inside = 0;
    const carries = (event: DragEvent): boolean => Boolean(event.dataTransfer?.types.includes("Files"));
    const enter = (event: DragEvent): void => {
      if (!carries(event)) return;
      inside += 1;
      setDropping(true);
    };
    const leave = (event: DragEvent): void => {
      if (!carries(event)) return;
      inside -= 1;
      if (inside <= 0) setDropping(false);
    };
    const overIt = (event: DragEvent): void => {
      if (carries(event)) event.preventDefault();
    };
    const drop = (event: DragEvent): void => {
      if (!carries(event)) return;
      event.preventDefault();
      inside = 0;
      setDropping(false);
      const slot = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-slot]")?.dataset.slot : undefined;
      receive([...(event.dataTransfer?.files ?? [])], slot);
    };
    const paste = (event: ClipboardEvent): void => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length === 0) return;
      event.preventDefault();
      receive(files);
    };
    addEventListener("dragenter", enter);
    addEventListener("dragleave", leave);
    addEventListener("dragover", overIt);
    addEventListener("drop", drop);
    addEventListener("paste", paste);
    return () => {
      removeEventListener("dragenter", enter);
      removeEventListener("dragleave", leave);
      removeEventListener("dragover", overIt);
      removeEventListener("drop", drop);
      removeEventListener("paste", paste);
    };
  }, [receive]);

  // Files shared from another app. The service worker is holding them for this page.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !new URLSearchParams(location.search).has("shared")) return;
    asked.current = true;
    history.replaceState(null, "", "/");
    void takeShared().then((files) => {
      if (files.length > 0) toFit(add(files));
      else say("The files did not come through. Choose them here instead.");
    });
  }, [add, say, toFit]);

  // A screen reader is told where it has arrived, the way a new page would do it.
  const where = route.screen + ("id" in route ? route.id : "");
  const arrived = useRef(where);
  useEffect(() => {
    if (arrived.current === where) return;
    arrived.current = where;
    const timer = setTimeout(() => {
      const heading = document.querySelector<HTMLElement>("h1");
      if (!heading || document.querySelector("dialog[open]")) return;
      heading.tabIndex = -1;
      heading.style.outline = "none";
      heading.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(timer);
  }, [where]);

  const main = route.screen === "home" || route.screen === "tools" || route.screen === "files";
  const tool = route.screen === "tool" ? TOOLS[route.id as Tool["id"]] : undefined;

  return (
    <StarterContext.Provider value={starter}>
      <input
        ref={input}
        type="file"
        hidden
        aria-hidden
        tabIndex={-1}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          if (files.length > 0) after.current(add(files));
        }}
      />
      {main && <TopBar route={route} onMenu={() => setMenu(true)} />}
      {route.screen === "tools" ? (
        <Tools />
      ) : route.screen === "files" ? (
        <FilesScreen />
      ) : route.screen === "fit" ? (
        <Fit />
      ) : route.screen === "apply" ? (
        <Apply id={route.id} />
      ) : route.screen === "send" && services.gmail ? (
        <Send />
      ) : route.screen === "account" && services.account ? (
        <Account />
      ) : route.screen === "join" && services.account ? (
        <Join token={route.id} />
      ) : tool ? (
        <ToolScreen
          key={`${tool.id}-${subject.turn}`}
          tool={tool}
          ids={subject.tool === tool.id ? subject.ids : []}
          onIds={(ids) => change(tool.id, ids)}
        />
      ) : (
        <Home />
      )}
      {main && <TabBar route={route} />}
      <NoticeBar />
      {menu && <Menu onClose={() => setMenu(false)} />}
      {dropping && (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-tape text-tape-ink">
          <p className="figure text-[clamp(4rem,14vw,11rem)]">Drop them</p>
        </div>
      )}
    </StarterContext.Provider>
  );
}
