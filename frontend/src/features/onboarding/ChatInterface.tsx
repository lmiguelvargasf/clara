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
    <section className="relative flex h-full min-h-0 w-full flex-col bg-[#fbfaf7]">
      <div className="flex shrink-0 items-center justify-between border-b border-stone-200/80 bg-white px-6 py-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
            Create your account with Clara
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Share the details needed to create the account. Cleaning
            requirements come next.
          </p>
        </div>
        <span
          className={[
            "rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-semibold",
            "uppercase tracking-[0.16em] text-teal-800",
          ].join(" ")}
        >
          {status}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8 sm:py-6">
        <div className="mx-auto flex h-full max-w-3xl flex-col gap-4">
          {messages.length === 0 ? (
            <div className="my-auto max-w-2xl rounded-[26px] border border-teal-200 bg-teal-50/70 p-6 text-sm leading-6 text-slate-700 shadow-[0_14px_35px_rgba(15,34,39,0.05)]">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-800">
                Recommended first step
              </p>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-950">
                Start with your voice.
              </p>
              <p className="mt-2 text-base">
                Say the basics Clara needs for the account in your own words.
                The fields on the right fill in as you go, and the cleaning
                request comes after sign-up. Typing is there if the customer
                prefers it.
              </p>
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
                  className={`max-w-[90%] rounded-[24px] px-4 py-3 text-sm leading-relaxed shadow-[0_14px_35px_rgba(15,34,39,0.08)] ${
                    isAssistant
                      ? "rounded-tl-md border border-stone-200 bg-white text-slate-700"
                      : "rounded-tr-md bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] text-white"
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

      <div className="shrink-0 border-t border-stone-200/80 bg-white/92 p-4 backdrop-blur sm:p-6">
        <div className="mx-auto max-w-3xl rounded-[28px] border border-stone-200 bg-white p-3 shadow-[0_18px_45px_rgba(15,34,39,0.08)]">
          <textarea
            aria-label="Account details message"
            value={inputValue}
            onChange={(event) => setInputValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                handleSend();
              }
            }}
            placeholder="If you prefer typing, share the account details Clara needs..."
            className={[
              "min-h-16 w-full resize-none rounded-lg border border-transparent",
              "px-2 py-2 text-sm text-slate-800 outline-none focus:border-stone-300",
            ].join(" ")}
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-400">
              {isVoiceActive ? "Listening now" : "Recommended first step"}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleVoice}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold ${
                  isVoiceActive
                    ? "bg-rose-100 text-rose-700 hover:bg-rose-200"
                    : "bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] text-white shadow-[0_14px_32px_rgba(15,118,110,0.24)] hover:brightness-105"
                }`}
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    isVoiceActive ? "bg-rose-500" : "bg-white/80"
                  }`}
                />
                {isVoiceActive ? "Stop voice" : "Start with voice"}
              </button>
              <button
                type="button"
                onClick={handleSend}
                disabled={!inputValue.trim()}
                className={[
                  "rounded-full border border-stone-200 bg-stone-100 px-4 py-2 text-sm font-semibold text-slate-700",
                  "hover:bg-stone-200 disabled:cursor-not-allowed disabled:text-slate-400",
                ].join(" ")}
              >
                Send
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
