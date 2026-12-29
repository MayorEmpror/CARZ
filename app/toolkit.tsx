"use client";

import { defineToolkit } from "@assistant-ui/react";
import { SearchCarsToolUI } from "@/components/chat/search-cars-tool-ui";
import { ReadPageToolUI } from "@/components/chat/read-page-tool-ui";
import { readPageSnapshot } from "@/lib/chat/read-page";
import type { ReadPageArgs } from "@/lib/chat/types";

/**
 * Client-side toolkit. The search itself runs on the server (the route's
 * `searchCars.execute`), so this entry only declares the kind and attaches
 * the renderer; no database code or server-only module is imported here.
 *
 * `readPage` is a frontend tool: the model can request it, and the browser
 * executes it against the live DOM. The route receives its JSON schema and
 * exposes it to the model, but never tries to run it server-side.
 */
export const toolkit = defineToolkit({
  searchCars: {
    type: "backend",
    render: SearchCarsToolUI,
  },
  readPage: {
    type: "frontend",
    description:
      "Read the current page's visible text, headings, buttons, and links. Use this when the user asks what is on the page or for details that are not in the page summary.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    execute: async (_args: ReadPageArgs): Promise<string> => readPageSnapshot(_args),
    render: ReadPageToolUI,
  },
});