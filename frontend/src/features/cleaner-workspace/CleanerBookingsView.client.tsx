"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { redirectToUrl } from "@/lib/browserRedirect";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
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

const CARD =
  "rounded-2xl border border-border bg-surface/80 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]";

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

function getStripeStatusCopy(state: StripeSetupState): string {
  if (state === "ready") return "Stripe payouts ready";
  if (state === "in_progress") return "Stripe setup in progress";
  return "Stripe setup not started";
}

function getStripeActionLabel(state: StripeSetupState): string {
  if (state === "ready") return "Manage payouts";
  if (state === "in_progress") return "Continue Stripe setup";
  return "Start Stripe setup";
}

function getStripeDetailCopy(state: StripeSetupState): string {
  if (state === "ready")
    return "Stripe is ready. Clara routes customer payments and releases payouts after completed bookings.";
  if (state === "in_progress")
    return "Your Stripe account exists but payouts are pending. Reopen Stripe to finish required details.";
  return "Start Stripe Connect so Clara can route payments and release your payouts.";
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

function getStatusBadge(status: string) {
  switch (status) {
    case "confirmed":
      return "border-teal/20 bg-teal/10 text-teal dark:border-teal-bright/20 dark:bg-teal-bright/10 dark:text-teal-bright";
    case "completed":
      return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-950/30 dark:text-emerald-400";
    case "cancelled":
      return "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/20 dark:bg-rose-950/30 dark:text-rose-400";
    default:
      return "border-border bg-surface-alt text-muted";
  }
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

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-12">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-teal dark:bg-teal-bright" />
        </span>
        <p className="text-sm text-muted">Loading your bookings&hellip;</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className={CARD}>
        <ErrorMessage message={loadError} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
          Bookings
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
          Your assigned bookings
        </h1>
      </div>

      {cleanerProfile && stripeSetupState !== "ready" ? (
        <div
          className={`${CARD} flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] ${
                  stripeSetupState === "in_progress"
                    ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-950/30 dark:text-amber-400"
                    : "border-border bg-surface-alt text-muted"
                }`}
              >
                {getStripeStatusCopy(stripeSetupState)}
              </span>
            </div>
            <p className="mt-2 text-sm text-muted">
              {getStripeDetailCopy(stripeSetupState)}
            </p>
          </div>
          <button
            type="button"
            onClick={handleConnectStripe}
            disabled={connectLoading || !canStartConnect}
            className="inline-flex shrink-0 justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {connectLoading
              ? "Opening Stripe..."
              : getStripeActionLabel(stripeSetupState)}
          </button>
        </div>
      ) : null}

      {connectError ? <ErrorMessage message={connectError} /> : null}
      {completionError ? <ErrorMessage message={completionError} /> : null}

      {bookings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface-alt/60 p-8 text-center">
          <p className="text-sm text-muted">
            No confirmed bookings are assigned to you yet.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {bookings.map((booking) => (
            <article key={booking.id} className={CARD}>
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                      #{booking.id}
                    </p>
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] ${getStatusBadge(booking.status)}`}
                    >
                      {booking.status}
                    </span>
                  </div>
                  <h3 className="mt-2 text-lg font-semibold">
                    {booking.customer.first_name} {booking.customer.last_name}
                  </h3>
                  <p className="mt-1 text-sm text-muted">
                    {formatDateLabel(booking.service_date)} &middot;{" "}
                    {formatHour(booking.start_hour)}&ndash;
                    {formatHour(booking.end_hour)}
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    {formatAssignedAddress(booking)}
                  </p>

                  {booking.address.address_instructions ? (
                    <div className="mt-3 rounded-xl border border-border bg-surface-alt/60 px-4 py-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                        Entry details
                      </p>
                      <p className="mt-1 text-sm text-foreground">
                        {booking.address.address_instructions}
                      </p>
                    </div>
                  ) : null}

                  {booking.notes ? (
                    <div className="mt-3 rounded-xl border border-border bg-surface-alt/60 px-4 py-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                        Notes
                      </p>
                      <p className="mt-1 text-sm text-foreground">
                        {booking.notes}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="w-full rounded-xl border border-border bg-surface-alt/60 p-4 lg:w-56 lg:shrink-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                    Payout
                  </p>
                  <p className="mt-1 text-2xl font-semibold">
                    {formatCurrency(
                      booking.cleaner_payout_cents,
                      booking.currency,
                    )}
                  </p>
                  <p className="mt-2 text-xs text-muted">
                    Payment: {booking.payment_status ?? "pending"}
                  </p>
                  <p className="text-xs text-muted">
                    Payout: {booking.payout_status ?? "not started"}
                  </p>

                  <div className="mt-3 flex flex-col gap-2">
                    <Link
                      href={`/cleaner/bookings/assigned/${booking.id}`}
                      className="inline-flex w-full justify-center rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-foreground transition hover:bg-surface-alt"
                    >
                      View details
                    </Link>
                    {booking.status === "confirmed" ? (
                      <button
                        type="button"
                        onClick={() => handleMarkCompleted(booking.id)}
                        disabled={completingBookingId === booking.id}
                        className="inline-flex w-full justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-3 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {completingBookingId === booking.id
                          ? "Marking..."
                          : "Mark completed"}
                      </button>
                    ) : (
                      <p className="text-center text-xs font-semibold text-teal dark:text-teal-bright">
                        {booking.status}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
