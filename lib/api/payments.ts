import { Payment } from "../types";
import { apiHeaders, apiUrl, type ApiFetchOptions } from "./fetchOptions";

export async function getPaymentsByUserId(
  user_id: number,
  options?: ApiFetchOptions
): Promise<Payment[]> {
  const res = await fetch(apiUrl(options, `/api/payment?owner_id=${user_id}`), {
    cache: "no-store",
    headers: apiHeaders(options),
  });

  if (!res.ok) {
    throw new Error("Failed to fetch payments");
  }

  return res.json();
}