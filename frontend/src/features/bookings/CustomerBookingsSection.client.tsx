"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import { fadeUp, staggerContainer } from "@/lib/motionVariants";
import { type RestBookingSummary, restGetMyBookings } from "@/lib/restClient";

type CustomerBookingsSectionProps = {
  limit?: number;
  showViewAllLink?: boolean;
};

function formatAddress(booking: RestBookingSummary): string {
  const line2 = booking.address.address_line2?.trim();
  const cityStatePostal = [
    booking.address.city,
    [booking.address.state, booking.address.postal_code]
      .filter(Boolean)
      .join(" ")
      .trim(),
  ]
    .filter(Boolean)
    .join(", ");

  return [booking.address.address_line1, line2, cityStatePostal]
    .filter(Boolean)
    .join(", ");
}

function getBookingStatusLabel(status: RestBookingSummary["status"]): string {
  if (status === "pending_payment") return "Payment pending";
  if (status === "confirmed") return "Confirmed";
  if (status === "completed") return "Completed";
  if (status === "cancelled") return "Cancelled";
  return "Refunded";
}

function getStatusDotColor(status: RestBookingSummary["status"]): string {
  if (status === "confirmed") return "bg-teal dark:bg-teal-bright";
  if (status === "pending_payment") return "bg-amber-500 dark:bg-amber-400";
  return "";
}

function getStatusBadgeClasses(status: RestBookingSummary["status"]): string {
  if (status === "pending_payment")
    return "border-amber-200/60 bg-amber-50/60 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-400";
  if (status === "confirmed")
    return "border-teal/20 bg-teal/10 text-teal dark:border-teal-bright/20 dark:bg-teal-bright/10 dark:text-teal-bright";
  if (status === "completed") return "border-border bg-surface-alt text-muted";
  return "border-border bg-surface-alt text-muted";
}

function shouldPulseDot(status: RestBookingSummary["status"]): boolean {
  return status === "confirmed" || status === "pending_payment";
}

function SkeletonCard() {
  return (
    <div className="rounded-2xl border border-border bg-surface/80 p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex-1 space-y-3">
          <div className="flex items-center gap-3">
            <div className="skeleton h-4 w-24" />
            <div className="skeleton h-5 w-20 rounded-full" />
          </div>
          <div className="skeleton h-6 w-48" />
          <div className="skeleton h-4 w-56" />
          <div className="skeleton h-4 w-64" />
        </div>
        <div className="w-full rounded-xl border border-border bg-surface-alt/60 p-4 lg:w-52">
          <div className="skeleton h-3 w-16" />
          <div className="skeleton mt-3 h-7 w-24" />
          <div className="skeleton mt-3 h-4 w-32" />
          <div className="skeleton mt-4 h-9 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export default function CustomerBookingsSection({
  limit,
  showViewAllLink = false,
}: Readonly<CustomerBookingsSectionProps>) {
  const [bookings, setBookings] = useState<RestBookingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    restGetMyBookings()
      .then((response) => {
        if (!active) return;
        setBookings(response);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Unable to load your bookings.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const visibleBookings = limit ? bookings.slice(0, limit) : bookings;

  return (
    <section
      className="rounded-2xl border border-border bg-surface/80 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur sm:p-6 dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]"
      data-testid="customer-bookings-section"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            Customer bookings
          </p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Track your booked cleanings
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted">
            Review payment state, assigned cleaner details, and the service
            windows you already reserved.
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <Link
            href="/bookings/new"
            className="inline-flex items-center justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-2.5 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_0_30px_rgba(15,118,110,0.3)] hover:brightness-105"
          >
            Book a cleaning
          </Link>
          {showViewAllLink ? (
            <Link
              href="/bookings"
              className="inline-flex items-center justify-center rounded-xl border border-border bg-surface px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-surface-alt"
            >
              View all bookings
            </Link>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="mt-6 space-y-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : null}

      {loadError ? (
        <div className="mt-6">
          <ErrorMessage message={loadError} />
        </div>
      ) : null}

      {!loading && !loadError && bookings.length === 0 ? (
        <div className="mt-8 flex flex-col items-center py-8 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-linear-to-br from-teal-light/15 to-teal-bright/10">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              className="h-8 w-8 text-teal dark:text-teal-bright"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.455 2.456L21.75 6l-1.036.259a3.375 3.375 0 0 0-2.455 2.456ZM16.894 20.567 16.5 21.75l-.394-1.183a2.25 2.25 0 0 0-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 0 0 1.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 0 0 1.423 1.423l1.183.394-1.183.394a2.25 2.25 0 0 0-1.423 1.423Z"
              />
            </svg>
          </div>
          <h3 className="mt-4 text-lg font-semibold text-foreground">
            No cleanings yet
          </h3>
          <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
            Book your first cleaning and Clara will match you with a verified
            cleaner nearby.
          </p>
          <Link
            href="/bookings/new"
            className="mt-5 inline-flex items-center justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-6 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_0_30px_rgba(15,118,110,0.3)] hover:brightness-105"
          >
            Book your first cleaning
          </Link>
        </div>
      ) : null}

      {!loading && !loadError && visibleBookings.length > 0 ? (
        <motion.div
          className="mt-6 space-y-3"
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
        >
          {visibleBookings.map((booking) => (
            <motion.article
              key={booking.id}
              variants={fadeUp}
              transition={{ duration: 0.35, ease: "easeOut" }}
              className="group rounded-2xl border border-border bg-surface-alt/60 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-teal/40 hover:shadow-[0_24px_60px_rgba(0,0,0,0.08)] dark:hover:shadow-[0_24px_60px_rgba(0,0,0,0.2)]"
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                      #{booking.id}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] ${getStatusBadgeClasses(booking.status)}`}
                    >
                      {shouldPulseDot(booking.status) ? (
                        <span className="relative flex h-1.5 w-1.5">
                          <span
                            className={`absolute inset-0 animate-ping rounded-full opacity-50 ${getStatusDotColor(booking.status)}`}
                          />
                          <span
                            className={`relative inline-flex h-1.5 w-1.5 rounded-full ${getStatusDotColor(booking.status)}`}
                          />
                        </span>
                      ) : null}
                      {getBookingStatusLabel(booking.status)}
                    </span>
                  </div>
                  <h3 className="mt-2 text-lg font-semibold text-foreground">
                    {booking.cleaner.first_name} {booking.cleaner.last_name}
                  </h3>
                  <p className="mt-1 text-sm text-muted">
                    {formatDateLabel(booking.service_date)} &middot;{" "}
                    {formatHour(booking.start_hour)} to{" "}
                    {formatHour(booking.end_hour)}
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    {formatAddress(booking)}
                  </p>
                  {booking.notes ? (
                    <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                      {booking.notes}
                    </p>
                  ) : null}
                </div>

                <div className="w-full rounded-xl border border-border bg-surface/80 p-4 backdrop-blur lg:w-52 lg:shrink-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                    Payment
                  </p>
                  <p className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground">
                    {formatCurrency(
                      booking.gross_amount_cents,
                      booking.currency,
                    )}
                  </p>
                  <p className="mt-2 text-xs text-muted">
                    {booking.payment_status ?? "pending"} &middot;{" "}
                    {booking.duration_hours}h
                  </p>
                  <Link
                    href={`/bookings/${booking.id}`}
                    className="mt-3 inline-flex w-full items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:border-teal/40 hover:bg-surface-alt"
                  >
                    View details
                  </Link>
                </div>
              </div>
            </motion.article>
          ))}
        </motion.div>
      ) : null}
    </section>
  );
}
