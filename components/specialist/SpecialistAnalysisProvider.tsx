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
import { getZonePosition, type CarZone } from "@/lib/vision/car-zones";
import type { DamageReportPayload } from "@/lib/vision/backups";

type AnalysisStatus = "idle" | "pending" | "complete" | "locked";
type AnalysisStage = "idle" | "preparing" | "assigning" | "scanning" | "complete";

export interface DamageReportMeta {
  summary: string;
  overallRisk: "clear" | "low" | "moderate" | "high";
  source: "live" | "backup";
  model: string;
  fallbackReason?: string;
  scannedAt: string;
}

const BACKUP_STORAGE_PREFIX = "autolink_damage_backup_";
const ANALYST_VIEWERS = 12;
const ASSIGNING_DELAY_MS = 2400;

type SpecialistAnalysisContextValue = {
  status: AnalysisStatus;
  stage: AnalysisStage;
  /** Issues currently plotted on the 3D model (confirmed only unless preview toggle is on). */
  issues: SpecialistIssue[];
  /** All detected findings awaiting human review, confirmed, or dismissed. */
  findings: SpecialistIssue[];
  activeIssueId: string | null;
  setActiveIssueId: (id: string | null) => void;
  showPendingOn3d: boolean;
  setShowPendingOn3d: (value: boolean) => void;
  reportMeta: DamageReportMeta | null;
  hasSavedLocalReport: boolean;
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
  applyVisionReport: (payload: DamageReportPayload) => void;
  restoreSavedLocalReport: () => boolean;
  confirmFinding: (id: string) => void;
  dismissFinding: (id: string) => void;
  restoreFinding: (id: string) => void;
  confirmAllNew: () => void;
  updateFindingZone: (id: string, zone: CarZone) => void;
  clearReport: () => void;
};

const SpecialistAnalysisContext = createContext<SpecialistAnalysisContextValue | null>(null);

