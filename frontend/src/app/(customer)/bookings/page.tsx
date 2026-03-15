"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import { fadeUp, staggerContainer } from "@/lib/motionVariants";
import { type RestBookingSummary, restGetMyBookings } from "@/lib/restClient";

function formatAddress(booking: RestBookingSummary): string {
  const line2 = booking.address.address_line2?.trim();
  const cityState = [
    booking.address.city,
    [booking.address.state, booking.address.postal_code]
      .filter(Boolean)
      .join(" ")
      .trim(),
  ]
    .filter(Boolean)
    .join(", ");
  return [booking.address.address_line1, line2, cityState]
    .filter(Boolean)
    .join(", ");
}

function getStatusLabel(status: RestBookingSummary["status"]): string {
  if (status === "pending_payment") return "Payment pending";
  if (status === "confirmed") return "Confirmed";
  if (status === "completed") return "Completed";
  if (status === "cancelled") return "Cancelled";
  return "Refunded";
}

function getStatusBadge(status: RestBookingSummary["status"]): string {
  if (status === "pending_payment")
    return "border-amber-200/60 bg-amber-50/60 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-400";
  if (status === "confirmed")
    return "border-teal/20 bg-teal/10 text-teal dark:border-teal-bright/20 dark:bg-teal-bright/10 dark:text-teal-bright";
  return "border-border bg-surface-alt text-muted";
}

function hasPulseDot(status: RestBookingSummary["status"]): boolean {
  return status === "confirmed" || status === "pending_payment";
}

function getDotColor(status: RestBookingSummary["status"]): string {
  if (status === "confirmed") return "bg-teal dark:bg-teal-bright";
  return "bg-amber-500 dark:bg-amber-400";
}

function daysUntil(dateString: string): number {
  const now = new Date();
  const todayUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = dateString.split("-").map(Number);
  const targetUTC = Date.UTC(y, m - 1, d);
  return Math.round((targetUTC - todayUTC) / 86_400_000);
}

