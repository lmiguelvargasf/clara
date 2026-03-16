"use client";

import { AnimatePresence, motion } from "motion/react";
import type { ChatMessage } from "@/features/onboarding/types";
import VoiceOrb from "@/features/onboarding/VoiceOrb";

type ChatInterfaceProps = {
  messages: ChatMessage[];
  status: string;
  isVoiceStarting: boolean;
  isVoiceActive: boolean;
  onToggleVoice: () => void;
};

function findLatestAssistantMessage(
  messages: readonly ChatMessage[],
): ChatMessage | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.sender === "assistant") {
      return message;
    }
  }
  return undefined;
}

export default function ChatInterface({
  messages,
  status,
  isVoiceStarting,
  isVoiceActive,
  onToggleVoice,
}: ChatInterfaceProps) {
  const latestAssistant = findLatestAssistantMessage(messages);

  return (
    <section className="relative flex h-full min-h-0 w-full flex-col items-center justify-center bg-surface-alt px-4 py-10 sm:py-14">
      <div className="flex flex-col items-center gap-6">
        <VoiceOrb
          isActive={isVoiceActive}
          isPending={isVoiceStarting}
          onClick={onToggleVoice}
        />

        <AnimatePresence mode="wait">
          {isVoiceStarting ? (
            <motion.p
              key="starting"
              className="flex items-center gap-2 text-sm font-medium text-foreground"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25 }}
            >
              <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />
              Preparing microphone...
            </motion.p>
          ) : isVoiceActive ? (
            <motion.p
              key="listening"
              className="flex items-center gap-2 text-sm font-medium text-foreground"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.25 }}
            >
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
              Listening...
            </motion.p>
          ) : latestAssistant ? (
            <motion.div
              key={latestAssistant.id}
              className="max-w-md rounded-2xl border border-border bg-surface/80 px-5 py-3.5 text-center text-sm leading-relaxed text-foreground shadow-sm backdrop-blur"
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.97 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
              {latestAssistant.text}
            </motion.div>
          ) : (
            <motion.p
              key="idle"
              className="text-sm text-muted"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
            >
              {status === "connecting"
                ? "Connecting..."
                : "Tap the orb to start talking"}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
