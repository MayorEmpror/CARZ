"use client";

import Link from "next/link";
import { CheckCircle2, Clock, Lock, Play, RefreshCw, ScanLine, Users } from "lucide-react";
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

function formatReset(resetAt: string | null) {
  if (!resetAt) return null;
  return new Date(resetAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export default function SpecialistAnalysisPanel({
  createdAt,
}: {
  createdAt: string | Date;
}) {
  const {
    status,
    issues,
    progress,
    plan,
    credits,
    resetAt,
    message,
    isSignedIn,
    userName,
    analyst,
    userAvatarUrl,
    stage,
    start,
  } = useSpecialistAnalysis();

  const createdAtTime = new Date(createdAt).getTime();
  const isNew =
    Number.isFinite(createdAtTime) &&
    Date.now() - createdAtTime < 30 * 24 * 60 * 60 * 1000;

  const creditsLabel = credits === null ? "unlimited" : `${credits} left`;
  const noFreeCredits =
    status === "locked" && isSignedIn && plan === "free" && credits === 0;
  const canRerun =
    status === "complete" && (plan === "pro" || (credits ?? 0) > 0);
  const canStart =
    status === "idle" &&
    isSignedIn &&
    (plan === "pro" || (credits ?? 0) > 0);

  return (
    <section className="p-4 rounded-xl bg-white/5 border border-white/10">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-neutral-200">
            Specialist Analysis
          </h3>
          <p className="mt-1 text-[11px] text-neutral-400">
            {isNew ? "New listing" : "Pre-inspection"} ·{" "}
            {plan === "pro" ? "Pro" : "Free"} · {creditsLabel}
          </p>
        </div>
        {status === "pending" ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-400/10 px-2 py-1 text-[10px] font-medium text-indigo-300">
            <Clock className="h-3 w-3" />
            Pending
          </span>
        ) : status === "complete" ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/10 px-2 py-1 text-[10px] font-medium text-emerald-300">
            <CheckCircle2 className="h-3 w-3" />
            Complete
          </span>
        ) : status === "locked" ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/10 px-2 py-1 text-[10px] font-medium text-amber-300">
            <Lock className="h-3 w-3" />
            Locked
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2 py-1 text-[10px] font-medium text-neutral-400">
            <Play className="h-3 w-3" />
            Ready
          </span>
        )}
      </div>

      {(status === "pending" || status === "complete") && userName && analyst && (
        <div className="mt-3 flex items-center gap-3 rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-white/10">
            {userAvatarUrl ? (
              <img
                src={userAvatarUrl}
                alt={`Random portrait for ${userName}`}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-[10px] font-semibold text-neutral-300">
                {getInitials(userName)}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-neutral-100">
              Prepared for {userName}
            </p>
            <p className="truncate text-[10px] text-neutral-400">
              {analyst
                ? `Analyzed by ${analyst.name} · ${analyst.role}`
                : "Analysts are assigning the inspection"}
            </p>
          </div>
        </div>
      )}

      {status === "pending" && stage === "preparing" && (
        <div className="mt-4 flex items-center gap-2 text-xs text-neutral-300">
          <ScanLine className="h-3.5 w-3.5 text-indigo-300 animate-pulse" />
          Starting analysis…
        </div>
      )}

      {status === "pending" && stage === "assigning" && (
        <div className="mt-4 flex items-center gap-2 text-xs text-neutral-300">
          <Users className="h-3.5 w-3.5 text-indigo-300 animate-pulse" />
          {message || "Assigning an analyst…"}
        </div>
      )}

      {status === "pending" && stage === "scanning" && (
        <>
          <div className="mt-4 flex items-center gap-2 text-xs text-neutral-300">
            <ScanLine className="h-3.5 w-3.5 text-indigo-300 animate-pulse" />
            {plan === "pro"
              ? "Pro specialists are scanning the car"
              : "Specialists are scanning the car"}
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-indigo-400 transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] text-neutral-500">
            {Math.round(progress)}% ·{" "}
            {plan === "pro"
              ? "Pro analysis"
              : "Free analysis can take up to 30s"}
          </p>
        </>
      )}

      {status === "locked" && (
        <>
          <div className="mt-4 flex items-center gap-2 text-xs text-amber-200">
            <Lock className="h-3.5 w-3.5" />
            {isSignedIn ? "Analysis locked" : "Sign in required"}
          </div>
          <p className="mt-2 text-xs text-neutral-300">{message}</p>
          {!isSignedIn ? (
            <Link
              href="/login"
              className="mt-3 inline-flex rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-neutral-200 transition hover:bg-white/10"
            >
              Sign in to run an analysis
            </Link>
          ) : noFreeCredits ? (
            <p className="mt-2 text-[11px] text-neutral-400">
              Your free allowance resets at {formatReset(resetAt) ?? "—"}.
            </p>
          ) : (
            <p className="mt-2 text-[11px] text-neutral-400">{message}</p>
          )}
        </>
      )}

      {status === "idle" && (
        <div className="mt-3">
          {canStart ? (
            <button
              type="button"
              onClick={start}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-2 text-[11px] font-medium text-white transition hover:bg-indigo-400"
            >
              <Play className="h-3.5 w-3.5" />
              Start analysis
            </button>
          ) : !isSignedIn ? (
            <div>
              <p className="text-xs text-neutral-400">
                Sign in to run an analysis.
              </p>
              <Link
                href="/login"
                className="mt-2 inline-flex rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-neutral-200 transition hover:bg-white/10"
              >
                Sign in
              </Link>
            </div>
          ) : (
            <p className="text-xs text-neutral-400">
              No analysis credits left
              {resetAt ? ` · resets at ${formatReset(resetAt)}` : ""}.
            </p>
          )}
        </div>
      )}

      {status === "complete" && (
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
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-[10px] text-neutral-500">
              {plan === "pro"
                ? "Pro · unlimited"
                : `${credits ?? 0} credit${(credits ?? 0) === 1 ? "" : "s"} left`}
            </p>
            <button
              type="button"
              onClick={start}
              disabled={!canRerun}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-neutral-300 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RefreshCw className="h-3 w-3" />
              {canRerun ? "Re-run analysis" : "No credits left"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}