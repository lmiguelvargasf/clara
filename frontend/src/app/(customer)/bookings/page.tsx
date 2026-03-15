"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";

import CustomerBookingsSection from "@/features/bookings/CustomerBookingsSection.client";
import { formatCurrency } from "@/lib/formatters";
import { fadeUp, staggerContainer } from "@/lib/motionVariants";
import { type RestBookingSummary, restGetMyBookings } from "@/lib/restClient";

const STAT_CARD =
  "rounded-2xl border border-border bg-surface/80 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]";

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default function BookingsHomePage() {
  const [bookings, setBookings] = useState<RestBookingSummary[]>([]);
  const [statsLoaded, setStatsLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    restGetMyBookings()
      .then((res) => {
        if (active) {
          setBookings(res);
          setStatsLoaded(true);
        }
      })
      .catch(() => {
        if (active) setStatsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const upcoming = bookings.filter((b) => b.status === "confirmed").length;
  const totalSpent = bookings.reduce((sum, b) => sum + b.gross_amount_cents, 0);
  const currency = bookings[0]?.currency ?? "USD";

  return (
    <motion.div
      className="space-y-8"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
    >
      <motion.div
        variants={fadeUp}
        transition={{ duration: 0.4 }}
        className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
      >
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            {getGreeting()}
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Your bookings
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Track upcoming cleanings, review completed work, and keep the next
            action for your account close at hand.
          </p>
        </div>
        <Link
          href="/bookings/new"
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-6 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition-all duration-200 hover:-translate-y-0.5 hover:scale-[1.02] hover:shadow-[0_0_30px_rgba(15,118,110,0.3)] hover:brightness-105"
        >
          Book a cleaning
        </Link>
      </motion.div>

      <motion.div
        variants={fadeUp}
        transition={{ duration: 0.35 }}
        className="grid gap-4 sm:grid-cols-3"
      >
        <div className={STAT_CARD}>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            Upcoming
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
            {statsLoaded ? (
              upcoming
            ) : (
              <span className="skeleton inline-block h-8 w-10" />
            )}
          </p>
        </div>
        <div className={STAT_CARD}>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            Total bookings
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
            {statsLoaded ? (
              bookings.length
            ) : (
              <span className="skeleton inline-block h-8 w-10" />
            )}
          </p>
        </div>
        <div className={STAT_CARD}>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            Total spent
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
            {statsLoaded ? (
              formatCurrency(totalSpent, currency)
            ) : (
              <span className="skeleton inline-block h-8 w-16" />
            )}
          </p>
        </div>
      </motion.div>

      <motion.div variants={fadeUp} transition={{ duration: 0.35 }}>
        <div className="border-t border-border-subtle" />
      </motion.div>

      <motion.div variants={fadeUp} transition={{ duration: 0.35 }}>
        <CustomerBookingsSection />
      </motion.div>
    </motion.div>
  );
}
