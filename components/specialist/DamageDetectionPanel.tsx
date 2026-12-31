"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCheck,
  Eye,
  EyeOff,
  History,
  MapPin,
  RotateCcw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import type { IssueSeverity } from "@/lib/specialist/analysis";
import {
  CAR_ZONES,
  DAMAGE_TYPE_LABELS,
  ZONE_META,
  type CarZone,
} from "@/lib/vision/car-zones";
import { compressImageToDataUrl } from "@/lib/vision/client-image";
import type { DamageReportPayload } from "@/lib/vision/backups";
import { useSpecialistAnalysis } from "./SpecialistAnalysisProvider";

interface UploadedSlot {
  file: File;
  previewUrl: string;
  sizeLabel: string;
}

const ANGLES = ["Auto-detect", "Front", "Rear", "Left side", "Right side", "Interior"] as const;

const SEVERITY_STYLES: Record<
  IssueSeverity,
  { accent: string; badge: string; dot: string; label: string }
> = {
  minor: {
    accent: "border-l-yellow-400",
    badge: "bg-yellow-400/12 text-yellow-200 border-yellow-400/25",
    dot: "bg-yellow-300",
    label: "Minor",
  },
  moderate: {
    accent: "border-l-orange-400",
    badge: "bg-orange-400/12 text-orange-200 border-orange-400/25",
    dot: "bg-orange-400",
    label: "Moderate",
  },
  severe: {
    accent: "border-l-red-500",
    badge: "bg-red-500/12 text-red-200 border-red-500/30",
    dot: "bg-red-400",
    label: "Severe",
  },
};

const RISK_STYLES = {
  clear: {
    label: "Clear",
    className: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    icon: ShieldCheck,
  },
  low: {
    label: "Low risk",
    className: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    icon: ShieldCheck,
  },
  moderate: {
    label: "Moderate risk",
    className: "bg-amber-500/15 text-amber-200 border-amber-500/30",
    icon: ShieldAlert,
  },
  high: {
    label: "High risk",
    className: "bg-red-500/15 text-red-200 border-red-500/30",
    icon: AlertTriangle,
  },
} as const;

