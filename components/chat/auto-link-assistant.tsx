"use client";

import { useState } from "react";
import { AssistantRuntimeProvider, AuiConfig, Tools, useAuiState } from "@assistant-ui/react";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/ai-sdk";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { toolkit } from "@/app/toolkit";
import { MessageCircle, Sparkles, X } from "lucide-react";

/**
 * The assistant-ui transport forwards the runtime's tool schemas to the route.
 * The route also needs the current pathname so it can build its server-side
 * page summary; add it to every send instead of asking the panel to fetch.
 */
const transport = new AssistantChatTransport({
  api: "/api/chat",
  prepareSendMessagesRequest: async (options) => ({
    ...options,
    body: {
      ...options.body,
      pathname: window.location.pathname,
      // AssistantChatTransport uses this body as the final request body, so
      // the messages must be re-attached here rather than left to its default.
      id: options.id,
      messages: options.messages,
      trigger: options.trigger,
      messageId: options.messageId,
      metadata: options.requestMetadata,
    },
  }),
});

/** Temporary diagnostic: exposes the runtime message state to the DOM. */
function DebugRuntime() {
  const json = useAuiState((state) => JSON.stringify(state.thread.messages, null, 2));
  return <pre data-debug-runtime className="hidden">{json}</pre>;
}

export function AutoLinkAssistant() {
  const [open, setOpen] = useState(false);
  const runtime = useChatRuntime({ transport });
  const config = AuiConfig({ tools: Tools({ toolkit }) });

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Ask AutoLink"
          className="fixed bottom-4 right-4 z-50 inline-flex items-center gap-2 rounded-full bg-indigo-500 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-black/30 transition hover:bg-indigo-400 active:scale-[0.98]"
        >
          <MessageCircle className="h-4 w-4" />
          Ask AutoLink
        </button>
      )}

      {open && (
        <AssistantRuntimeProvider runtime={runtime} config={config}>
                    <DebugRuntime />
                    <div
            data-autolink-panel
            className="fixed bottom-4 right-4 z-50 flex h-[min(620px,80vh)] w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b10] shadow-2xl shadow-black/60"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                  AutoLink
                </p>
                <p className="text-[11px] text-white/40">
                  Ask about this page or a car
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
                className="rounded-full p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1">
              <Thread />
            </div>
          </div>
        </AssistantRuntimeProvider>
      )}
    </>
  );
}