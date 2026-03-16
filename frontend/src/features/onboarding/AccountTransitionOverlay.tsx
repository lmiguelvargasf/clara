"use client";

import { motion } from "motion/react";

type Props = {
  name?: string | null;
};

export default function AccountTransitionOverlay({ name }: Props) {
  return (
    <motion.div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-background/95 backdrop-blur-sm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      aria-live="polite"
    >
      <span
        aria-hidden="true"
        className="h-10 w-10 rounded-full border-2 border-teal border-t-transparent animate-spin"
      />
      <p className="font-display text-2xl font-semibold tracking-tight text-foreground">
        {`Almost ready${name ? `, ${name}` : ""}.`}
      </p>
    </motion.div>
  );
}