function formatCountdown(dateString: string): string {
  const days = daysUntil(dateString);
  if (days < 0) return "Past";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

function SkeletonHome() {
  return (
    <div className="space-y-6">
      <div className="skeleton h-6 w-40" />
      <div className="rounded-2xl border border-border bg-surface/80 p-6">
        <div className="flex items-start gap-5">
          <div className="skeleton h-14 w-14 rounded-2xl" />
          <div className="flex-1 space-y-3">
            <div className="skeleton h-5 w-48" />
            <div className="skeleton h-4 w-64" />
            <div className="skeleton h-4 w-40" />
          </div>
        </div>
      </div>
      <div className="skeleton h-4 w-24" />
      <div className="space-y-3">
        <div className="skeleton h-20 rounded-2xl" />
        <div className="skeleton h-20 rounded-2xl" />
      </div>
    </div>
  );
}

export default function BookingsHomePage() {
  const [bookings, setBookings] = useState<RestBookingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    restGetMyBookings()
      .then((res) => {
        if (active) setBookings(res);
      })
      .catch((err: unknown) => {
        if (active)
          setLoadError(
            err instanceof Error ? err.message : "Unable to load bookings.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <SkeletonHome />;

  if (loadError) {
    return (
      <div className="rounded-2xl border border-border bg-surface/80 p-5">
        <ErrorMessage message={loadError} />
      </div>
    );
  }

  const upcoming = bookings.filter(
    (b) => b.status === "confirmed" || b.status === "pending_payment",
  );
  const past = bookings.filter(
    (b) =>
      b.status === "completed" ||
      b.status === "cancelled" ||
      b.status === "refunded",
  );
  const nextBooking = upcoming[0] ?? null;
  const hasBookings = bookings.length > 0;

  if (!hasBookings) {
    return (
      <motion.div
        className="flex flex-col items-center py-16 text-center"
        variants={fadeUp}
        initial="hidden"
        animate="visible"
        transition={{ duration: 0.5 }}
        data-testid="customer-bookings-section"
      >
        <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-linear-to-br from-teal-light/15 to-teal-bright/10">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            className="h-10 w-10 text-teal dark:text-teal-bright"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.455 2.456L21.75 6l-1.036.259a3.375 3.375 0 0 0-2.455 2.456ZM16.894 20.567 16.5 21.75l-.394-1.183a2.25 2.25 0 0 0-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 0 0 1.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 0 0 1.423 1.423l1.183.394-1.183.394a2.25 2.25 0 0 0-1.423 1.423Z"
            />
          </svg>
        </div>
        <h1 className="mt-6 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          Welcome to Clara
        </h1>
        <p className="mt-3 max-w-md text-sm leading-6 text-muted">
          Book a verified cleaner in three steps: choose who fits your needs,
          pick an open time window, and pay securely through Stripe.
        </p>

        <div className="mt-8 flex items-center gap-8 text-center">
          {[
            { step: "1", label: "Pick a cleaner" },
            { step: "2", label: "Choose a time" },
            { step: "3", label: "Pay securely" },
          ].map((item) => (
            <div key={item.step} className="flex flex-col items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-teal/30 text-sm font-semibold text-teal dark:border-teal-bright/30 dark:text-teal-bright">
                {item.step}
              </div>
              <p className="text-xs font-medium text-muted">{item.label}</p>
            </div>
          ))}
        </div>

        <Link
          href="/bookings/new"
          className="mt-8 inline-flex items-center justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-6 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_0_30px_rgba(15,118,110,0.3)] hover:brightness-105"
        >
          Book your first cleaning
        </Link>
      </motion.div>
    );
  }

  return (
    <motion.div
      className="space-y-8"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      data-testid="customer-bookings-section"
    >
      {nextBooking ? (
        <motion.div variants={fadeUp} transition={{ duration: 0.4 }}>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            Next cleaning
          </p>
          <Link
            href={`/bookings/${nextBooking.id}`}
            className="mt-3 block rounded-2xl border border-border bg-surface/80 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur transition-all duration-200 hover:-translate-y-0.5 hover:border-teal/40 hover:shadow-[0_24px_60px_rgba(0,0,0,0.1)] sm:p-6 dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)] dark:hover:shadow-[0_24px_60px_rgba(0,0,0,0.3)]"
          >
            <div className="flex items-start gap-5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-teal-light to-teal-bright text-base font-semibold text-white">
                {nextBooking.cleaner.first_name[0]}
                {nextBooking.cleaner.last_name[0]}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-lg font-semibold text-foreground">
                    {nextBooking.cleaner.first_name}{" "}
                    {nextBooking.cleaner.last_name}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] ${getStatusBadge(nextBooking.status)}`}
                  >
                    {hasPulseDot(nextBooking.status) ? (
                      <span className="relative flex h-1.5 w-1.5">
                        <span
                          className={`absolute inset-0 animate-ping rounded-full opacity-50 ${getDotColor(nextBooking.status)}`}
                        />
                        <span
                          className={`relative inline-flex h-1.5 w-1.5 rounded-full ${getDotColor(nextBooking.status)}`}
                        />
                      </span>
                    ) : null}
                    {getStatusLabel(nextBooking.status)}
                  </span>
                </div>
                <p className="mt-1.5 text-sm text-foreground">
                  {formatDateLabel(nextBooking.service_date)} &middot;{" "}
                  {formatHour(nextBooking.start_hour)} to{" "}
                  {formatHour(nextBooking.end_hour)}
                </p>
                <p className="mt-0.5 text-sm text-muted">
                  {formatAddress(nextBooking)}
                </p>
              </div>
              <div className="hidden shrink-0 text-right sm:block">
                <p className="text-2xl font-semibold tracking-tight text-foreground">
                  {formatCountdown(nextBooking.service_date)}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {formatCurrency(
                    nextBooking.gross_amount_cents,
                    nextBooking.currency,
                  )}
                </p>
              </div>
            </div>
          </Link>
        </motion.div>
      ) : null}

      {upcoming.length > 1 ? (
        <motion.div variants={fadeUp} transition={{ duration: 0.35 }}>
          <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            Upcoming ({upcoming.length - 1} more)
          </h3>
          <div className="mt-3 space-y-2">
            {upcoming.slice(1).map((booking) => (
              <Link
                key={booking.id}
                href={`/bookings/${booking.id}`}
                className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface-alt/60 px-4 py-3 transition hover:border-teal/30 hover:bg-surface-alt"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {booking.cleaner.first_name} {booking.cleaner.last_name}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatDateLabel(booking.service_date)} &middot;{" "}
                    {formatHour(booking.start_hour)}&ndash;
                    {formatHour(booking.end_hour)}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold text-foreground">
                  {formatCurrency(booking.gross_amount_cents, booking.currency)}
                </span>
              </Link>
            ))}
          </div>
        </motion.div>
      ) : null}

      {past.length > 0 ? (
        <motion.div variants={fadeUp} transition={{ duration: 0.35 }}>
          <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            Past cleanings
          </h3>
          <div className="mt-3 space-y-2">
            {past.map((booking) => (
              <Link
                key={booking.id}
                href={`/bookings/${booking.id}`}
                className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface-alt/60 px-4 py-3 transition hover:border-teal/30 hover:bg-surface-alt"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {booking.cleaner.first_name} {booking.cleaner.last_name}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatDateLabel(booking.service_date)} &middot;{" "}
                    {getStatusLabel(booking.status)}
                  </p>
                </div>
                <span className="shrink-0 text-sm text-muted">
                  {formatCurrency(booking.gross_amount_cents, booking.currency)}
                </span>
              </Link>
            ))}
          </div>
        </motion.div>
      ) : null}
    </motion.div>
  );
}
