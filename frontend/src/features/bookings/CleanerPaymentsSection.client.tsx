"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { redirectToUrl } from "@/lib/browserRedirect";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import {
  type RestAssignedBooking,
  type RestCleanerProfileSummary,
  restCompleteAssignedBooking,
  restCreateConnectOnboardingLink,
  restGetAssignedBookings,
} from "@/lib/restClient";

type CleanerPaymentsSectionProps = {
  cleanerProfile: RestCleanerProfileSummary;
};

type StripeSetupState = "not_started" | "in_progress" | "ready";

const panelClasses =
  "rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-8";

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

function getStripeSetupState(
  cleanerProfile: RestCleanerProfileSummary,
): StripeSetupState {
  if (
    cleanerProfile.stripe_charges_enabled &&
    cleanerProfile.stripe_payouts_enabled
  ) {
    return "ready";
  }
  if (cleanerProfile.stripe_account_id) {
    return "in_progress";
  }
  return "not_started";
}

function getStripeStatusCopy(state: StripeSetupState): string {
  if (state === "ready") {
    return "Stripe payouts ready";
  }
  if (state === "in_progress") {
    return "Stripe setup in progress";
  }
  return "Stripe setup not started";
}

function getStripeActionLabel(state: StripeSetupState): string {
  if (state === "ready") {
    return "Review Stripe setup";
  }
  if (state === "in_progress") {
    return "Continue Stripe setup";
  }
  return "Start Stripe setup";
}

function getStripeDetailCopy(state: StripeSetupState): string {
  if (state === "ready") {
    return "Stripe is ready, so Clara can route customer payments and release payouts after completed bookings.";
  }
  if (state === "in_progress") {
    return "Your Stripe account already exists, but payouts are still pending. Reopen Stripe to finish or fix any required details.";
  }
  return "Start Stripe Connect so Clara can route customer payments and release your payouts after completed bookings.";
}

