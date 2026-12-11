import { User } from "@/lib/types";
import { apiHeaders, apiUrl, type ApiFetchOptions } from "./fetchOptions";

export async function getCustomers(options?: ApiFetchOptions): Promise<User[]> {
  const res = await fetch(apiUrl(options, "/api/customers"), {
    cache: "no-store",
    headers: apiHeaders(options),
  });

  if (!res.ok) {
    throw new Error("Failed to fetch customers");
  }

  return res.json();
}


