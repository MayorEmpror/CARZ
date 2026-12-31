"use client";

import { useState, useRef } from "react";
import { AlertTriangle, Check, History, Plus, Sparkles, X } from "lucide-react";
import { AddCarFormState } from "@/lib/types";
import { Addcars, editCars } from "@/lib/api/car";
import { compressImageToDataUrl } from "@/lib/vision/client-image";
import type { PhotoListingPayload } from "@/lib/vision/backups";

const BODY_TYPES = [
  "Sedan",
  "SUV",
  "Hatchback",
  "Coupe",
  "Convertible",
  "Truck",
  "Van",
];
const FUEL_TYPES = ["Petrol", "Diesel", "Electric", "Hybrid"];
const TRANSMISSIONS = ["Automatic", "Manual"];

type FormErrors = Partial<Record<keyof AddCarFormState, string>>;
type Props = {
  /** Optional pre-fill; the dashboard passes the signed-in owner. */
  user_id?: number;
};

interface PhotoItem {
  file: File;
  preview: string;
}

export default function AddCar({ user_id = 0 }: Props) {
  const initialForm: AddCarFormState = {
    owner_id: user_id,
    make: "",
    model: "",
    year: "",
    price: "",
    body_type: "",
    fuel_type: "",
    transmission: "",
    color: "",
    description: "",
  };

  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [form, setForm] = useState<AddCarFormState>(initialForm);
  const [errors, setErrors] = useState<FormErrors>({});
  const [aiFields, setAiFields] = useState<Set<keyof AddCarFormState>>(new Set());
  const [aiMeta, setAiMeta] = useState<{
    source: "live" | "backup";
    confidence: number;
    warnings: string[];
    modelUsed: string;
    fallbackReason?: string;
  } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [modelFile, setModelFile] = useState<File | null>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);

  function updateField<K extends keyof AddCarFormState>(
    key: K,
    value: AddCarFormState[K],
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
    if (aiFields.has(key)) {
      setAiFields((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    if (selected.length === 0) return;

    setPhotos((prev) => {
      const remaining = Math.max(0, 3 - prev.length);
      const added = selected.slice(0, remaining).map((file) => ({
        file,
        preview: URL.createObjectURL(file),
      }));
      return [...prev, ...added];
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removePhoto(idx: number) {
    setPhotos((prev) => {
      const item = prev[idx];
      if (item) URL.revokeObjectURL(item.preview);
      return prev.filter((_, i) => i !== idx);
    });
  }

  function handleModelChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (!selected.name.endsWith(".glb")) {
      setStatus("error");
      setStatusMessage("Only .glb files are allowed");
      return;
    }

    setModelFile(selected);
  }

  async function handleAnalyzePhotos(useBackup = false) {
    setStatus("idle");
    if (!useBackup && photos.length === 0) {
      setStatus("error");
      setStatusMessage("Upload at least one photo before running AI auto-fill.");
      return;
    }

    setAnalyzing(true);
    try {
      const compressed = useBackup
        ? []
        : await Promise.all(photos.map((p) => compressImageToDataUrl(p.file)));

      const res = await fetch("/api/vision/listing-from-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images: compressed, useBackup }),
      });

      const payload = (await res.json()) as PhotoListingPayload & { error?: string };
      if (!res.ok) {
        throw new Error(payload?.error || "Could not analyze listing photos.");
      }

      const filled = new Set<keyof AddCarFormState>();
      setForm((prev) => {
        const next = { ...prev };
        if (payload.make) {
          next.make = payload.make;
          filled.add("make");
        }
        if (payload.model) {
          next.model = payload.model;
          filled.add("model");
        }
        if (payload.year) {
          next.year = payload.year;
          filled.add("year");
        }
        if (payload.bodyType) {
          next.body_type = payload.bodyType;
          filled.add("body_type");
        }
        if (payload.color) {
          next.color = payload.color;
          filled.add("color");
        }
        if (payload.fuelType) {
          next.fuel_type = payload.fuelType;
          filled.add("fuel_type");
        }
        if (payload.transmission) {
          next.transmission = payload.transmission;
          filled.add("transmission");
        }
        if (payload.description) {
          next.description = payload.description;
          filled.add("description");
        }
        return next;
      });

      setAiFields(filled);
      setAiMeta({
        source: payload.source,
        confidence: payload.confidence,
        warnings: payload.warnings ?? [],
        modelUsed: payload.modelUsed,
        fallbackReason: payload.fallbackReason,
      });
      setErrors({});
    } catch (err) {
      setStatus("error");
      setStatusMessage(
        err instanceof Error ? err.message : "Failed to analyze photos.",
      );
    } finally {
      setAnalyzing(false);
    }
  }

  function validate(): FormErrors {
    const next: FormErrors = {};
    const currentYear = new Date().getFullYear();

    if (!form.make.trim()) next.make = "Enter a make";
    if (!form.model.trim()) next.model = "Enter a model";

    const yearNum = Number(form.year);
    if (!form.year) next.year = "Enter a year";
    else if (
      !Number.isInteger(yearNum) ||
      yearNum < 1900 ||
      yearNum > currentYear + 1
    ) {
      next.year = `Enter a year between 1900 and ${currentYear + 1}`;
    }

    const priceNum = Number(form.price);
    if (!form.price) next.price = "Enter a price";
    else if (Number.isNaN(priceNum) || priceNum <= 0)
      next.price = "Enter a valid price";

    if (!form.body_type) next.body_type = "Select a body type";
    if (!form.fuel_type) next.fuel_type = "Select a fuel type";
    if (!form.transmission) next.transmission = "Select a transmission";

    return next;
  }

  async function uploadImage(file: File) {
    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch("/api/upload", {
      method: "POST",
      body: formData,
    });

    if (!res.ok) throw new Error("Image upload failed");
    return res.json();
  }

  async function uploadModel(
    file: File,
    carId: number,
  ): Promise<{ url: string; imageUrl?: string }> {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("carId", String(carId));

    const res = await fetch("/api/upload-model", {
      method: "POST",
      body: formData,
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Model upload failed");
    }

    return data;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("idle");

    const nextErrors = validate();
    if (photos.length === 0) {
      setStatus("error");
      setStatusMessage("Add at least one photo of the car before submitting.");
      return;
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);

    try {
      const upload = await uploadImage(photos[0].file);
      const cleanColor = form.color?.trim() ?? "";
      const rawDesc = form.description?.trim() ?? "";
      const finalDescription =
        cleanColor && !rawDesc.toLowerCase().includes(cleanColor.toLowerCase())
          ? rawDesc
            ? `${rawDesc} Colour: ${cleanColor}.`
            : `Exterior colour: ${cleanColor}.`
          : rawDesc;

      const result = await Addcars({
        ...form,
        description: finalDescription,
        url: upload.url,
      });

      if (!result.success) {
        setStatus("error");
        setStatusMessage(result.message);
        return;
      }

      if (modelFile && result.car_id) {
        const model = await uploadModel(modelFile, result.car_id);
        await editCars(result.car_id, {
          model_path: model.url,
          ...(model.imageUrl ? { image_url: model.imageUrl } : {}),
        });
      }

      setStatus("success");
      setStatusMessage("Car added successfully");
      photos.forEach((p) => URL.revokeObjectURL(p.preview));
      setPhotos([]);
      setForm(initialForm);
      setAiFields(new Set());
      setAiMeta(null);
      setModelFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (modelInputRef.current) modelInputRef.current.value = "";
    } catch (err) {
      setStatus("error");
      setStatusMessage(
        err instanceof Error ? err.message : "Something went wrong.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-full items-start justify-center bg-black p-6 text-[#E8EAED]">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl space-y-5 rounded-2xl border border-white/10 bg-[#0f1218] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-white">List a car</h1>
            <p className="mt-1 text-sm text-[#8B9299]">
              Upload 1–3 photos and let AI draft the make, body type, colour, and description.
            </p>
          </div>
          {aiMeta && (
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                aiMeta.source === "backup"
                  ? "border-amber-400/30 bg-amber-500/15 text-amber-200"
                  : "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
              }`}
            >
              {aiMeta.source === "backup" ? (
                <History className="h-3 w-3" />
              ) : (
                <Check className="h-3 w-3" />
              )}
              {aiMeta.source === "backup" ? "Saved backup" : `${aiMeta.confidence}% match`}
            </span>
          )}
        </div>

        {/* Multi-photo upload strip */}
        <div>
          <label className="mb-2 block text-sm text-[#8B9299]">
            Photos <span className="text-[#5B6169]">(up to 3 — first photo is cover)</span>
          </label>

          <div className="grid grid-cols-3 gap-2.5">
            {photos.map((p, idx) => (
              <div
                key={`${p.file.name}-${idx}`}
                className="relative h-24 overflow-hidden rounded-xl border border-white/10 bg-[#1C2126]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.preview}
                  alt={`Listing photo ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                {idx === 0 && (
                  <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/75 px-2 py-0.5 text-[9px] font-semibold text-white">
                    Cover
                  </span>
                )}
                <button
                  type="button"
                  aria-label="Remove photo"
                  onClick={() => removePhoto(idx)}
                  className="absolute right-1.5 top-1.5 cursor-pointer rounded-full bg-black/70 p-1 text-neutral-200 hover:bg-black hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}

            {photos.length < 3 && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/15 bg-[#1C2126]/60 text-xs text-[#8B9299] transition hover:border-white/30 hover:text-white"
              >
                <Plus className="h-4 w-4" />
                <span>Add photo</span>
              </button>
            )}
          </div>

          <input
            id="car-photo"
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={analyzing || photos.length === 0}
              onClick={() => void handleAnalyzePhotos(false)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8ba3ff] to-[#6fcf97] px-3.5 py-2 text-xs font-bold text-[#0b0d14] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles className={`h-3.5 w-3.5 ${analyzing ? "animate-pulse" : ""}`} />
              {analyzing ? "Reading photos…" : "Auto-fill from photos"}
            </button>

            <button
              type="button"
              disabled={analyzing}
              onClick={() => void handleAnalyzePhotos(true)}
              className="cursor-pointer text-[11px] text-neutral-400 underline-offset-2 hover:text-neutral-200 hover:underline disabled:opacity-50"
            >
              Load backup demo
            </button>
          </div>
        </div>

        {/* AI Review Banner */}
        {aiMeta && (
          <div
            className={`space-y-1.5 rounded-xl border px-3.5 py-3 text-xs ${
              aiMeta.source === "backup"
                ? "border-amber-400/25 bg-amber-500/10 text-amber-100"
                : "border-emerald-400/25 bg-emerald-500/10 text-emerald-100"
            }`}
          >
            <p className="font-semibold">
              {aiMeta.source === "backup"
                ? "Saved backup draft loaded — verify every field below."
                : "AI pre-filled the highlighted fields — check before publishing."}
            </p>
            {aiMeta.fallbackReason && (
              <p className="text-[11px] opacity-80">{aiMeta.fallbackReason}</p>
            )}
            {aiMeta.warnings.length > 0 && (
              <ul className="mt-1 space-y-1 text-[11px] text-amber-200">
                {aiMeta.warnings.map((w, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* 3D model */}
        <div>
          <label className="mb-2 block text-sm text-[#8B9299]">
            3D model <span className="text-[#5B6169]">(optional, .glb)</span>
          </label>
          <label
            htmlFor="car-model"
            className="flex cursor-pointer items-center gap-4 rounded-xl border border-white/5 bg-[#1C2126] p-3 transition-colors hover:border-white/15"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#262C33] text-lg text-[#8B9299]">
              {modelFile ? "✓" : "+"}
            </div>
            <span className="flex-1 truncate text-sm text-[#8B9299]">
              {modelFile ? modelFile.name : "Choose a .glb file"}
            </span>
            {modelFile && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setModelFile(null);
                  if (modelInputRef.current) modelInputRef.current.value = "";
                }}
                className="shrink-0 text-xs text-[#8B9299] hover:text-[#E8EAED]"
              >
                Remove
              </button>
            )}
            <input
              id="car-model"
              ref={modelInputRef}
              type="file"
              accept=".glb"
              onChange={handleModelChange}
              className="hidden"
            />
          </label>
        </div>

        {/* Make / Model */}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Make" error={errors.make} aiFilled={aiFields.has("make")}>
            <input
              value={form.make}
              onChange={(e) => updateField("make", e.target.value)}
              placeholder="e.g. Toyota"
              className={inputClass(!!errors.make, aiFields.has("make"))}
            />
          </Field>
          <Field label="Model" error={errors.model} aiFilled={aiFields.has("model")}>
            <input
              value={form.model}
              onChange={(e) => updateField("model", e.target.value)}
              placeholder="e.g. Corolla"
              className={inputClass(!!errors.model, aiFields.has("model"))}
            />
          </Field>
        </div>

        {/* Year / Price */}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Year" error={errors.year} aiFilled={aiFields.has("year")}>
            <input
              type="number"
              inputMode="numeric"
              value={form.year}
              onChange={(e) => updateField("year", e.target.value)}
              placeholder="2022"
              className={inputClass(!!errors.year, aiFields.has("year"))}
            />
          </Field>
          <Field label="Purchase price" error={errors.price}>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[#8B9299]">
                €
              </span>
              <input
                type="number"
                inputMode="decimal"
                value={form.price}
                onChange={(e) => updateField("price", e.target.value)}
                placeholder="185,000"
                className={`${inputClass(!!errors.price, false)} pl-7`}
              />
            </div>
          </Field>
        </div>

        {/* Body type / Colour */}
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Body type"
            error={errors.body_type}
            aiFilled={aiFields.has("body_type")}
          >
            <select
              value={form.body_type}
              onChange={(e) => updateField("body_type", e.target.value)}
              className={selectClass(!!errors.body_type, aiFields.has("body_type"))}
            >
              <option value="" disabled>
                Select body type
              </option>
              {BODY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Exterior colour" aiFilled={aiFields.has("color")}>
            <input
              value={form.color ?? ""}
              onChange={(e) => updateField("color", e.target.value)}
              placeholder="e.g. Metallic Silver"
              className={inputClass(false, aiFields.has("color"))}
            />
          </Field>
        </div>

        {/* Fuel / Transmission */}
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Fuel type"
            error={errors.fuel_type}
            aiFilled={aiFields.has("fuel_type")}
          >
            <select
              value={form.fuel_type}
              onChange={(e) => updateField("fuel_type", e.target.value)}
              className={selectClass(!!errors.fuel_type, aiFields.has("fuel_type"))}
            >
              <option value="" disabled>
                Select
              </option>
              {FUEL_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Transmission"
            error={errors.transmission}
            aiFilled={aiFields.has("transmission")}
          >
            <select
              value={form.transmission}
              onChange={(e) => updateField("transmission", e.target.value)}
              className={selectClass(
                !!errors.transmission,
                aiFields.has("transmission"),
              )}
            >
              <option value="" disabled>
                Select
              </option>
              {TRANSMISSIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {/* Description */}
        <Field label="Description" aiFilled={aiFields.has("description")}>
          <textarea
            rows={3}
            value={form.description ?? ""}
            onChange={(e) => updateField("description", e.target.value)}
            placeholder="Describe condition, highlights, and trim details…"
            className={`${inputClass(false, aiFields.has("description"))} resize-none leading-relaxed`}
          />
        </Field>

        {status !== "idle" && (
          <div
            className={`rounded-lg px-3 py-2 text-sm ${
              status === "success"
                ? "border border-[#2E5240] bg-[#1E3A2E] text-[#6FCF97]"
                : "border border-[#523030] bg-[#3A1E1E] text-[#F28B82]"
            }`}
          >
            {statusMessage}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full cursor-pointer rounded-xl bg-[#6FCF97] py-3 font-semibold text-[#0B0E11] transition-colors hover:bg-[#5FBF88] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? "Adding car…" : "Add car"}
        </button>
      </form>
    </div>
  );
}

function Field({
  label,
  error,
  aiFilled = false,
  children,
}: {
  label: string;
  error?: string;
  aiFilled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label className="block text-sm text-[#8B9299]">{label}</label>
        {aiFilled && (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
            <Sparkles className="h-2.5 w-2.5" />
            AI
          </span>
        )}
      </div>
      {children}
      {error && <p className="mt-1 text-xs text-[#F28B82]">{error}</p>}
    </div>
  );
}

function inputClass(hasError: boolean, aiFilled: boolean) {
  return `w-full bg-[#1C2126] border rounded-xl px-3 py-2.5 text-sm text-[#E8EAED] placeholder:text-[#5B6169] outline-none transition-colors ${
    hasError
      ? "border-[#F28B82]/60 focus:border-[#F28B82]"
      : aiFilled
        ? "border-emerald-400/45 focus:border-emerald-400"
        : "border-white/5 focus:border-[#6FCF97]/60"
  }`;
}

function selectClass(hasError: boolean, aiFilled: boolean) {
  return `w-full bg-[#1C2126] border rounded-xl px-3 py-2.5 text-sm text-[#E8EAED] outline-none transition-colors appearance-none ${
    hasError
      ? "border-[#F28B82]/60 focus:border-[#F28B82]"
      : aiFilled
        ? "border-emerald-400/45 focus:border-emerald-400"
        : "border-white/5 focus:border-[#6FCF97]/60"
  }`;
}