const SCAN_STEPS = [
  "Compressing and aligning photos…",
  "Comparing body panels for new scratches & dents…",
  "Mapping detections to 3D car zones…",
];

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function DamageDetectionPanel({
  carId,
  carName,
}: {
  carId: number;
  carName: string;
}) {
  const {
    findings,
    activeIssueId,
    setActiveIssueId,
    showPendingOn3d,
    setShowPendingOn3d,
    reportMeta,
    hasSavedLocalReport,
    applyVisionReport,
    restoreSavedLocalReport,
    confirmFinding,
    dismissFinding,
    restoreFinding,
    confirmAllNew,
    updateFindingZone,
    clearReport,
  } = useSpecialistAnalysis();

  const [mode, setMode] = useState<"compare" | "single">("compare");
  const [angle, setAngle] = useState<(typeof ANGLES)[number]>("Auto-detect");
  const [pickup, setPickup] = useState<UploadedSlot | null>(null);
  const [dropoff, setDropoff] = useState<UploadedSlot | null>(null);
  const [dragTarget, setDragTarget] = useState<"pickup" | "return" | null>(null);

  const [scanning, setScanning] = useState(false);
  const [scanStep, setScanStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "new" | "confirmed" | "dismissed">("all");

  const pickupInputRef = useRef<HTMLInputElement>(null);
  const returnInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (pickup?.previewUrl) URL.revokeObjectURL(pickup.previewUrl);
      if (dropoff?.previewUrl) URL.revokeObjectURL(dropoff.previewUrl);
    };
  }, [pickup?.previewUrl, dropoff?.previewUrl]);

  useEffect(() => {
    if (!scanning) {
      setScanStep(0);
      return;
    }
    const timer = window.setInterval(() => {
      setScanStep((prev) => Math.min(SCAN_STEPS.length - 1, prev + 1));
    }, 1500);
    return () => window.clearInterval(timer);
  }, [scanning]);

  const setSlotFile = useCallback((target: "pickup" | "return", file: File | null) => {
    setError(null);
    if (!file) {
      if (target === "pickup") setPickup(null);
      else setDropoff(null);
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("Please upload a JPEG, PNG, or WebP photo.");
      return;
    }
    const slot: UploadedSlot = {
      file,
      previewUrl: URL.createObjectURL(file),
      sizeLabel: formatBytes(file.size),
    };
    if (target === "pickup") setPickup(slot);
    else setDropoff(slot);
  }, []);

  const counts = useMemo(() => {
    let newCount = 0;
    let preExistingCount = 0;
    let confirmedCount = 0;
    let pendingNewCount = 0;
    let dismissedCount = 0;

    for (const f of findings) {
      if (f.status === "dismissed") dismissedCount += 1;
      else if (f.status === "confirmed") confirmedCount += 1;
      if (f.isNew !== false) {
        newCount += 1;
        if (f.status === "pending") pendingNewCount += 1;
      } else {
        preExistingCount += 1;
      }
    }
    return { newCount, preExistingCount, confirmedCount, pendingNewCount, dismissedCount };
  }, [findings]);

  const filteredFindings = useMemo(() => {
    return findings.filter((f) => {
      if (filter === "dismissed") return f.status === "dismissed";
      if (f.status === "dismissed") return false;
      if (filter === "new") return f.isNew !== false;
      if (filter === "confirmed") return f.status === "confirmed";
      return true;
    });
  }, [findings, filter]);

  async function runScan(useBackup = false) {
    setError(null);
    if (!useBackup && !pickup && !dropoff) {
      setError(
        mode === "compare"
          ? "Add a pickup and/or return photo to compare."
          : "Upload a vehicle photo to inspect.",
      );
      return;
    }

    setScanning(true);
    setScanStep(0);

    try {
      const [pickupImage, returnImage] = useBackup
        ? [undefined, undefined]
        : await Promise.all([
            mode === "compare" && pickup ? compressImageToDataUrl(pickup.file) : undefined,
            dropoff ? compressImageToDataUrl(dropoff.file) : undefined,
          ]);

      const res = await fetch("/api/vision/damage-detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          carId,
          carName,
          viewAngle: angle,
          pickupImage,
          returnImage,
          useBackup,
        }),
      });

      const payload = (await res.json()) as DamageReportPayload & { error?: string };
      if (!res.ok) {
        throw new Error(payload?.error || "Could not analyze photos.");
      }

      applyVisionReport(payload);
      setFilter("all");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Photo scan failed.");
    } finally {
      setScanning(false);
    }
  }

  const riskStyle = reportMeta ? RISK_STYLES[reportMeta.overallRisk] : null;
  const RiskIcon = riskStyle?.icon ?? ShieldCheck;

  return (
    <section className="overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-[#131722] to-[#0d1017] shadow-[0_16px_48px_rgba(0,0,0,0.45)]">
      {/* Studio Header */}
      <div className="border-b border-white/[0.08] px-4 py-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500/25 to-emerald-500/20 text-indigo-300 ring-1 ring-white/10">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold tracking-tight text-white">
                AI Damage Check
              </h3>
              <p className="text-[11px] text-neutral-400">
                Review flags before pinning to 3D
              </p>
            </div>
          </div>

          {scanning ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-1 text-[10px] font-medium text-indigo-200">
              <ScanLine className="h-3 w-3 animate-pulse" />
              Scanning
            </span>
          ) : reportMeta ? (
            reportMeta.source === "backup" ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/15 px-2.5 py-1 text-[10px] font-medium text-amber-200">
                <History className="h-3 w-3" />
                Backup
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-medium text-emerald-200">
                <Check className="h-3 w-3" />
                Live AI
              </span>
            )
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] font-medium text-neutral-400">
              Ready
            </span>
          )}
        </div>

        {/* Mode Switcher */}
        <div className="mt-3 grid grid-cols-2 rounded-xl border border-white/[0.06] bg-black/35 p-1">
          <button
            type="button"
            onClick={() => setMode("compare")}
            className={`cursor-pointer rounded-lg py-1.5 text-[11px] font-medium transition ${
              mode === "compare"
                ? "bg-white text-neutral-950 shadow-sm"
                : "text-neutral-400 hover:text-white"
            }`}
          >
            Pickup vs Return
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("single");
              setPickup(null);
            }}
            className={`cursor-pointer rounded-lg py-1.5 text-[11px] font-medium transition ${
              mode === "single"
                ? "bg-white text-neutral-950 shadow-sm"
                : "text-neutral-400 hover:text-white"
            }`}
          >
            Single Photo
          </button>
        </div>
      </div>

      {/* Upload Dropzones */}
      <div className="space-y-3 px-4 py-4">
        <div className={`grid gap-2.5 ${mode === "compare" ? "grid-cols-2" : "grid-cols-1"}`}>
          {mode === "compare" && (
            <PhotoDropSlot
              label="Pickup (Before)"
              hint="Baseline condition"
              accent="emerald"
              slot={pickup}
              isDragging={dragTarget === "pickup"}
              inputRef={pickupInputRef}
              onDragOver={() => setDragTarget("pickup")}
              onDragLeave={() => setDragTarget(null)}
              onFile={(file) => {
                setDragTarget(null);
                setSlotFile("pickup", file);
              }}
              onClear={() => {
                setSlotFile("pickup", null);
                if (pickupInputRef.current) pickupInputRef.current.value = "";
              }}
            />
          )}

          <PhotoDropSlot
            label={mode === "compare" ? "Return (After)" : "Vehicle Photo"}
            hint={mode === "compare" ? "Check for new marks" : "Check visible damage"}
            accent="indigo"
            slot={dropoff}
            isDragging={dragTarget === "return"}
            inputRef={returnInputRef}
            onDragOver={() => setDragTarget("return")}
            onDragLeave={() => setDragTarget(null)}
            onFile={(file) => {
              setDragTarget(null);
              setSlotFile("return", file);
            }}
            onClear={() => {
              setSlotFile("return", null);
              if (returnInputRef.current) returnInputRef.current.value = "";
            }}
          />
        </div>

        {/* Angle hint chips */}
        <div>
          <p className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-neutral-500">
            Angle hint (optional)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {ANGLES.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAngle(a)}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-[10px] font-medium transition ${
                  angle === a
                    ? "border-indigo-400/50 bg-indigo-500/15 text-indigo-200"
                    : "border-white/[0.08] bg-white/[0.02] text-neutral-400 hover:border-white/20 hover:text-white"
                }`}
              >
                {a}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Primary Action Row */}
        <div className="space-y-2">
          <button
            type="button"
            disabled={scanning}
            onClick={() => void runScan(false)}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#8ba3ff] to-[#6fcf97] py-2.5 text-xs font-bold text-[#0b0d14] shadow-lg shadow-indigo-500/10 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {scanning ? (
              <>
                <ScanLine className="h-3.5 w-3.5 animate-pulse" />
                Analyzing photos…
              </>
            ) : (
              <>
                <Camera className="h-3.5 w-3.5" />
                {mode === "compare" ? "Scan for new damage" : "Inspect photo"}
              </>
            )}
          </button>

          <div className="flex items-center justify-between gap-2 text-[11px]">
            <button
              type="button"
              disabled={scanning}
              onClick={() => void runScan(true)}
              className="cursor-pointer text-neutral-400 underline-offset-2 transition hover:text-neutral-200 hover:underline disabled:opacity-50"
            >
              Load backup demo
            </button>
            {hasSavedLocalReport && (
              <button
                type="button"
                disabled={scanning}
                onClick={() => restoreSavedLocalReport()}
                className="inline-flex cursor-pointer items-center gap-1 text-indigo-300 transition hover:text-indigo-200 disabled:opacity-50"
              >
                <History className="h-3 w-3" />
                Last saved
              </button>
            )}
            {reportMeta && (
              <button
                type="button"
                disabled={scanning}
                onClick={clearReport}
                className="inline-flex cursor-pointer items-center gap-1 text-neutral-500 transition hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Scanning progress shimmer */}
        {scanning && (
          <div className="rounded-xl border border-indigo-400/20 bg-indigo-500/[0.06] p-3">
            <div className="flex items-center gap-2 text-[11px] font-medium text-indigo-200">
              <ScanLine className="h-3.5 w-3.5 animate-pulse" />
              {SCAN_STEPS[scanStep]}
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-emerald-400 transition-all duration-500"
                style={{ width: `${Math.min(92, (scanStep + 1) * 30)}%` }}
              />
            </div>
          </div>
        )}

        {/* Report Summary + Review Cards */}
        {reportMeta && !scanning && (
          <div className="space-y-3 border-t border-white/[0.08] pt-3">
            {reportMeta.source === "backup" && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
                <span className="font-semibold">Saved backup result:</span>{" "}
                {reportMeta.fallbackReason || "Live vision API unavailable — showing demo backup."}
              </div>
            )}

            {/* Risk + counters */}
            <div className="rounded-xl border border-white/[0.08] bg-black/30 p-3">
              <div className="flex items-center justify-between gap-2">
                {riskStyle && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${riskStyle.className}`}
                  >
                    <RiskIcon className="h-3 w-3" />
                    {riskStyle.label}
                  </span>
                )}
                <span className="text-[10px] text-neutral-500">
                  {reportMeta.source === "live" ? reportMeta.model : "offline backup"}
                </span>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-neutral-200">
                {reportMeta.summary}
              </p>

              <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-lg bg-white/[0.04] py-1.5">
                  <p className="text-sm font-bold text-white">{counts.newCount}</p>
                  <p className="text-[9.5px] text-neutral-400">New flags</p>
                </div>
                <div className="rounded-lg bg-white/[0.04] py-1.5">
                  <p className="text-sm font-bold text-neutral-300">{counts.preExistingCount}</p>
                  <p className="text-[9.5px] text-neutral-400">Pre-existing</p>
                </div>
                <div className="rounded-lg bg-emerald-500/10 py-1.5 ring-1 ring-emerald-500/20">
                  <p className="text-sm font-bold text-emerald-300">{counts.confirmedCount}</p>
                  <p className="text-[9.5px] text-emerald-300/80">Pinned on 3D</p>
                </div>
              </div>

              {/* 3D Preview Toggle + Confirm All */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                <button
                  type="button"
                  onClick={() => setShowPendingOn3d(!showPendingOn3d)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-medium transition ${
                    showPendingOn3d
                      ? "border-cyan-400/40 bg-cyan-500/15 text-cyan-200"
                      : "border-white/10 bg-white/[0.03] text-neutral-400 hover:text-white"
                  }`}
                >
                  {showPendingOn3d ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                  Preview pending on 3D
                </button>

                {counts.pendingNewCount > 0 && (
                  <button
                    type="button"
                    onClick={confirmAllNew}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
                  >
                    <CheckCheck className="h-3 w-3" />
                    Confirm all new ({counts.pendingNewCount})
                  </button>
                )}
              </div>
            </div>

            {/* Filter tabs */}
            {findings.length > 0 && (
              <div className="flex items-center gap-1 text-[10px]">
                {(
                  [
                    { id: "all", label: `Active (${findings.length - counts.dismissedCount})` },
                    { id: "new", label: `New (${counts.newCount})` },
                    { id: "confirmed", label: `3D (${counts.confirmedCount})` },
                    { id: "dismissed", label: `Hidden (${counts.dismissedCount})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFilter(item.id)}
                    className={`cursor-pointer rounded-full px-2.5 py-1 font-medium transition ${
                      filter === item.id
                        ? "bg-white text-neutral-950"
                        : "bg-white/[0.04] text-neutral-400 hover:text-white"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            {/* Finding cards */}
            {filteredFindings.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-neutral-400">
                {findings.length === 0
                  ? "No exterior damage detected in these photos."
                  : "No findings in this filter."}
              </div>
            ) : (
              <ul className="space-y-2.5">
                {filteredFindings.map((finding) => {
                  const sev = SEVERITY_STYLES[finding.severity];
                  const isActive = activeIssueId === finding.id;
                  const isConfirmed = finding.status === "confirmed";
                  const isDismissed = finding.status === "dismissed";
                  const typeLabel = finding.damageType
                    ? DAMAGE_TYPE_LABELS[finding.damageType]
                    : "Issue";

                  return (
                    <li
                      key={finding.id}
                      onClick={() => setActiveIssueId(finding.id)}
                      className={`cursor-pointer rounded-xl border border-l-4 bg-black/30 p-3 transition ${sev.accent} ${
                        isActive
                          ? "border-white/30 bg-white/[0.05] shadow-md"
                          : "border-white/[0.08] hover:border-white/20"
                      }`}
                    >
                      {/* Title + badges */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                                finding.isNew !== false
                                  ? "border-rose-400/35 bg-rose-500/15 text-rose-200"
                                  : "border-white/15 bg-white/[0.06] text-neutral-300"
                              }`}
                            >
                              {finding.isNew !== false ? "New" : "Pre-existing"}
                            </span>
                            <span
                              className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${sev.badge}`}
                            >
                              {sev.label} · {typeLabel}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs font-semibold text-white">
                            {finding.title}
                          </p>
                        </div>

                        {isConfirmed && (
                          <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
                            On 3D
                          </span>
                        )}
                      </div>

                      <p className="mt-1 text-[11px] leading-relaxed text-neutral-300">
                        {finding.description}
                      </p>

                      {/* Confidence bar + repair estimate */}
                      <div className="mt-2.5 flex items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="shrink-0 text-[10px] text-neutral-500">
                            Confidence {finding.confidence ?? 0}%
                          </span>
                          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full rounded-full bg-indigo-400"
                              style={{ width: `${Math.min(100, finding.confidence ?? 0)}%` }}
                            />
                          </div>
                        </div>
                        {finding.estimatedRepair && (
                          <span className="shrink-0 text-[10px] font-medium text-neutral-300">
                            {finding.estimatedRepair}
                          </span>
                        )}
                      </div>

                      {/* 3D zone selector */}
                      <div
                        className="mt-2.5 flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <MapPin className="h-3 w-3 shrink-0 text-neutral-500" />
                        <select
                          aria-label="3D pin location"
                          value={finding.zone ?? "front_bumper"}
                          onChange={(e) =>
                            updateFindingZone(finding.id, e.target.value as CarZone)
                          }
                          className="w-full rounded-lg border border-white/10 bg-[#0d1017] px-2 py-1 text-[10.5px] text-neutral-200 outline-none focus:border-indigo-400/60"
                        >
                          {CAR_ZONES.map((z) => (
                            <option key={z} value={z}>
                              {ZONE_META[z].label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Human confirmation actions */}
                      <div
                        className="mt-2.5 flex items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isDismissed ? (
                          <button
                            type="button"
                            onClick={() => restoreFinding(finding.id)}
                            className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] py-1.5 text-[10.5px] font-medium text-white hover:bg-white/10"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Restore for review
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                isConfirmed
                                  ? restoreFinding(finding.id)
                                  : confirmFinding(finding.id)
                              }
                              className={`flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg py-1.5 text-[10.5px] font-semibold transition ${
                                isConfirmed
                                  ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                                  : "bg-emerald-500 text-[#0b0d14] hover:bg-emerald-400"
                              }`}
                            >
                              <Check className="h-3 w-3" />
                              {isConfirmed ? "Confirmed on 3D" : "Confirm → 3D"}
                            </button>
                            <button
                              type="button"
                              onClick={() => dismissFinding(finding.id)}
                              className="cursor-pointer rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[10.5px] text-neutral-300 transition hover:border-white/25 hover:text-white"
                            >
                              Dismiss
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function PhotoDropSlot({
  label,
  hint,
  accent,
  slot,
  isDragging,
  inputRef,
  onDragOver,
  onDragLeave,
  onFile,
  onClear,
}: {
  label: string;
  hint: string;
  accent: "emerald" | "indigo";
  slot: UploadedSlot | null;
  isDragging: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onDragOver: () => void;
  onDragLeave: () => void;
  onFile: (file: File | null) => void;
  onClear: () => void;
}) {
  const borderClass = isDragging
    ? accent === "emerald"
      ? "border-emerald-400 bg-emerald-500/10"
      : "border-indigo-400 bg-indigo-500/10"
    : "border-white/10 bg-black/35 hover:border-white/25";

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver();
      }}
      onDragLeave={onDragLeave}
      onDrop={(e) => {
        e.preventDefault();
        const dropped = e.dataTransfer.files?.[0] ?? null;
        onFile(dropped);
      }}
      className={`relative overflow-hidden rounded-xl border border-dashed transition ${borderClass}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
        className="hidden"
      />

      {slot ? (
        <div className="relative h-28 w-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={slot.previewUrl}
            alt={label}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/35" />
          <span
            className={`absolute left-2 top-2 rounded-full px-1.5 py-0.5 text-[9px] font-semibold backdrop-blur ${
              accent === "emerald"
                ? "bg-emerald-500/80 text-black"
                : "bg-indigo-400/90 text-black"
            }`}
          >
            {label}
          </span>
          <button
            type="button"
            aria-label={`Remove ${label}`}
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
            className="absolute right-1.5 top-1.5 cursor-pointer rounded-full bg-black/70 p-1 text-neutral-200 backdrop-blur hover:bg-black hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="absolute bottom-1.5 left-2 right-2 flex cursor-pointer items-center justify-between text-[9.5px] text-neutral-200"
          >
            <span className="truncate">{slot.sizeLabel}</span>
            <span className="underline">Replace</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex h-28 w-full cursor-pointer flex-col items-center justify-center gap-1 p-2 text-center"
        >
          <div
            className={`flex h-7 w-7 items-center justify-center rounded-lg ${
              accent === "emerald"
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-indigo-500/15 text-indigo-300"
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
          </div>
          <p className="text-[11px] font-semibold text-neutral-100">{label}</p>
          <p className="text-[9.5px] text-neutral-500">{hint}</p>
        </button>
      )}
    </div>
  );
}
