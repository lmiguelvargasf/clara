"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { getCustomerBookingStatusPresentation } from "@/features/bookings/customerBookingPresentation";
import { redirectToUrl } from "@/lib/browserRedirect";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import { fadeUp, staggerContainer } from "@/lib/motionVariants";
import {
  type RestAssignedBooking,
  type RestCleanerProfileSummary,
  restCompleteAssignedBooking,
  restCreateConnectOnboardingLink,
  restGetAssignedBookings,
  restGetMe,
  type User,
} from "@/lib/restClient";

type StripeSetupState = "not_started" | "in_progress" | "ready";

const LABEL = "text-xs font-semibold uppercase tracking-[0.16em] text-muted";
const EYEBROW =
  "text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright";
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function getStripeSetupState(
  cleanerProfile: RestCleanerProfileSummary,
): StripeSetupState {
  if (
    cleanerProfile.stripe_charges_enabled &&
    cleanerProfile.stripe_payouts_enabled
  )
    return "ready";
  if (cleanerProfile.stripe_account_id) return "in_progress";
  return "not_started";
}

function getStripeActionLabel(state: StripeSetupState): string {
  if (state === "ready") return "Manage payouts";
  if (state === "in_progress") return "Continue setup";
  return "Start setup";
}

function getStripeDetailCopy(state: StripeSetupState): string {
  if (state === "in_progress")
    return "Your Stripe account exists but payouts are still pending verification.";
  return "Connect Stripe so Clara can release your payouts after completed bookings.";
}

function formatAssignedAddress(booking: RestAssignedBooking): string {
  const line2 = booking.address.address_line2?.trim();
  return [
    booking.address.address_line1,
    line2,
    `${booking.address.city}, ${booking.address.state} ${booking.address.postal_code}`,
  ]
    .filter(Boolean)
    .join(", ");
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

function SkeletonBookings() {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <div className="skeleton h-3 w-24" />
        <div className="skeleton h-8 w-56" />
      </div>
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
        <div className="skeleton h-16 rounded-xl" />
        <div className="skeleton h-16 rounded-xl" />
      </div>
    </div>
  );
}

