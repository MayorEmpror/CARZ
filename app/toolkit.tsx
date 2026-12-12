"use client";

import { defineToolkit } from "@assistant-ui/react";
import { SearchCarsToolUI } from "@/components/chat/search-cars-tool-ui";

/**
 * Client-side toolkit. The search itself runs on the server (the route's
 * `searchCars.execute`), so this entry only declares the kind and attaches
 * the renderer; no database code or server-only module is imported here.
 */
export const toolkit = defineToolkit({
  searchCars: {
    type: "backend",
    render: SearchCarsToolUI,
  },
});