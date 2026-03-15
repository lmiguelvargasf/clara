"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { getCustomerBookingStatusPresentation } from "@/features/bookings/customerBookingPresentation";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import { fadeUp, staggerContainer } from "@/lib/motionVariants";
import {
  type RestAssignedBooking,
  restGetAssignedBooking,
} from "@/lib/restClient";

const CARD_FRAME =
  "rounded-2xl border border-border bg-surface/80 shadow-sm backdrop-blur-xl";
const CARD = `${CARD_FRAME} p-5 sm:p-6`;
const LABEL = "text-xs font-semibold uppercase tracking-[0.16em] text-muted";
const EYEBROW =
  "text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright";
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function formatAddress(booking: RestAssignedBooking): string {
  const line2 = booking.address.address_line2?.trim();
  return [
    booking.address.address_line1,
    line2,
    `${booking.address.city}, ${booking.address.state} ${booking.address.postal_code}`,
  ]
    .filter(Boolean)
    .join(", ");
}

function getStatusHeadline(booking: RestAssignedBooking): string {
  switch (booking.status) {
    case "confirmed":
      return "Visit confirmed.";
    case "completed":
      return "Visit completed.";
    case "pending_payment":
      return "Payment is still pending.";
    case "cancelled":
      return "Visit cancelled.";
    case "refunded":
      return "Visit refunded.";
  }
}

function getStatusCopy(booking: RestAssignedBooking): string {
  switch (booking.status) {
    case "confirmed":
      return "Customer payment succeeded and this visit is assigned to you.";
    case "completed":
      return "This visit was marked complete. Clara has started the payout flow.";
    case "pending_payment":
      return "Still waiting on payment confirmation. The assignment may change.";
    case "cancelled":
      return "This visit was cancelled and is no longer active work.";
    case "refunded":
      return "This visit was refunded and no longer counts toward active work.";
  }
}

