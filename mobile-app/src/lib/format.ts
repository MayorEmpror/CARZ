export function toNumericPrice(value: number | string | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9.-]/g, "");
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function formatWholeNumber(value: number | string | null | undefined): string {
  return Math.round(toNumericPrice(value)).toLocaleString("en-US");
}

export function formatCurrency(
  value: number | string | null | undefined,
  symbol = "€",
  decimals = 0,
): string {
  const num = toNumericPrice(value);
  return `${symbol}${num.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatCompactPrice(
  value: number | string | null | undefined,
  symbol = "€",
): string {
  const num = toNumericPrice(value);
  const abs = Math.abs(num);
  const sign = num < 0 ? "-" : "";

  if (abs >= 1_000_000) {
    const m = abs / 1_000_000;
    const text = m >= 10 ? m.toFixed(1) : m.toFixed(2);
    return `${sign}${symbol}${text.replace(/\.?0+$/, "")}M`;
  }
  if (abs >= 1_000) {
    const k = abs / 1_000;
    const text = k >= 100 || Number.isInteger(k) ? Math.round(k).toString() : k.toFixed(1).replace(/\.0$/, "");
    return `${sign}${symbol}${text}K`;
  }
  return `${sign}${symbol}${Math.round(abs).toLocaleString("en-US")}`;
}

export function getDailyRate(fullPrice: number | string | null | undefined): number {
  return Math.round(toNumericPrice(fullPrice) / 1000);
}
