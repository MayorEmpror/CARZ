"use client";

import { useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { formatCurrency } from "@/lib/format";

interface AddOn {
  id: string;
  label: string;
  price: number;
}

const ADDONS: AddOn[] = [
  { id: "warranty", label: "Extended warranty, 3 years", price: 1200 },
  { id: "paint", label: "Premium paint protection", price: 650 },
  { id: "tint", label: "Ceramic window tint", price: 400 },
  { id: "roadside", label: "Roadside assistance, 2 years", price: 250 },
];

const TERMS = [
  { months: 36 as const, rate: 0.04, label: "36 months" },
  { months: 60 as const, rate: 0.06, label: "60 months" },
];

export default function PurchasePanel({ basePrice }: { basePrice: number }) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [termMonths, setTermMonths] = useState<36 | 60>(60);
  const [reserved, setReserved] = useState(false);

  const toggleAddon = (id: string) => {
    setReserved(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const calculation = useMemo(() => {
    const addonsTotal = ADDONS.filter((a) => selectedIds.includes(a.id)).reduce(
      (sum, a) => sum + a.price,
      0,
    );
    const totalWithAddons = basePrice + addonsTotal;
    const downPayment = Math.round(totalWithAddons * 0.15);
    const amountFinanced = totalWithAddons - downPayment;

    const termQuotes = TERMS.map((t) => {
      const financeCharge = Math.round(amountFinanced * t.rate);
      const totalPayable = totalWithAddons + financeCharge;
      const monthly = Math.round((amountFinanced + financeCharge) / t.months);
      return { ...t, financeCharge, totalPayable, monthly };
    });

    const active = termQuotes.find((t) => t.months === termMonths) ?? termQuotes[1];

    return {
      totalWithAddons,
      downPayment,
      amountFinanced,
      termQuotes,
      active,
    };
  }, [basePrice, selectedIds, termMonths]);

  return (
    <div className="rounded-2xl border border-white/10 bg-[#131620] p-6">
      <p className="text-xs text-neutral-400">Total with add-ons</p>
      <p className="mt-1 text-4xl font-bold tracking-tight text-white">
        {formatCurrency(calculation.totalWithAddons, "€")}
      </p>

      {/* Add-ons */}
      <div className="mt-5">
        <p className="text-xs font-semibold text-neutral-200">Add-ons</p>
        <div className="mt-2 divide-y divide-white/[0.08]">
          {ADDONS.map((addon) => {
            const checked = selectedIds.includes(addon.id);
            return (
              <label
                key={addon.id}
                className="flex cursor-pointer items-center justify-between gap-3 py-3 text-sm transition hover:text-white"
              >
                <span className="flex items-center gap-3 text-neutral-200">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleAddon(addon.id)}
                    className="h-3.5 w-3.5 rounded border-neutral-500 bg-transparent accent-[#9fb2ff]"
                  />
                  {addon.label}
                </span>
                <span className="shrink-0 font-medium text-neutral-100">
                  {formatCurrency(addon.price, "€")}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Financing terms */}
      <div className="mt-5 grid grid-cols-2 gap-3">
        {calculation.termQuotes.map((quote) => {
          const isSelected = quote.months === termMonths;
          return (
            <button
              key={quote.months}
              type="button"
              onClick={() => {
                setTermMonths(quote.months);
                setReserved(false);
              }}
              className={`cursor-pointer rounded-xl border px-3 py-3 text-center transition ${
                isSelected
                  ? "border-[#8ba3ff] bg-[#8ba3ff]/10 text-white"
                  : "border-white/10 bg-transparent text-neutral-300 hover:border-white/25"
              }`}
            >
              <span className="block text-xs text-neutral-300">{quote.label}</span>
              <span className="mt-0.5 block text-sm font-bold text-white">
                {formatCurrency(quote.monthly, "€")}/mo
              </span>
            </button>
          );
        })}
      </div>

      {/* Summary breakdown */}
      <div className="mt-5 space-y-1.5 text-xs text-neutral-400">
        <p>Down payment (15%): {formatCurrency(calculation.downPayment, "€")}</p>
        <p>Amount financed: {formatCurrency(calculation.amountFinanced, "€")}</p>
        <p>
          Finance charge ({Math.round(calculation.active.rate * 100)}% total):{" "}
          {formatCurrency(calculation.active.financeCharge, "€")}
        </p>
        <p className="text-neutral-200">
          Total payable: {formatCurrency(calculation.active.totalPayable, "€")}
        </p>
      </div>

      {/* Primary reserve CTA */}
      <button
        type="button"
        onClick={() => setReserved(true)}
        className="mt-5 w-full cursor-pointer rounded-xl bg-[#9fb2ff] py-3.5 text-sm font-semibold text-[#0b0d14] transition hover:bg-[#b5c4ff]"
      >
        Reserve for €500, refundable
      </button>

      {reserved && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <p>
            Reservation request recorded (demo preview — no charge was made). Book a specialist
            inspection before finalizing any purchase.
          </p>
        </div>
      )}

      <p className="mt-4 text-[11px] text-neutral-500">
        Estimates only. Financing is subject to approval and dealer verification.
      </p>
    </div>
  );
}