function DetailSkeleton() {
  return (
    <div className="mx-auto min-h-screen max-w-2xl space-y-6 bg-background px-4 py-8 text-foreground sm:px-6 lg:px-8">
      <div className="skeleton h-4 w-28" />
      <div className="space-y-2">
        <div className="skeleton h-3 w-32" />
        <div className="skeleton h-7 w-48" />
        <div className="skeleton h-4 w-full max-w-md" />
      </div>
      <div className={`${CARD} space-y-0 divide-y divide-border`}>
        <div className="flex items-center gap-4 py-5 first:pt-0">
          <div className="skeleton h-11 w-11 rounded-2xl" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3 w-20" />
            <div className="skeleton h-4 w-32" />
          </div>
        </div>
        <div className="space-y-3 py-5">
          <div className="skeleton h-4 w-40" />
          <div className="skeleton h-3 w-56" />
          <div className="skeleton h-4 w-full max-w-xs" />
        </div>
        <div className="space-y-3 py-5 last:pb-0">
          <div className="skeleton h-3 w-24" />
          <div className="skeleton h-3 w-24" />
          <div className="skeleton mt-2 h-14 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export default function AssignedBookingDetailPage() {
  const params = useParams<{ bookingId: string }>();
  const { isReady, userId, userType } = useAuthSession();
  const [booking, setBooking] = useState<RestAssignedBooking | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const bookingId = Number(params.bookingId);

  useEffect(() => {
    if (!isReady) return;

    if (!userId || userType === "customer") {
      setBooking(null);
      setLoading(false);
      setErrorMessage(null);
      return;
    }

    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      setBooking(null);
      setLoading(false);
      setErrorMessage("Booking id is invalid.");
      return;
    }

    let active = true;
    setLoading(true);
    setErrorMessage(null);

    restGetAssignedBooking(bookingId)
      .then((response) => {
        if (active) setBooking(response);
      })
      .catch((error: unknown) => {
        if (active)
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Unable to load this booking.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bookingId, isReady, userId, userType]);

  if (!isReady || loading) return <DetailSkeleton />;

  if (isReady && !userId) {
    return (
      <div className="mx-auto min-h-screen max-w-2xl bg-background px-4 py-8 text-foreground sm:px-6 lg:px-8">
        <section className={CARD}>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Sign in to view this booking
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Clara only shows visit details to the signed-in cleaner assigned to
            the job.
          </p>
          <Link
            href="/login"
            className={`mt-4 inline-flex items-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-105 ${FOCUS_RING}`}
          >
            Sign in
          </Link>
        </section>
      </div>
    );
  }

  if (isReady && userType === "customer") {
    return (
      <div className="mx-auto min-h-screen max-w-2xl bg-background px-4 py-8 text-foreground sm:px-6 lg:px-8">
        <section className={CARD}>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Cleaner-only page
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Customer accounts can track bookings from the customer booking
            pages.
          </p>
        </section>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="mx-auto min-h-screen max-w-2xl bg-background px-4 py-8 text-foreground sm:px-6 lg:px-8">
        <section className={CARD}>
          <ErrorMessage message={errorMessage} />
        </section>
      </div>
    );
  }

  if (!booking) return null;

  const status = getCustomerBookingStatusPresentation(booking.status);
  const customerName = `${booking.customer.first_name} ${booking.customer.last_name}`;
  const customerMonogram = `${booking.customer.first_name[0] ?? ""}${booking.customer.last_name[0] ?? ""}`;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <motion.div
        className="mx-auto max-w-2xl space-y-6 px-4 py-8 sm:px-6 lg:px-8"
        variants={staggerContainer}
        initial="hidden"
        animate="visible"
      >
        <motion.div variants={fadeUp} transition={{ duration: 0.3 }}>
          <Link
            href="/cleaner/bookings"
            className={`inline-flex items-center gap-2 rounded-full px-1 text-sm font-medium text-muted transition hover:text-foreground ${FOCUS_RING}`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="currentColor"
              className="h-4 w-4"
            >
              <path
                fillRule="evenodd"
                d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
            Back to bookings
          </Link>
        </motion.div>

        <motion.header variants={fadeUp} transition={{ duration: 0.35 }}>
          <div className="flex flex-wrap items-center gap-2">
            <p className={EYEBROW}>Booking #{booking.id}</p>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] ${status.badgeClassName}`}
            >
              {status.showPulseDot && status.dotClassName ? (
                <span className="relative flex h-1.5 w-1.5">
                  <span
                    className={`absolute inset-0 animate-ping rounded-full opacity-50 ${status.dotClassName}`}
                  />
                  <span
                    className={`relative inline-flex h-1.5 w-1.5 rounded-full ${status.dotClassName}`}
                  />
                </span>
              ) : null}
              {status.label}
            </span>
          </div>
          <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground">
            {getStatusHeadline(booking)}
          </h1>
          <p className="mt-1.5 max-w-lg text-sm leading-6 text-muted">
            {getStatusCopy(booking)}
          </p>
        </motion.header>

        <motion.section
          variants={fadeUp}
          transition={{ duration: 0.35 }}
          className={`${CARD_FRAME} divide-y divide-border overflow-hidden`}
        >
          <div className="flex items-center gap-4 px-5 py-5 sm:px-6">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-teal-light to-teal-bright text-sm font-semibold text-white">
              {customerMonogram}
            </div>
            <div className="min-w-0">
              <p className={LABEL}>Customer</p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {customerName}
              </p>
              <p className="text-sm text-muted">{booking.customer.email}</p>
            </div>
          </div>

          <div className="space-y-4 px-5 py-5 sm:px-6">
            <div>
              <p className={LABEL}>Date &amp; time</p>
              <p className="mt-1.5 text-sm font-semibold text-foreground">
                {formatDateLabel(booking.service_date)}
              </p>
              <p className="mt-0.5 text-sm text-muted">
                {formatHour(booking.start_hour)} to{" "}
                {formatHour(booking.end_hour)} &middot; {booking.duration_hours}{" "}
                hour
                {booking.duration_hours === 1 ? "" : "s"}
              </p>
            </div>
            <div>
              <p className={LABEL}>Location</p>
              <p className="mt-1.5 text-sm text-foreground">
                {formatAddress(booking)}
              </p>
              {booking.address.address_instructions ? (
                <p className="mt-1 text-sm text-muted">
                  {booking.address.address_instructions}
                </p>
              ) : null}
            </div>
          </div>

          <div className="px-5 py-5 sm:px-6">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted">Hourly rate</span>
              <span className="font-medium text-foreground">
                {formatCurrency(
                  booking.quoted_hourly_rate_cents,
                  booking.currency,
                )}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between text-sm">
              <span className="text-muted">Duration</span>
              <span className="font-medium text-foreground">
                {booking.duration_hours} hour
                {booking.duration_hours === 1 ? "" : "s"}
              </span>
            </div>
            <div className="mt-4 rounded-xl border border-teal/15 bg-linear-to-br from-teal/8 to-teal-bright/6 px-4 py-3 dark:border-teal-bright/15">
              <div className="flex items-center justify-between">
                <span className={LABEL}>Your payout</span>
                <span className="text-xl font-semibold tracking-tight text-foreground">
                  {formatCurrency(
                    booking.cleaner_payout_cents,
                    booking.currency,
                  )}
                </span>
              </div>
            </div>
          </div>
        </motion.section>

        {booking.notes ? (
          <motion.section
            variants={fadeUp}
            transition={{ duration: 0.35 }}
            className={CARD}
          >
            <p className={LABEL}>Customer notes</p>
            <p className="mt-2 text-sm leading-6 text-foreground">
              {booking.notes}
            </p>
          </motion.section>
        ) : null}

        {booking.mission_brief ? (
          <motion.section
            variants={fadeUp}
            transition={{ duration: 0.35 }}
            className={CARD}
          >
            <p className={EYEBROW}>Cleaning brief</p>
            <p className="mt-3 text-sm leading-7 text-foreground">
              {booking.mission_brief}
            </p>
          </motion.section>
        ) : null}
      </motion.div>
    </div>
  );
}
