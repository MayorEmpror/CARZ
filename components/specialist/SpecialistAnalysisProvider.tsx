"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { generateSpecialistIssues, type SpecialistIssue } from "@/lib/specialist/analysis";
import { ANALYSIS_DELAY_MS, type AnalysisPlan } from "@/lib/specialist/analysis-plan";

type AnalysisStatus = "idle" | "pending" | "complete" | "locked";

type SpecialistAnalysisContextValue = {
  status: AnalysisStatus;
  issues: SpecialistIssue[];
  progress: number;
  plan: AnalysisPlan;
  credits: number | null;
  resetAt: string | null;
  message: string;
  isSignedIn: boolean;
  rerun: () => void;
};

const SpecialistAnalysisContext = createContext<SpecialistAnalysisContextValue | null>(null);

/**
 * Runs the specialist inspection and owns the free/pro credit state.
 *
 * The client asks the server to reserve a credit before the timer starts, so
 * the limit cannot be bypassed by re-mounting the panel. Free accounts get
 * the longer delay; pro accounts are unlimited and faster.
 */
export function SpecialistAnalysisProvider({
  carId,
  userId,
  initialPlan,
  initialCredits,
  initialResetAt,
  children,
}: {
  carId: number;
  userId: number | null;
  initialPlan: AnalysisPlan;
  initialCredits: number | null;
  initialResetAt: string | null;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [issues, setIssues] = useState<SpecialistIssue[]>([]);
  const [progress, setProgress] = useState(0);
  const [plan, setPlan] = useState<AnalysisPlan>(initialPlan);
  const [credits, setCredits] = useState<number | null>(initialCredits);
  const [resetAt, setResetAt] = useState<string | null>(initialResetAt);
  const [message, setMessage] = useState("");
  const [run, setRun] = useState<{ id: number; delayMs: number } | null>(null);
  const startedRef = useRef(false);

  const start = useCallback(async () => {
    if (!userId) {
      setStatus("locked");
      setPlan("free");
      setCredits(0);
      setResetAt(null);
      setMessage("Sign in to run a specialist analysis.");
      return;
    }

    setStatus("pending");
    setProgress(0);
    setIssues([]);
    setMessage("");
    setRun(null);

    const response = await fetch("/api/specialist/analysis", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ carId }),
    });
    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean;
      plan?: AnalysisPlan;
      credits?: number | null;
      resetAt?: string | null;
      delayMs?: number;
      error?: string;
    } | null;

    if (!response.ok || !payload?.ok) {
      setStatus("locked");
      setPlan(payload?.plan ?? initialPlan);
      setCredits(payload?.credits ?? initialCredits);
      setResetAt(payload?.resetAt ?? initialResetAt);
      setMessage(payload?.error ?? "Unable to start the specialist analysis.");
      return;
    }

    setPlan(payload.plan ?? initialPlan);
    setCredits(payload.credits ?? initialCredits);
    setResetAt(payload.resetAt ?? initialResetAt);
    setRun({ id: Date.now(), delayMs: payload.delayMs ?? ANALYSIS_DELAY_MS.free });
  }, [userId, carId, initialPlan, initialCredits, initialResetAt]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void start();
  }, [start]);

  useEffect(() => {
    if (!run) return;
    setStatus("pending");
    setProgress(0);

    const started = performance.now();
    const progressTimer = window.setInterval(() => {
      setProgress(Math.min(99, ((performance.now() - started) / run.delayMs) * 100));
    }, 200);

    const completeTimer = window.setTimeout(() => {
      setIssues(generateSpecialistIssues(carId));
      setProgress(100);
      setStatus("complete");
    }, run.delayMs);

    return () => {
      window.clearInterval(progressTimer);
      window.clearTimeout(completeTimer);
    };
  }, [run, carId]);

  const rerun = useCallback(() => {
    if (status === "pending") return;
    void start();
  }, [status, start]);

  const value = useMemo(
    () => ({
      status,
      issues,
      progress,
      plan,
      credits,
      resetAt,
      message,
      isSignedIn: userId !== null,
      rerun,
    }),
    [status, issues, progress, plan, credits, resetAt, message, userId, rerun],
  );

  return (
    <SpecialistAnalysisContext.Provider value={value}>
      {children}
    </SpecialistAnalysisContext.Provider>
  );
}

export function useSpecialistAnalysis() {
  const context = useContext(SpecialistAnalysisContext);
  if (!context) {
    throw new Error("useSpecialistAnalysis must be used within SpecialistAnalysisProvider");
  }
  return context;
}

/** Used by the 3D viewer, which also appears on pages without the provider. */
export function useSpecialistAnalysisOptional() {
  return useContext(SpecialistAnalysisContext);
}