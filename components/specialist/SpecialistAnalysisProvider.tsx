"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { generateSpecialistIssues, type SpecialistIssue } from "@/lib/specialist/analysis";

type AnalysisStatus = "pending" | "complete";

type SpecialistAnalysisContextValue = {
  status: AnalysisStatus;
  issues: SpecialistIssue[];
  progress: number;
  rerun: () => void;
};

const SpecialistAnalysisContext = createContext<SpecialistAnalysisContextValue | null>(null);

/**
 * Simulates the specialist inspection for a car.
 *
 * The page starts pending and stays pending for a short, per-car delay, then
 * assigns random findings. This keeps the exhibition demo self-contained:
 * no backend job, no API key, and the wireframe updates as soon as the
 * "analysis" finishes.
 */
export function SpecialistAnalysisProvider({
  carId,
  createdAt,
  delayMs = 9000,
  children,
}: {
  carId: number;
  createdAt: string | Date;
  delayMs?: number;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<AnalysisStatus>("pending");
  const [issues, setIssues] = useState<SpecialistIssue[]>([]);
  const [progress, setProgress] = useState(0);
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    setStatus("pending");
    setIssues([]);
    setProgress(0);

    const started = performance.now();
    const progressTimer = window.setInterval(() => {
      const elapsed = performance.now() - started;
      setProgress(Math.min(99, (elapsed / delayMs) * 100));
    }, 200);

    const completeTimer = window.setTimeout(() => {
      setIssues(generateSpecialistIssues(carId));
      setProgress(100);
      setStatus("complete");
    }, delayMs);

    return () => {
      window.clearInterval(progressTimer);
      window.clearTimeout(completeTimer);
    };
  }, [carId, createdAt, delayMs, runId]);

  const rerun = useCallback(() => setRunId((value) => value + 1), []);

  const value = useMemo(
    () => ({ status, issues, progress, rerun }),
    [status, issues, progress, rerun],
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