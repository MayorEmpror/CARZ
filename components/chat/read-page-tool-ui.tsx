"use client";

import { ScanSearch } from "lucide-react";
import type { ToolCallMessagePartComponent } from "@assistant-ui/react";
import type { ReadPageArgs } from "@/lib/chat/types";

/**
 * The tool runs in the browser, so this renderer only shows that the assistant
 * is reading the page and, once it returns, a collapsible copy of the snapshot.
 */
export const ReadPageToolUI: ToolCallMessagePartComponent<
  ReadPageArgs,
  string
> = ({ result, status, isError }) => {
  if (status.type === "incomplete") {
    return (
      <div className="my-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
        Reading the page was cancelled.
      </div>
    );
  }

  if (status.type !== "complete" || !result) {
    return (
      <div className="my-2 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-white/60">
        <ScanSearch className="h-4 w-4 animate-pulse" />
        Reading this page…
      </div>
    );
  }

  if (isError) {
    return (
      <div className="my-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
        I couldn't read this page. Try again or ask me about a car by name.
      </div>
    );
  }

  return (
    <details className="my-2 overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-xs font-medium text-white/60 transition hover:bg-white/[0.04] hover:text-white">
        <ScanSearch className="h-3.5 w-3.5" />
        Page context
      </summary>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap px-3 pb-3 text-[11px] leading-relaxed text-white/40">
        {result}
      </pre>
    </details>
  );
};