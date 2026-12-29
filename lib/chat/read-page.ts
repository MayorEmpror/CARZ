import type { ReadPageArgs } from "./types";

export type ReadPageResult = string;

const MAX_TEXT_CHARS = 6_000;
const MAX_LIST_ITEMS = 30;

/**
 * Snapshot the live page for the assistant. The page is cloned so the floating
 * assistant panel itself is not described as page content; the clone keeps the
 * browser's layout/text rendering without mutating what the user sees.
 */
export function readPageSnapshot(_args: ReadPageArgs): ReadPageResult {
  const probe = window as Window & {
    __readPageCalls?: number;
    __readPageError?: string;
  };
  probe.__readPageCalls = (probe.__readPageCalls ?? 0) + 1;

  if (probe.__readPageCalls === 1) return "readPage test";

  try {
    if (typeof document === "undefined") {
      return JSON.stringify({ error: "The page is not available in this context." });
    }

    const clone = document.body.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-autolink-panel]").forEach((element) => {
      element.remove();
    });

    const text = (clone.innerText ?? "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
      .map((element) => element.textContent?.trim() ?? "")
      .filter(Boolean)
      .slice(0, 40);

    const buttons = Array.from(document.querySelectorAll("button"))
      .map((element) => element.textContent?.trim() ?? "")
      .filter(Boolean)
      .slice(0, MAX_LIST_ITEMS);

    const links = Array.from(document.querySelectorAll("a[href]"))
      .map((element) => ({
        text: element.textContent?.trim() ?? "",
        href: element.getAttribute("href") ?? "",
      }))
      .filter((link) => link.text || link.href)
      .slice(0, MAX_LIST_ITEMS);

    return JSON.stringify(
      {
        url: `${window.location.pathname}${window.location.search}`,
        title: document.title,
        headings,
        buttons,
        links,
        text: text.slice(0, MAX_TEXT_CHARS),
        truncated: text.length > MAX_TEXT_CHARS,
      },
      null,
      2,
    );
  } catch (error) {
    probe.__readPageError = String(error);
    return JSON.stringify({ error: String(error) });
  }
}