"use client";

import { motion } from "motion/react";

type VoiceOrbProps = {
  isActive: boolean;
  isPending?: boolean;
  onClick: () => void;
  size?: "lg" | "sm";
  activeLabel?: string;
  inactiveLabel?: string;
  pendingLabel?: string;
};

const ringConfigs = [
  { id: "ring-0", scaleActive: 1.6, scaleIdle: 1.15, opIdle: 0.15 },
  { id: "ring-1", scaleActive: 1.9, scaleIdle: 1.23, opIdle: 0.2 },
  { id: "ring-2", scaleActive: 2.2, scaleIdle: 1.31, opIdle: 0.25 },
] as const;

export default function VoiceOrb({
  isActive,
  isPending = false,
  onClick,
  size = "lg",
  activeLabel = "Stop voice input",
  inactiveLabel = "Start voice input",
  pendingLabel = "Preparing microphone",
}: VoiceOrbProps) {
  const isLarge = size === "lg";
  const containerSize = isLarge ? "w-48 h-48 sm:w-64 sm:h-64" : "w-12 h-12";
  const coreSize = isLarge ? "w-28 h-28 sm:w-36 sm:h-36" : "w-8 h-8";
  const iconSize = isLarge ? "w-10 h-10 sm:w-14 sm:h-14" : "w-4 h-4";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isPending}
      className={`group relative inline-flex items-center justify-center disabled:cursor-wait disabled:opacity-90 ${containerSize}`}
      aria-label={
        isPending ? pendingLabel : isActive ? activeLabel : inactiveLabel
      }
    >
      {ringConfigs.map((ring, i) => (
        <motion.span
          key={ring.id}
          className="absolute inset-0 rounded-full border border-teal/30 dark:border-teal-bright/20"
          initial={{ scale: 0.8, opacity: 0 }}
          animate={
            isActive
              ? {
                  scale: [1, ring.scaleActive, 1],
                  opacity: [0.5, 0, 0.5],
                }
              : {
                  scale: [1, ring.scaleIdle, 1],
                  opacity: [ring.opIdle, 0.05, ring.opIdle],
                }
          }
          transition={{
            duration: isActive ? 1.2 + i * 0.2 : 3 + i * 0.5,
            repeat: Number.POSITIVE_INFINITY,
            ease: "easeInOut",
            delay: i * (isActive ? 0.15 : 0.4),
          }}
        />
      ))}

      <motion.span
        className="absolute inset-0 rounded-full"
        style={{
          background: isActive
            ? "radial-gradient(circle, rgba(244,63,94,0.15) 0%, transparent 70%)"
            : "radial-gradient(circle, var(--teal-glow) 0%, transparent 70%)",
        }}
        animate={{
          scale: isActive ? [1, 1.3, 1] : [1, 1.1, 1],
          opacity: isActive ? [0.8, 0.4, 0.8] : [0.6, 0.3, 0.6],
        }}
        transition={{
          duration: isActive ? 1.5 : 4,
          repeat: Number.POSITIVE_INFINITY,
          ease: "easeInOut",
        }}
      />

      <motion.span
        className={`relative z-10 flex items-center justify-center rounded-full ${coreSize} ${
          isActive
            ? "bg-gradient-to-br from-rose-500 to-rose-600 shadow-[0_0_40px_rgba(244,63,94,0.4)]"
            : "bg-gradient-to-br from-teal-light to-teal-bright shadow-[0_0_40px_var(--teal-glow)] group-hover:shadow-[0_0_60px_var(--teal-glow)]"
        }`}
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        transition={{ type: "spring", stiffness: 400, damping: 25 }}
      >
        {isActive ? (
          <StopIcon className={iconSize} />
        ) : (
          <MicIcon className={iconSize} />
        )}
      </motion.span>
    </button>
  );
}

function MicIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`text-white ${className}`}
    >
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="17" x2="12" y2="22" />
      <line x1="8" y1="22" x2="16" y2="22" />
    </svg>
  );
}

function StopIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={`text-white ${className}`}
    >
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}
