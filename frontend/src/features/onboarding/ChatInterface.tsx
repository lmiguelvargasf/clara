"use client";

import { useEffect, useRef, useState } from "react";

import type { ChatMessage } from "@/features/onboarding/types";

type ChatInterfaceProps = {
  messages: ChatMessage[];
  status: string;
  isVoiceActive: boolean;
  onSendText: (text: string) => void;
  onToggleVoice: () => void;
};

export default function ChatInterface({
  messages,
  status,
  isVoiceActive,
  onSendText,
  onToggleVoice,
}: ChatInterfaceProps) {
  const [inputValue, setInputValue] = useState("");
  const listBottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (messages.length === 0) {
      return;
    }
    const listBottom = listBottomRef.current;
    if (listBottom && typeof listBottom.scrollIntoView === "function") {
      listBottom.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length]);

  const handleSend = () => {
    const cleaned = inputValue.trim();
    if (!cleaned) {
      return;
    }
    onSendText(cleaned);
    setInputValue("");
  };

  return (
    <section className="relative flex h-full min-h-0 w-full flex-col bg-slate-50">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-6 py-3">
        <p className="text-sm font-medium text-slate-700">Clara assistant</p>
        <span
          className={[
            "rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold",
            "uppercase tracking-[0.1em] text-slate-600",
          ].join(" ")}
        >
          {status}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8">
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          {messages.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
              Clara is ready. Introduce yourself to begin onboarding.
            </div>
          ) : null}
          {messages.map((message) => {
            const isAssistant = message.sender === "assistant";
            return (
              <article
                key={message.id}
                className={`flex ${
                  isAssistant ? "justify-start" : "justify-end"
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${
                    isAssistant
                      ? "rounded-tl-sm border border-slate-200 bg-white text-slate-700"
                      : "rounded-tr-sm bg-teal-600 text-white"
                  } sm:max-w-[80%]`}
                >
                  {message.text}
                </div>
              </article>
            );
          })}
          <div ref={listBottomRef} />
        </div>
      </div>

      <div className="shrink-0 border-t border-slate-200 bg-white p-4 sm:p-6">
        <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          <textarea
            value={inputValue}
            onChange={(event) => setInputValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                handleSend();
              }
            }}
            placeholder="Type your response..."
            className={[
              "min-h-16 w-full resize-none rounded-lg border border-transparent",
              "px-2 py-2 text-sm text-slate-800 outline-none focus:border-slate-300",
            ].join(" ")}
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onToggleVoice}
              className={`rounded-lg px-3 py-2 text-sm font-medium ${
                isVoiceActive
                  ? "bg-rose-100 text-rose-700 hover:bg-rose-200"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {isVoiceActive ? "Stop voice" : "Voice"}
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={!inputValue.trim()}
              className={[
                "rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white",
                "hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300",
              ].join(" ")}
            >
              Send
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