export default function CleanerBookingsView() {
  const { isReady, userId } = useAuthSession();
  const [user, setUser] = useState<User | null>(null);
  const [bookings, setBookings] = useState<RestAssignedBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [completionError, setCompletionError] = useState<string | null>(null);
  const [completingBookingId, setCompletingBookingId] = useState<number | null>(
    null,
  );

  useEffect(() => {
    if (!isReady || !userId) return;

    let active = true;
    setLoading(true);
    setLoadError(null);

    (async () => {
      try {
        const me = await restGetMe();
        if (!active) return;
        setUser(me);

        if (me.cleaner_profile?.background_check_status === "verified") {
          const assigned = await restGetAssignedBookings();
          if (!active) return;
          setBookings(assigned);
        }
      } catch (err: unknown) {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : "Unable to load bookings.",
        );
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [isReady, userId]);

  const cleanerProfile = user?.cleaner_profile;
  const canStartConnect =
    cleanerProfile?.background_check_status === "verified";
  const stripeSetupState = cleanerProfile
    ? getStripeSetupState(cleanerProfile)
    : "not_started";

  const handleConnectStripe = async () => {
    if (!canStartConnect) return;

    if (stripeSetupState === "not_started") {
      redirectToUrl("/cleaner/onboarding");
      return;
    }

    setConnectLoading(true);
    setConnectError(null);

    try {
      const result = await restCreateConnectOnboardingLink({
        returnPath: "/cleaner/bookings",
      });
      redirectToUrl(result.url);
    } catch (err: unknown) {
      setConnectError(
        err instanceof Error ? err.message : "Unable to start Stripe.",
      );
    } finally {
      setConnectLoading(false);
    }
  };

  const handleMarkCompleted = async (bookingId: number) => {
    setCompletingBookingId(bookingId);
    setCompletionError(null);

    try {
      const updated = await restCompleteAssignedBooking(bookingId);
      setBookings((current) =>
        current.map((b) => (b.id === bookingId ? updated : b)),
      );
    } catch (err: unknown) {
      setCompletionError(
        err instanceof Error ? err.message : "Unable to mark completed.",
      );
    } finally {
      setCompletingBookingId(null);
    }
  };

  if (loading) return <SkeletonBookings />;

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
  const nextBookingStatus = nextBooking
    ? getCustomerBookingStatusPresentation(nextBooking.status)
    : null;

  return (
    <motion.div
      className="space-y-8"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
    >
      <motion.div variants={fadeUp} transition={{ duration: 0.35 }}>
        <p className={EYEBROW}>Bookings</p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          Your assigned visits
        </h1>
      </motion.div>

      {cleanerProfile && stripeSetupState !== "ready" ? (
        <motion.div
          variants={fadeUp}
          transition={{ duration: 0.3 }}
          className="flex flex-col gap-4 rounded-2xl border border-amber-200/60 bg-amber-50/50 p-5 dark:border-amber-500/20 dark:bg-amber-500/5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">
              {stripeSetupState === "in_progress"
                ? "Stripe setup in progress"
                : "Stripe setup required"}
            </p>
            <p className="mt-1 text-sm text-muted">
              {getStripeDetailCopy(stripeSetupState)}
            </p>
          </div>
          <button
            type="button"
            onClick={handleConnectStripe}
            disabled={connectLoading || !canStartConnect}
            className={`inline-flex shrink-0 justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
          >
            {connectLoading
              ? "Opening Stripe..."
              : getStripeActionLabel(stripeSetupState)}
          </button>
        </motion.div>
      ) : null}

      {connectError ? <ErrorMessage message={connectError} /> : null}
      {completionError ? <ErrorMessage message={completionError} /> : null}

      {bookings.length === 0 ? (
        <motion.div
          variants={fadeUp}
          transition={{ duration: 0.35 }}
          className="flex flex-col items-center py-12 text-center"
        >
          <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-linear-to-br from-teal-light/15 to-teal-bright/10">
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
                d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5"
              />
            </svg>
          </div>
          <p className="mt-5 text-sm font-medium text-foreground">
            No bookings yet
          </p>
          <p className="mt-1 max-w-xs text-sm text-muted">
            When customers book your services, assigned visits will appear here.
          </p>
        </motion.div>
      ) : null}

      {nextBooking ? (
        <motion.div variants={fadeUp} transition={{ duration: 0.4 }}>
          <p className={EYEBROW}>Next visit</p>
          <div className="mt-3 rounded-2xl border border-border bg-surface/80 p-5 shadow-sm backdrop-blur-xl sm:p-6">
            <Link
              href={`/cleaner/bookings/assigned/${nextBooking.id}`}
              className="block"
            >
              <div className="flex items-start gap-5">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-teal-light to-teal-bright text-base font-semibold text-white">
                  {nextBooking.customer.first_name[0]}
                  {nextBooking.customer.last_name[0]}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-lg font-semibold text-foreground">
                      {nextBooking.customer.first_name}{" "}
                      {nextBooking.customer.last_name}
                    </h2>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] ${nextBookingStatus?.badgeClassName ?? ""}`}
                    >
                      {nextBookingStatus?.showPulseDot &&
                      nextBookingStatus.dotClassName ? (
                        <span className="relative flex h-1.5 w-1.5">
                          <span
                            className={`absolute inset-0 animate-ping rounded-full opacity-50 ${nextBookingStatus.dotClassName}`}
                          />
                          <span
                            className={`relative inline-flex h-1.5 w-1.5 rounded-full ${nextBookingStatus.dotClassName}`}
                          />
                        </span>
                      ) : null}
                      {nextBookingStatus?.label}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm text-foreground">
                    {formatDateLabel(nextBooking.service_date)} &middot;{" "}
                    {formatHour(nextBooking.start_hour)} to{" "}
                    {formatHour(nextBooking.end_hour)}
                  </p>
                  <p className="mt-0.5 text-sm text-muted">
                    {formatAssignedAddress(nextBooking)}
                  </p>
                </div>
                <div className="hidden shrink-0 text-right sm:block">
                  <p className="text-2xl font-semibold tracking-tight text-foreground">
                    {formatCountdown(nextBooking.service_date)}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {formatCurrency(
                      nextBooking.cleaner_payout_cents,
                      nextBooking.currency,
                    )}
                  </p>
                </div>
              </div>
            </Link>
            {nextBooking.status === "confirmed" ? (
              <div className="mt-4 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => handleMarkCompleted(nextBooking.id)}
                  disabled={completingBookingId === nextBooking.id}
                  className={`inline-flex w-full justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto ${FOCUS_RING}`}
                >
                  {completingBookingId === nextBooking.id
                    ? "Marking..."
                    : "Mark completed"}
                </button>
              </div>
            ) : null}
          </div>
        </motion.div>
      ) : null}

      {upcoming.length > 1 ? (
        <motion.div variants={fadeUp} transition={{ duration: 0.35 }}>
          <h3 className={LABEL}>Upcoming ({upcoming.length - 1} more)</h3>
          <div className="mt-3 space-y-2">
            {upcoming.slice(1).map((booking) => (
              <div
                key={booking.id}
                className="flex items-center gap-4 rounded-xl border border-border bg-surface-alt/60 px-4 py-3 transition hover:border-teal/30 hover:bg-surface-alt"
              >
                <Link
                  href={`/cleaner/bookings/assigned/${booking.id}`}
                  className="min-w-0 flex-1"
                >
                  <p className="text-sm font-medium text-foreground">
                    {booking.customer.first_name} {booking.customer.last_name}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatDateLabel(booking.service_date)} &middot;{" "}
                    {formatHour(booking.start_hour)}&ndash;
                    {formatHour(booking.end_hour)}
                  </p>
                </Link>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-sm font-semibold text-foreground">
                    {formatCurrency(
                      booking.cleaner_payout_cents,
                      booking.currency,
                    )}
                  </span>
                  {booking.status === "confirmed" ? (
                    <button
                      type="button"
                      onClick={() => handleMarkCompleted(booking.id)}
                      disabled={completingBookingId === booking.id}
                      className={`rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-semibold text-foreground transition hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
                    >
                      {completingBookingId === booking.id ? "..." : "Complete"}
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </motion.div>
      ) : null}

      {past.length > 0 ? (
        <motion.div variants={fadeUp} transition={{ duration: 0.35 }}>
          <h3 className={LABEL}>Past visits</h3>
          <div className="mt-3 space-y-2">
            {past.map((booking) => (
              <Link
                key={booking.id}
                href={`/cleaner/bookings/assigned/${booking.id}`}
                className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface-alt/60 px-4 py-3 transition hover:border-teal/30 hover:bg-surface-alt"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {booking.customer.first_name} {booking.customer.last_name}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatDateLabel(booking.service_date)} &middot;{" "}
                    {getCustomerBookingStatusPresentation(booking.status).label}
                  </p>
                </div>
                <span className="shrink-0 text-sm text-muted">
                  {formatCurrency(
                    booking.cleaner_payout_cents,
                    booking.currency,
                  )}
                </span>
              </Link>
            ))}
          </div>
        </motion.div>
      ) : null}
    </motion.div>
  );
}
