"use client";

import { motion } from "motion/react";

import CustomerBookingsSection from "@/features/bookings/CustomerBookingsSection.client";
import { fadeUp, staggerContainer } from "@/lib/motionVariants";

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default function BookingsHomePage() {
  return (
    <motion.div
      className="space-y-6"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
    >
      <motion.div variants={fadeUp} transition={{ duration: 0.4 }}>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
          {getGreeting()}
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Your bookings
        </h1>
      </motion.div>

      <motion.div variants={fadeUp} transition={{ duration: 0.35 }}>
        <CustomerBookingsSection />
      </motion.div>
    </motion.div>
  );
}
