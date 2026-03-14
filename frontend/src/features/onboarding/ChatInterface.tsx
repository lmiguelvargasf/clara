"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/features/onboarding/types";
import VoiceOrb from "@/features/onboarding/VoiceOrb";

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
    if (messages.length === 0) return;
    const listBottom = listBottomRef.current;
    if (listBottom && typeof listBottom.scrollIntoView === "function") {
      listBottom.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length]);

  const handleSend = () => {
    const cleaned = inputValue.trim();
    if (!cleaned) return;
    onSendText(cleaned);
    setInputValue("");
  };

  return (
    <section className="relative flex h-full min-h-0 w-full flex-col bg-surface-alt">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8 sm:py-6">
        <div className="mx-auto flex h-full max-w-3xl flex-col gap-3">
          <AnimatePresence>
            {messages.length === 0 ? (
              <motion.div
                key="empty-state"
                className="my-auto flex flex-col items-center gap-4 text-center"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: 0.4 }}
              >
                <div className="rounded-2xl border border-border bg-surface/60 p-6 backdrop-blur">
                  <p className="text-xs font-semibold tracking-[0.2em] uppercase text-teal dark:text-teal-bright">
                    {status === "connecting" ? "Connecting..." : "Ready"}
                  </p>
                  <p className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">
                    Start with your voice or type below
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-muted">
                    Share the basics Clara needs for your account. The fields on
                    the right fill in as you go.
                  </p>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <AnimatePresence initial={false}>
            {messages.map((message) => {
              const isAssistant = message.sender === "assistant";
              return (
                <motion.article
                  key={message.id}
                  className={`flex ${isAssistant ? "justify-start" : "justify-end"}`}
                  initial={{ opacity: 0, y: 12, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.3, ease: "easeOut" }}
                  layout
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[75%] ${
                      isAssistant
                        ? "rounded-tl-md border border-border bg-surface text-foreground shadow-sm"
                        : "rounded-tr-md bg-gradient-to-br from-teal-light to-teal-bright text-white shadow-[0_8px_20px_var(--teal-glow)]"
                    }`}
                  >
                    {message.text}
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>
          <div ref={listBottomRef} />
        </div>
      </div>

      <div className="shrink-0 border-t border-border bg-surface/90 p-4 backdrop-blur sm:p-5">
        <div className="mx-auto flex max-w-3xl items-end gap-3">
          <div className="min-w-0 flex-1 rounded-2xl border border-border bg-surface p-2.5 shadow-sm transition focus-within:border-teal/40 focus-within:shadow-[0_0_0_2px_var(--teal-glow)]">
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
              placeholder="Type your message..."
              rows={1}
              className="min-h-10 w-full resize-none bg-transparent px-1 py-1 text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <VoiceOrb
              isActive={isVoiceActive}
              onClick={onToggleVoice}
              size="sm"
            />
            <button
              type="button"
              onClick={handleSend}
              disabled={!inputValue.trim()}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-teal-light to-teal-bright text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Send message"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="currentColor"
                className="h-4 w-4"
              >
                <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
              </svg>
            </button>
          </div>
        </div>

        <p className="mt-2 text-center text-xs text-muted-foreground">
          {isVoiceActive ? (
            <span className="flex items-center justify-center gap-1.5">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-500" />
              Listening...
            </span>
          ) : (
            "Tap the mic or type to share account details"
          )}
        </p>
      </div>
    </section>
  );
}
