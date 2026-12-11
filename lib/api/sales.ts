import { Sales } from "../types";
import { apiHeaders, apiUrl, type ApiFetchOptions } from "./fetchOptions";

export async function getSalesByUserId(
  user_id: number,
  options?: ApiFetchOptions
): Promise<Sales[]> {
  const res = await fetch(apiUrl(options, `/api/sales?owner_id=${user_id}`), {
    cache: "no-store",
    headers: apiHeaders(options),
  });

  if (!res.ok) {
    throw new Error("Failed to fetch sales");
  }

  return res.json();
}