export default function CleanerPaymentsSection({
  cleanerProfile,
}: CleanerPaymentsSectionProps) {
  const actionClassName =
    "inline-flex w-full items-center justify-center rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-surface-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:w-auto";
  const [bookings, setBookings] = useState<RestAssignedBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [completionError, setCompletionError] = useState<string | null>(null);
  const [completingBookingId, setCompletingBookingId] = useState<number | null>(
    null,
  );
  const canStartConnect = cleanerProfile.background_check_status === "verified";
  const stripeSetupState = getStripeSetupState(cleanerProfile);

  useEffect(() => {
    if (cleanerProfile.background_check_status !== "verified") {
      setBookings([]);
      setLoading(false);
      setLoadError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setLoadError(null);

    restGetAssignedBookings()
      .then((response) => {
        if (!active) {
          return;
        }
        setBookings(response);
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        const message =
          error instanceof Error
            ? error.message
            : "Unable to load assigned bookings.";
        setLoadError(message);
      })
      .finally(() => {
        if (!active) {
          return;
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [cleanerProfile.background_check_status]);

  const handleConnectStripe = async () => {
    if (!canStartConnect) {
      return;
    }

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
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to start Stripe onboarding.";
      setConnectError(message);
    } finally {
      setConnectLoading(false);
    }
  };

  const handleMarkCompleted = async (bookingId: number) => {
    setCompletingBookingId(bookingId);
    setCompletionError(null);

    try {
      const updatedBooking = await restCompleteAssignedBooking(bookingId);
      setBookings((currentBookings) =>
        currentBookings.map((booking) =>
          booking.id === bookingId ? updatedBooking : booking,
        ),
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to mark the booking completed.";
      setCompletionError(message);
    } finally {
      setCompletingBookingId(null);
    }
  };

  return (
    <section className={panelClasses}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
            Cleaner payments
          </p>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
            Stripe onboarding and payouts
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            {getStripeDetailCopy(stripeSetupState)}
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center lg:justify-end">
          <span className="inline-flex w-full justify-center rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800 sm:w-auto">
            {getStripeStatusCopy(stripeSetupState)}
          </span>
          <button
            type="button"
            onClick={handleConnectStripe}
            disabled={connectLoading || !canStartConnect}
            className="inline-flex w-full justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            {connectLoading
              ? "Opening Stripe..."
              : getStripeActionLabel(stripeSetupState)}
          </button>
        </div>
      </div>

      {cleanerProfile.background_check_status !== "verified" ? (
        <div className="mt-8 rounded-[28px] border border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] p-5 text-sm leading-6 text-slate-700">
          Clara only enables Stripe setup and booking payouts after the cleaner
          profile is verified.
        </div>
      ) : null}

      {cleanerProfile.background_check_status === "verified" &&
      stripeSetupState !== "ready" ? (
        <div className="mt-8 rounded-[28px] border border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] p-5 text-sm leading-6 text-slate-700">
          Your profile stays available while Stripe is pending, but Clara will
          not list you for new bookings or release payouts until Stripe marks
          the account ready.
        </div>
      ) : null}

      {connectError ? (
        <div className="mt-6">
          <ErrorMessage message={connectError} />
        </div>
      ) : null}

      {completionError ? (
        <div className="mt-6">
          <ErrorMessage message={completionError} />
        </div>
      ) : null}

      {loading ? (
        <div className="mt-8 rounded-[28px] border border-dashed border-stone-200 bg-stone-50 p-5 text-sm text-slate-500">
          Loading assigned bookings...
        </div>
      ) : null}

      {loadError ? (
        <div className="mt-6">
          <ErrorMessage message={loadError} />
        </div>
      ) : null}

      {!loading && !loadError && bookings.length === 0 ? (
        <div className="mt-8 rounded-[28px] border border-stone-200 bg-stone-50/70 p-5 text-sm text-slate-600">
          No confirmed bookings are assigned to you yet.
        </div>
      ) : null}

      {!loading && !loadError && bookings.length > 0 ? (
        <div className="mt-8 space-y-4">
          {bookings.map((booking) => (
            <article
              key={booking.id}
              className="rounded-[28px] border border-stone-200 bg-stone-50/70 p-5"
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Booking #{booking.id}
                  </p>
                  <h3 className="mt-2 text-xl font-semibold text-slate-950">
                    {booking.customer.first_name} {booking.customer.last_name}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {formatDateLabel(booking.service_date)} ·{" "}
                    {formatHour(booking.start_hour)} to{" "}
                    {formatHour(booking.end_hour)}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {formatAssignedAddress(booking)}
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    Customer: {booking.customer.email}
                  </p>
                  {booking.address.address_instructions ? (
                    <div className="mt-4 rounded-[22px] border border-stone-200 bg-white/80 p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                        Entry details
                      </p>
                      <p className="mt-2 text-sm leading-6 text-slate-700">
                        {booking.address.address_instructions}
                      </p>
                    </div>
                  ) : null}
                  {booking.notes ? (
                    <div className="mt-4 rounded-[22px] border border-stone-200 bg-white/80 p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                        Booking notes
                      </p>
                      <p className="mt-2 text-sm leading-6 text-slate-700">
                        {booking.notes}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="w-full rounded-[24px] border border-stone-200 bg-white p-4 lg:min-w-[18rem] lg:max-w-[18rem]">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Payout
                  </p>
                  <p className="mt-2 text-2xl font-semibold text-slate-950">
                    {formatCurrency(
                      booking.cleaner_payout_cents,
                      booking.currency,
                    )}
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    Payment: {booking.payment_status ?? "pending"}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    Payout: {booking.payout_status ?? "not started"}
                  </p>
                  <Link
                    href={`/cleaner/bookings/assigned/${booking.id}`}
                    className={`mt-4 ${actionClassName}`}
                  >
                    View details
                  </Link>
                  {booking.status === "confirmed" ? (
                    <button
                      type="button"
                      onClick={() => handleMarkCompleted(booking.id)}
                      disabled={completingBookingId === booking.id}
                      className={`mt-3 ${actionClassName} disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      {completingBookingId === booking.id
                        ? "Marking completed..."
                        : "Mark completed"}
                    </button>
                  ) : (
                    <p className="mt-4 text-sm font-semibold text-teal-700">
                      Booking status: {booking.status}
                    </p>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
