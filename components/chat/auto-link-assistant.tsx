"use client";

import { useRef, useState, type ComponentProps } from "react";
import { ArrowUp, MessageCircle, Sparkles, X } from "lucide-react";
import { SearchCarsToolUI } from "@/components/chat/search-cars-tool-ui";
import type {
  SearchCarsArgs,
  SearchCarsResult,
} from "@/lib/chat/types";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  args?: SearchCarsArgs;
  result?: SearchCarsResult;
  loading?: boolean;
};

const SUGGESTIONS = [
  "Find me a SUV under 200000 a day",
  "Cheapest automatic hatchback",
  "Do I have any active rentals?",
];

type StreamEvent = {
  type?: string;
  delta?: string;
  toolName?: string;
  input?: SearchCarsArgs;
  output?: SearchCarsResult;
};

export function AutoLinkAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  async function send(text?: string) {
    const value = (text ?? input).trim();
    if (!value || sending) return;

    const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", text: value };
    const history = messages;
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setSending(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: [
            ...history.map((m) => ({
              id: m.id,
              role: m.role,
              parts: [{ type: "text", text: m.text }],
            })),
            { id: userMessage.id, role: "user", parts: [{ type: "text", text: value }] },
          ],
          // Read at send time so the panel follows the user as they navigate
          // between the showroom, dashboard and rental pages.
          pathname: window.location.pathname,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`Request failed with ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let reply = "";
      let args: SearchCarsArgs | undefined;
      let result: SearchCarsResult | undefined;

      const consume = (raw: string) => {
        const lines = raw.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6);
          if (payload === "[DONE]") continue;
          let event: StreamEvent;
          try {
            event = JSON.parse(payload) as StreamEvent;
          } catch {
            continue;
          }
          if (event.type === "text-delta" && event.delta) reply += event.delta;
          else if (event.type === "tool-input-available" && event.toolName === "searchCars") {
            args = event.input;
          } else if (
            event.type === "tool-output-available" &&
            event.output?.cars
          ) {
            result = event.output;
          }
        }
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        consume(buffer);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: reply.trim() || "Here's what I found.",
          args,
          result,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: "Something went wrong reaching the assistant. Please try again.",
        },
      ]);
    } finally {
      setSending(false);
    }
  }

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
        <div className="fixed bottom-4 right-4 z-50 flex h-[min(620px,80vh)] w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b10] shadow-2xl shadow-black/60">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                AutoLink
              </p>
              <p className="text-[11px] text-white/40">
                Ask for a car, a price estimate or a booking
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

          <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {messages.length === 0 && (
              <div className="pt-6 text-center">
                <p className="text-sm font-medium text-white/80">
                  How can I help you today?
                </p>
                <div className="mt-3 space-y-2">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void send(suggestion)}
                      className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-left text-xs text-white/60 transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((message) => (
              <div
                key={message.id}
                className={
                  message.role === "user"
                    ? "ml-8 rounded-2xl rounded-br-sm bg-indigo-500 px-3 py-2 text-sm text-white"
                    : "mr-8 rounded-2xl rounded-bl-sm border border-white/10 bg-white/[0.03] px-3 py-2"
                }
              >
                {message.role === "assistant" && message.result ? (
                  <>
                    {message.text && (
                      <p className="mb-2 whitespace-pre-wrap text-sm leading-relaxed text-white/80">
                        {message.text}
                      </p>
                    )}
                    <SearchCarsToolUI
                      {...({
                        args: message.args,
                        result: message.result,
                        status: { type: "complete" },
                        isError: false,
                      } as ComponentProps<typeof SearchCarsToolUI>)}
                    />
                  </>
                ) : (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-white/80">
                    {message.text}
                  </p>
                )}
              </div>
            ))}

            {sending && (
              <div className="mr-8 flex items-center gap-2 rounded-2xl rounded-bl-sm border border-white/10 bg-white/[0.03] px-3 py-3">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-white/50 [animation-delay:-0.3s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-white/50 [animation-delay:-0.15s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-white/50" />
              </div>
            )}
          </div>

          <div className="border-t border-white/10 p-3">
            <div className="flex items-end gap-2">
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
                placeholder="Send a message..."
                rows={1}
                className="max-h-24 min-h-9 flex-1 resize-none rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-indigo-400/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void send()}
                disabled={!input.trim() || sending}
                aria-label="Send message"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500 text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}