"use client";

import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { redirectToUrl } from "@/lib/browserRedirect";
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

const panelClasses =
  "rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8";

function formatCurrency(amountCents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    currency,
    style: "currency",
  }).format(amountCents / 100);
}

function formatDateLabel(value: string): string {
  const parsed = new Date(`${value}T00:00:00`);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(parsed);
}

function formatHour(hour: number): string {
  if (hour === 24) {
    return "Midnight";
  }
  const normalizedHour = hour % 24;
  const suffix = normalizedHour < 12 ? "AM" : "PM";
  const displayHour = normalizedHour % 12 || 12;
  return `${displayHour}:00 ${suffix}`;
}

function getStripeStatusCopy(
  cleanerProfile: RestCleanerProfileSummary,
): string {
  if (
    cleanerProfile.stripe_charges_enabled &&
    cleanerProfile.stripe_payouts_enabled
  ) {
    return "Stripe payouts ready";
  }
  return "Stripe onboarding required";
}

export default function CleanerPaymentsSection({
  cleanerProfile,
}: CleanerPaymentsSectionProps) {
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
    setConnectLoading(true);
    setConnectError(null);

    try {
      const result = await restCreateConnectOnboardingLink();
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
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
            Cleaner payments
          </p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
            Stripe onboarding and payouts
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Connect Stripe so Clara can route customer payments and release your
            payouts after completed bookings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800">
            {getStripeStatusCopy(cleanerProfile)}
          </span>
          <button
            type="button"
            onClick={handleConnectStripe}
            disabled={connectLoading}
            className="inline-flex justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {connectLoading ? "Opening Stripe..." : "Connect Stripe"}
          </button>
        </div>
      </div>

      {cleanerProfile.background_check_status !== "verified" ? (
        <div className="mt-8 rounded-[28px] border border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] p-5 text-sm leading-6 text-slate-700">
          Clara only enables booking payouts after the cleaner profile is
          verified. Your Stripe setup can still begin now if you want to get it
          out of the way early.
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
                    {booking.address.address_line1}, {booking.address.city},{" "}
                    {booking.address.state} {booking.address.postal_code}
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    Customer: {booking.customer.email}
                  </p>
                </div>

                <div className="min-w-[18rem] rounded-[24px] border border-stone-200 bg-white p-4">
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
                  {booking.status === "confirmed" ? (
                    <button
                      type="button"
                      onClick={() => handleMarkCompleted(booking.id)}
                      disabled={completingBookingId === booking.id}
                      className="mt-4 inline-flex w-full justify-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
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
