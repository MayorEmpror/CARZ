"use client";

import { CheckCircle2, Clock, RefreshCw, ScanLine } from "lucide-react";
import type { IssueSeverity } from "@/lib/specialist/analysis";
import { useSpecialistAnalysis } from "./SpecialistAnalysisProvider";

const SEVERITY_STYLES: Record<
  IssueSeverity,
  { dot: string; badge: string; label: string }
> = {
  minor: {
    dot: "bg-yellow-300",
    badge: "bg-yellow-400/10 text-yellow-300",
    label: "Minor",
  },
  moderate: {
    dot: "bg-orange-400",
    badge: "bg-orange-400/10 text-orange-300",
    label: "Moderate",
  },
  severe: {
    dot: "bg-red-400",
    badge: "bg-red-400/10 text-red-300",
    label: "Severe",
  },
};

export default function SpecialistAnalysisPanel({
  createdAt,
}: {
  createdAt: string | Date;
}) {
  const { status, issues, progress, rerun } = useSpecialistAnalysis();

  const createdAtTime = new Date(createdAt).getTime();
  const isNew =
    Number.isFinite(createdAtTime) &&
    Date.now() - createdAtTime < 30 * 24 * 60 * 60 * 1000;

  return (
    <section className="p-4 rounded-xl bg-white/5 border border-white/10">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-neutral-200">
            Specialist Analysis
          </h3>
          <p className="mt-1 text-[11px] text-neutral-400">
            {isNew ? "New listing" : "Pre-inspection"} · wireframe scan
          </p>
        </div>
        {status === "pending" ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-400/10 px-2 py-1 text-[10px] font-medium text-indigo-300">
            <Clock className="h-3 w-3" />
            Pending
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/10 px-2 py-1 text-[10px] font-medium text-emerald-300">
            <CheckCircle2 className="h-3 w-3" />
            Complete
          </span>
        )}
      </div>

      {status === "pending" ? (
        <>
          <div className="mt-4 flex items-center gap-2 text-xs text-neutral-300">
            <ScanLine className="h-3.5 w-3.5 text-indigo-300 animate-pulse" />
            Specialists are scanning the car
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-indigo-400 transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] text-neutral-500">
            {Math.round(progress)}% · findings will appear on the wireframe
          </p>
        </>
      ) : (
        <>
          <p className="mt-3 text-xs text-emerald-300">
            {issues.length} issue{issues.length === 1 ? "" : "s"} found
          </p>
          <ul className="mt-3 space-y-2">
            {issues.map((issue) => {
              const style = SEVERITY_STYLES[issue.severity];
              return (
                <li
                  key={issue.id}
                  className="rounded-lg border border-white/10 bg-black/20 p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${style.dot}`} />
                      <p className="text-xs font-medium text-neutral-100">
                        {issue.title}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-medium ${style.badge}`}
                    >
                      {style.label}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] leading-relaxed text-neutral-400">
                    {issue.description}
                  </p>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={rerun}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-neutral-300 transition hover:bg-white/10 hover:text-white"
          >
            <RefreshCw className="h-3 w-3" />
            Re-run analysis
          </button>
        </>
      )}
    </section>
  );
}