function mapPayloadToIssues(carId: number, payload: DamageReportPayload): SpecialistIssue[] {
  const zoneCounts = new Map<CarZone, number>();
  return payload.findings.map((f, index) => {
    const seen = zoneCounts.get(f.zone) ?? 0;
    zoneCounts.set(f.zone, seen + 1);
    return {
      id: `${carId}-ai-${Date.now()}-${index + 1}`,
      severity: f.severity,
      title: f.title,
      description: f.description,
      position: getZonePosition(f.zone, seen),
      zone: f.zone,
      damageType: f.damageType,
      confidence: f.confidence,
      isNew: f.isNew,
      photoSource: f.photoSource,
      estimatedRepair: f.estimatedRepair,
      // Findings always start pending so a human confirms before placing on the 3D car.
      status: "pending",
      source: payload.source === "backup" ? "backup" : "ai_damage",
    };
  });
}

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
  const [findings, setFindings] = useState<SpecialistIssue[]>([]);
  const [activeIssueId, setActiveIssueId] = useState<string | null>(null);
  const [showPendingOn3d, setShowPendingOn3d] = useState(false);
  const [reportMeta, setReportMeta] = useState<DamageReportMeta | null>(null);
  const [hasSavedLocalReport, setHasSavedLocalReport] = useState(false);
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

  const storageKey = `${BACKUP_STORAGE_PREFIX}${carId}`;

  useEffect(() => {
    try {
      setHasSavedLocalReport(Boolean(window.localStorage.getItem(storageKey)));
    } catch {
      setHasSavedLocalReport(false);
    }
  }, [storageKey]);

  useEffect(
    () => () => {
      if (assigningTimerRef.current !== null) window.clearTimeout(assigningTimerRef.current);
    },
    [],
  );

  // Only confirmed findings land on the 3D model unless the reviewer enables pending preview.
  const issues = useMemo(
    () =>
      findings.filter((item) => {
        if (item.status === "dismissed") return false;
        if (item.status === "confirmed" || item.status === undefined) return true;
        return showPendingOn3d;
      }),
    [findings, showPendingOn3d],
  );

  const applyVisionReport = useCallback(
    (payload: DamageReportPayload) => {
      const mapped = mapPayloadToIssues(carId, payload);
      const meta: DamageReportMeta = {
        summary: payload.summary,
        overallRisk: payload.overallRisk,
        source: payload.source,
        model: payload.model,
        fallbackReason: payload.fallbackReason,
        scannedAt: new Date().toISOString(),
      };
      setFindings(mapped);
      setReportMeta(meta);
      setActiveIssueId(mapped[0]?.id ?? null);
      setStatus("complete");
      setStage("complete");
      setProgress(100);
      setMessage("");

      // Save the latest report locally as a reliable offline/demo backup.
      try {
        window.localStorage.setItem(storageKey, JSON.stringify({ payload, savedAt: meta.scannedAt }));
        setHasSavedLocalReport(true);
      } catch {
        // Ignore storage quota issues.
      }
    },
    [carId, storageKey],
  );

  const restoreSavedLocalReport = useCallback((): boolean => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { payload?: DamageReportPayload };
      if (!parsed?.payload) return false;
      applyVisionReport({
        ...parsed.payload,
        source: "backup",
        fallbackReason: "Loaded from your last saved inspection on this device.",
      });
      return true;
    } catch {
      return false;
    }
  }, [storageKey, applyVisionReport]);

  const confirmFinding = useCallback((id: string) => {
    setFindings((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status: "confirmed" } : item)),
    );
    setActiveIssueId(id);
  }, []);

  const dismissFinding = useCallback((id: string) => {
    setFindings((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status: "dismissed" } : item)),
    );
    setActiveIssueId((curr) => (curr === id ? null : curr));
  }, []);

  const restoreFinding = useCallback((id: string) => {
    setFindings((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status: "pending" } : item)),
    );
  }, []);

  const confirmAllNew = useCallback(() => {
    setFindings((prev) =>
      prev.map((item) =>
        item.status === "pending" && item.isNew !== false
          ? { ...item, status: "confirmed" }
          : item,
      ),
    );
  }, []);

  const updateFindingZone = useCallback((id: string, zone: CarZone) => {
    setFindings((prev) => {
      const existingInZone = prev.filter((i) => i.id !== id && i.zone === zone).length;
      return prev.map((item) =>
        item.id === id
          ? { ...item, zone, position: getZonePosition(zone, existingInZone) }
          : item,
      );
    });
    setActiveIssueId(id);
  }, []);

  const clearReport = useCallback(() => {
    setFindings([]);
    setReportMeta(null);
    setActiveIssueId(null);
    setStatus("idle");
    setStage("idle");
    setProgress(0);
    setMessage("");
  }, []);

  // Legacy manual simulation trigger retained for compatibility.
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
    setFindings([]);
    setReportMeta(null);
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
      setFindings(
        generateSpecialistIssues(carId).map((item) => ({ ...item, status: "confirmed" })),
      );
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
      findings,
      activeIssueId,
      setActiveIssueId,
      showPendingOn3d,
      setShowPendingOn3d,
      reportMeta,
      hasSavedLocalReport,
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
      applyVisionReport,
      restoreSavedLocalReport,
      confirmFinding,
      dismissFinding,
      restoreFinding,
      confirmAllNew,
      updateFindingZone,
      clearReport,
    }),
    [
      status,
      stage,
      issues,
      findings,
      activeIssueId,
      showPendingOn3d,
      reportMeta,
      hasSavedLocalReport,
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
      applyVisionReport,
      restoreSavedLocalReport,
      confirmFinding,
      dismissFinding,
      restoreFinding,
      confirmAllNew,
      updateFindingZone,
      clearReport,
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

export function useSpecialistAnalysisOptional() {
  return useContext(SpecialistAnalysisContext);
}
