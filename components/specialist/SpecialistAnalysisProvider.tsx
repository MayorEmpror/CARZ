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
import {
  generateSpecialistIssues,
  type SpecialistAnalyst,
  type SpecialistIssue,
} from "@/lib/specialist/analysis";
import { ANALYSIS_DELAY_MS, type AnalysisPlan } from "@/lib/specialist/analysis-plan";
import { SPECIALISTS } from "@/lib/specialist/roster";
import { fetchRandomFace } from "@/lib/specialist/face";

type AnalysisStatus = "idle" | "pending" | "complete" | "locked";
type AnalysisStage = "idle" | "preparing" | "assigning" | "scanning" | "complete";

/** Demo-only count shown while the analyst is assigned. */
const ANALYST_VIEWERS = 12;
/** Brief pause so the assignment reads as a step, not an instant swap. */
const ASSIGNING_DELAY_MS = 2400;

type SpecialistAnalysisContextValue = {
  status: AnalysisStatus;
  stage: AnalysisStage;
  issues: SpecialistIssue[];
  progress: number;
  plan: AnalysisPlan;
  credits: number | null;
  resetAt: string | null;
  message: string;
  isSignedIn: boolean;
  userName: string | null;
  analyst: SpecialistAnalyst | null;
  userAvatarUrl: string | null;
  start: () => void;
};

const SpecialistAnalysisContext = createContext<SpecialistAnalysisContextValue | null>(null);

/**
 * Runs the specialist inspection after the user explicitly starts it.
 *
 * Flow: reserve a credit -> brief "assigning an analyst" loader -> pick an
 * analyst and fetch a portrait for the account holder -> scan the wireframe
 * -> results. The client asks the server to reserve the credit before the
 * timer starts, so the limit cannot be bypassed by re-mounting the panel.
 */
export function SpecialistAnalysisProvider({
  carId,
  userId,
  userName,
  initialPlan,
  initialCredits,
  initialResetAt,
  children,
}: {
  carId: number;
  userId: number | null;
  userName: string | null;
  initialPlan: AnalysisPlan;
  initialCredits: number | null;
  initialResetAt: string | null;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [stage, setStage] = useState<AnalysisStage>("idle");
  const [issues, setIssues] = useState<SpecialistIssue[]>([]);
  const [progress, setProgress] = useState(0);
  const [plan, setPlan] = useState<AnalysisPlan>(initialPlan);
  const [credits, setCredits] = useState<number | null>(initialCredits);
  const [resetAt, setResetAt] = useState<string | null>(initialResetAt);
  const [message, setMessage] = useState("");
  const [run, setRun] = useState<{ id: number; delayMs: number } | null>(null);
  const [analyst, setAnalyst] = useState<SpecialistAnalyst | null>(null);
  const [userAvatarUrl, setUserAvatarUrl] = useState<string | null>(null);
  const startInFlightRef = useRef(false);
  const faceRequestRef = useRef(0);
  const assigningTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (assigningTimerRef.current !== null) window.clearTimeout(assigningTimerRef.current);
    },
    [],
  );

  const start = useCallback(async () => {
    if (startInFlightRef.current) return;

    if (!userId) {
      setStatus("locked");
      setStage("idle");
      setPlan("free");
      setCredits(0);
      setResetAt(null);
      setMessage("Sign in to run a specialist analysis.");
      setAnalyst(null);
      setUserAvatarUrl(null);
      return;
    }

    startInFlightRef.current = true;
    setStatus("pending");
    setStage("preparing");
    setProgress(0);
    setIssues([]);
    setMessage("");
    setRun(null);
    setAnalyst(null);
    setUserAvatarUrl(null);

    try {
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
        setStage("idle");
        setPlan(payload?.plan ?? initialPlan);
        setCredits(payload?.credits ?? initialCredits);
        setResetAt(payload?.resetAt ?? initialResetAt);
        setMessage(payload?.error ?? "Unable to start the specialist analysis.");
        setAnalyst(null);
        setUserAvatarUrl(null);
        startInFlightRef.current = false;
        return;
      }

      setPlan(payload.plan ?? initialPlan);
      setCredits(payload.credits ?? initialCredits);
      setResetAt(payload.resetAt ?? initialResetAt);
      setStage("assigning");
      setMessage(
        `Assigning an analyst — ${ANALYST_VIEWERS} analysts are viewing your request`,
      );

      if (assigningTimerRef.current !== null) window.clearTimeout(assigningTimerRef.current);
      assigningTimerRef.current = window.setTimeout(() => {
        assigningTimerRef.current = null;

        const analystProfile = SPECIALISTS[Math.floor(Math.random() * SPECIALISTS.length)];
        setAnalyst({ name: analystProfile.name, role: analystProfile.role });
        setUserAvatarUrl(null);

        // The portrait is for the account holder, not the analyst. Fetch it
        // once per analysis and keep the data URL so re-renders don't swap faces.
        const faceRequest = faceRequestRef.current + 1;
        faceRequestRef.current = faceRequest;
        void fetchRandomFace().then((avatarUrl) => {
          if (faceRequest !== faceRequestRef.current) return;
          setUserAvatarUrl(avatarUrl);
        });

        setStage("scanning");
        setRun({ id: Date.now(), delayMs: payload.delayMs ?? ANALYSIS_DELAY_MS.free });
      }, ASSIGNING_DELAY_MS);
    } catch {
      setStatus("locked");
      setStage("idle");
      setMessage("Unable to start the specialist analysis.");
      setAnalyst(null);
      setUserAvatarUrl(null);
      startInFlightRef.current = false;
    }
  }, [userId, carId, initialPlan, initialCredits, initialResetAt]);

  useEffect(() => {
    if (!run) return;
    setStage("scanning");
    setProgress(0);

    const started = performance.now();
    const progressTimer = window.setInterval(() => {
      setProgress(Math.min(99, ((performance.now() - started) / run.delayMs) * 100));
    }, 200);

    const completeTimer = window.setTimeout(() => {
      setIssues(generateSpecialistIssues(carId));
      setProgress(100);
      setStatus("complete");
      setStage("complete");
      startInFlightRef.current = false;
    }, run.delayMs);

    return () => {
      window.clearInterval(progressTimer);
      window.clearTimeout(completeTimer);
    };
  }, [run, carId]);

  const value = useMemo(
    () => ({
      status,
      stage,
      issues,
      progress,
      plan,
      credits,
      resetAt,
      message,
      isSignedIn: userId !== null,
      userName,
      analyst,
      userAvatarUrl,
      start,
    }),
    [
      status,
      stage,
      issues,
      progress,
      plan,
      credits,
      resetAt,
      message,
      userId,
      userName,
      analyst,
      userAvatarUrl,
      start,
    ],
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